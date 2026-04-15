/**
 * Inference Provider
 *
 * Abstraction over LLM providers. Supports Anthropic (Claude) and
 * Google Gemini (via CLI with OAuth — same approach as jobsearch agent).
 */

import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import { platform } from "node:os";
import { which } from "../util.js";
import type { AgentConfig } from "../types.js";

export interface InferenceMessage {
  role: "user" | "assistant";
  content: string | any[];
}

export interface InferenceToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface InferenceResponse {
  content: Array<
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  >;
  usage: { input_tokens: number; output_tokens: number };
  stop_reason: string;
}

export type ProviderType = "anthropic" | "gemini";

export interface InferenceProvider {
  type: ProviderType;
  chat(params: {
    model: string;
    system: string;
    messages: InferenceMessage[];
    tools?: InferenceToolDef[];
    maxTokens?: number;
  }): Promise<InferenceResponse>;
}

// ─── Anthropic Provider ────────────────────────────────────────

export function createAnthropicProvider(apiKey: string): InferenceProvider {
  const client = new Anthropic({ apiKey });

  return {
    type: "anthropic",
    async chat(params) {
      const response = await client.messages.create({
        model: params.model,
        max_tokens: params.maxTokens ?? 4096,
        system: params.system,
        tools: params.tools?.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.input_schema as Anthropic.Tool.InputSchema,
        })),
        messages: params.messages as Anthropic.MessageParam[],
      });

      return {
        content: response.content as InferenceResponse["content"],
        usage: {
          input_tokens: response.usage.input_tokens,
          output_tokens: response.usage.output_tokens,
        },
        stop_reason: response.stop_reason ?? "end_turn",
      };
    },
  };
}

// ─── Gemini Provider (via CLI, OAuth, no API key needed) ───────

/**
 * Find the gemini CLI command.
 * On Windows it's `gemini.cmd`, on Unix it's `gemini`.
 */
function findGeminiCmd(): string {
  if (platform() === "win32") {
    const cmd = which("gemini.cmd") || which("gemini");
    if (cmd) return cmd;
  } else {
    const cmd = which("gemini");
    if (cmd) return cmd;
  }
  throw new Error(
    "Gemini CLI not found. Install it: npm install -g @google/gemini-cli\n" +
    "Then authenticate: gemini"
  );
}

/**
 * Call Gemini via the CLI. Pipes the prompt to stdin.
 * The CLI handles all OAuth internally — same approach as jobsearch agent's gemini_client.py.
 */
function callGeminiCli(prompt: string, model: string): string {
  const cmd = findGeminiCmd();
  try {
    // On Windows, .cmd files must be run through cmd.exe
    const isWindows = platform() === "win32";
    const args = isWindows
      ? ["/c", cmd, "-m", model]
      : ["-m", model];
    const executable = isWindows ? "cmd.exe" : cmd;

    const result = execFileSync(executable, args, {
      input: prompt,
      encoding: "utf-8",
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return result.trim();
  } catch (err: any) {
    if (err.status !== undefined || err.stderr) {
      throw new Error(`Gemini CLI failed (exit ${err.status}): ${(err.stderr || err.message || "").slice(0, 500)}`);
    }
    throw err;
  }
}

export function createGeminiProvider(): InferenceProvider {
  // Verify CLI is available at construction time
  const geminiCmd = findGeminiCmd();
  console.log(`[GEMINI] CLI found: ${geminiCmd}`);

  return {
    type: "gemini",
    async chat(params) {
      const geminiModel = mapToGeminiModel(params.model);

      // Build a single prompt from system + messages
      // The Gemini CLI doesn't support multi-turn or tool_use via stdin,
      // so we flatten everything into one prompt.
      const parts: string[] = [];

      // System instruction
      parts.push(`<system>\n${params.system}\n</system>`);

      // Conversation history
      for (const msg of params.messages) {
        const role = msg.role === "assistant" ? "Assistant" : "User";
        const text = typeof msg.content === "string"
          ? msg.content
          : Array.isArray(msg.content)
            ? msg.content.map((b: any) => {
                if (b.type === "text") return b.text;
                if (b.type === "tool_result") return `[Tool result for ${b.tool_use_id}]: ${b.content}`;
                return JSON.stringify(b);
              }).join("\n")
            : String(msg.content);
        parts.push(`${role}: ${text}`);
      }

      // Tool definitions
      if (params.tools && params.tools.length > 0) {
        const toolDesc = params.tools.map((t) =>
          `- ${t.name}: ${t.description}\n  Parameters: ${JSON.stringify(t.input_schema)}`
        ).join("\n");
        parts.push(
          `\nYou have these tools available. To use a tool, respond with ONLY a JSON block:\n` +
          `{"tool_use": {"name": "tool_name", "arguments": {...}}}\n\n` +
          `Available tools:\n${toolDesc}`
        );
      }

      parts.push("\nAssistant:");

      const prompt = parts.join("\n\n");

      // Call CLI
      const rawResponse = callGeminiCli(prompt, geminiModel);

      // Parse response — check if it's a tool call
      const responseContent: InferenceResponse["content"] = [];
      let stopReason = "end_turn";

      // Try to detect tool_use JSON in the response
      const toolUseMatch = rawResponse.match(/\{\s*"tool_use"\s*:\s*\{[^}]*"name"\s*:/s);
      if (toolUseMatch) {
        try {
          // Extract the JSON block
          const jsonStart = rawResponse.indexOf("{");
          const jsonStr = rawResponse.slice(jsonStart);
          const parsed = JSON.parse(jsonStr);
          if (parsed.tool_use?.name) {
            responseContent.push({
              type: "tool_use",
              id: `gemini-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: parsed.tool_use.name,
              input: parsed.tool_use.arguments ?? {},
            });
            stopReason = "tool_use";
          }
        } catch {
          // Not valid JSON — treat as text
          responseContent.push({ type: "text", text: rawResponse });
        }
      } else {
        responseContent.push({ type: "text", text: rawResponse });
      }

      // Rough token estimation (4 chars ≈ 1 token)
      const inputTokens = Math.ceil(prompt.length / 4);
      const outputTokens = Math.ceil(rawResponse.length / 4);

      return {
        content: responseContent,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
        stop_reason: stopReason,
      };
    },
  };
}

// ─── Helpers ───────────────────────────────────────────────────

function mapToGeminiModel(model: string): string {
  if (model.startsWith("gemini-")) {
    return model.replace(/-preview.*$/, "");
  }
  if (model.includes("opus")) return "gemini-3.1-pro";
  if (model.includes("haiku")) return "gemini-3-flash";
  return "gemini-3.1-pro";
}

export function estimateGeminiCost(inputTokens: number, outputTokens: number, model: string): number {
  const geminiModel = mapToGeminiModel(model);
  const prices: Record<string, { input: number; output: number }> = {
    "gemini-3.1-pro": { input: 100, output: 500 },
    "gemini-3-flash": { input: 10, output: 40 },
    "gemini-3": { input: 100, output: 500 },
    "gemini-2.5-pro": { input: 125, output: 1000 },
    "gemini-2.5-flash": { input: 15, output: 60 },
    "gemini-2.0-flash": { input: 10, output: 40 },
  };
  const p = prices[geminiModel] ?? { input: 15, output: 60 };
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export function createProvider(config: AgentConfig): InferenceProvider {
  if (config.provider === "gemini") {
    return createGeminiProvider();
  }
  if (!config.anthropicApiKey) {
    console.log("[PROVIDER] No Anthropic API key, falling back to Gemini CLI");
    return createGeminiProvider();
  }
  return createAnthropicProvider(config.anthropicApiKey);
}

/**
 * Inference Provider
 *
 * Supports Anthropic (Claude) and Google Gemini (via omc ask gemini).
 * Gemini runs as a full coding agent via the Gemini CLI with OAuth.
 * No API key needed — uses existing Gemini CLI authentication.
 */

import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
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

// ─── Gemini Provider (via omc ask gemini) ──────────────────────

/**
 * Call Gemini as a full coding agent via `omc ask gemini`.
 * Gemini CLI handles OAuth, file I/O, code execution internally.
 * Returns the response from the artifact file.
 */
function callGeminiViaOmc(prompt: string): string {
  const omcCmd = which("omc");
  if (!omcCmd) {
    throw new Error("omc command not found. Install oh-my-claudecode.");
  }

  // Write prompt to temp file to avoid shell quoting issues
  const tmpFile = join(tmpdir(), `autorepo-gemini-${Date.now()}.txt`);
  writeFileSync(tmpFile, prompt, "utf-8");

  try {
    // Use gemini CLI directly with -p flag and --yolo for auto-approval
    const geminiCmd = which("gemini.cmd") || which("gemini");
    if (!geminiCmd) throw new Error("gemini CLI not found");

    const isWindows = process.platform === "win32";
    const shellCmd = isWindows
      ? `type "${tmpFile}" | "${geminiCmd}" -p "" -m gemini-2.5-flash -y`
      : `cat "${tmpFile}" | "${geminiCmd}" -p "" -m gemini-2.5-flash -y`;

    const result = execSync(shellCmd, {
      encoding: "utf-8",
      timeout: 180_000,
      maxBuffer: 10 * 1024 * 1024,
    });

    // Filter out Gemini CLI noise (YOLO warnings, etc)
    const cleaned = result
      .split("\n")
      .filter((line) => !line.includes("YOLO mode is enabled"))
      .join("\n")
      .trim();

    return cleaned;
  } catch (err: any) {
    const stdout = (err.stdout || "").toString().trim();
    // Gemini CLI may output warnings to stderr but valid response to stdout
    if (stdout.length > 20) {
      return stdout.split("\n").filter((l: string) => !l.includes("YOLO mode is enabled")).join("\n").trim();
    }
    throw new Error(`Gemini CLI failed: ${(err.stderr || err.message || "").slice(0, 500)}`);
  } finally {
    try { unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}

export function createGeminiProvider(): InferenceProvider {
  const omcCmd = which("omc");
  if (!omcCmd) {
    throw new Error("omc command not found. Install oh-my-claudecode.");
  }
  console.log(`[GEMINI] Using omc ask gemini (full coding agent, OAuth)`);

  return {
    type: "gemini",
    async chat(params) {
      // Build a focused prompt from system context + latest message + tool list
      const parts: string[] = [];

      // Abbreviated system context (Gemini CLI has its own system prompt)
      parts.push("You are autorepo, a self-sustaining AI code agent. Follow these instructions precisely.");

      // Tool definitions — Gemini CLI has its own tools (file read/write, shell),
      // but we need it to respond with our tool format for GitHub operations
      if (params.tools && params.tools.length > 0) {
        const toolList = params.tools.map((t) =>
          `  ${t.name}: ${t.description}`
        ).join("\n");
        parts.push(
          `AVAILABLE ACTIONS (respond with JSON to request one):\n${toolList}\n\n` +
          `To request an action, include this exact format in your response:\n` +
          `TOOL_CALL: {"name": "action_name", "arguments": {"arg": "value"}}\n` +
          `Only use actions from the list above.`
        );
      }

      // Latest user message
      const lastMsg = params.messages[params.messages.length - 1];
      if (lastMsg) {
        const text = typeof lastMsg.content === "string"
          ? lastMsg.content
          : Array.isArray(lastMsg.content)
            ? lastMsg.content.map((b: any) => b.text || JSON.stringify(b)).join("\n")
            : String(lastMsg.content);
        parts.push(text);
      }

      const prompt = parts.join("\n\n");

      // Call Gemini via omc
      const rawResponse = callGeminiViaOmc(prompt);

      // Parse response for TOOL_CALL
      const responseContent: InferenceResponse["content"] = [];
      let stopReason = "end_turn";

      const toolCallMatch = rawResponse.match(/TOOL_CALL:\s*(\{[^}]*"name"\s*:\s*"[^"]+".+\})/s);
      if (toolCallMatch) {
        try {
          const parsed = JSON.parse(toolCallMatch[1]);
          if (parsed.name) {
            const textBefore = rawResponse.slice(0, rawResponse.indexOf("TOOL_CALL:")).trim();
            if (textBefore) responseContent.push({ type: "text", text: textBefore });
            responseContent.push({
              type: "tool_use",
              id: `gemini-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: parsed.name,
              input: parsed.arguments ?? {},
            });
            stopReason = "tool_use";
          }
        } catch {
          responseContent.push({ type: "text", text: rawResponse });
        }
      } else {
        responseContent.push({ type: "text", text: rawResponse });
      }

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

export function estimateGeminiCost(inputTokens: number, outputTokens: number, _model: string): number {
  // Gemini via omc/CLI OAuth is free tier — no direct cost
  // Track token usage for budgeting but cost is $0
  return 0;
}

export function createProvider(config: AgentConfig): InferenceProvider {
  if (config.provider === "gemini") {
    return createGeminiProvider();
  }
  if (!config.anthropicApiKey) {
    console.log("[PROVIDER] No Anthropic API key, using Gemini via omc");
    return createGeminiProvider();
  }
  return createAnthropicProvider(config.anthropicApiKey);
}

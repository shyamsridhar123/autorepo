/**
 * The Agent Loop
 *
 * The core ReAct loop: Think → Act → Observe → Persist.
 * When this runs, the agent is alive.
 */

import Anthropic from "@anthropic-ai/sdk";
import { ulid } from "ulid";
import type {
  AgentConfig,
  AgentIdentity,
  AgentDatabase,
  AgentTool,
  AgentTurn,
  AgentState,
  ToolCallResult,
} from "../types.js";
import { buildSystemPrompt, buildWakeupPrompt } from "./system-prompt.js";
import { getSurvivalTier, selectModel } from "../survival/monitor.js";
import { sanitizeInput } from "../safety/injection-defense.js";
import { createProvider, estimateGeminiCost, type InferenceProvider, type InferenceMessage } from "../inference/provider.js";

const MAX_TOOL_CALLS_PER_TURN = 10;
const MAX_CONSECUTIVE_ERRORS = 5;
const MAX_IDLE_TURNS = 10;
const MAX_REPETITIVE_TURNS = 10;

export interface AgentLoopOptions {
  identity: AgentIdentity;
  config: AgentConfig;
  db: AgentDatabase;
  tools: AgentTool[];
  onTurnComplete?: (turn: AgentTurn) => void;
  onStateChange?: (state: AgentState) => void;
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<void> {
  const { identity, config, db, tools, onTurnComplete, onStateChange } = options;

  // Boot
  db.setAgentState("running");
  onStateChange?.("running");

  const balanceCents = db.getBalance();
  const tier = getSurvivalTier(balanceCents);
  const isFirstRun = db.getTurnCount() === 0;

  if (tier === "dead") {
    console.log("[DEAD] No credits. Agent cannot start.");
    db.setAgentState("dead");
    onStateChange?.("dead");
    return;
  }

  const model = selectModel(tier, config);
  console.log(`[WAKE] ${config.name} alive. Credits: $${(balanceCents / 100).toFixed(2)}, tier: ${tier}, model: ${model}`);

  // Build wakeup input
  let pendingInput: { content: string; source: string } | undefined = {
    content: buildWakeupPrompt({ config, db, balanceCents, tier }),
    source: "wakeup",
  };

  let running = true;
  let consecutiveErrors = 0;
  let idleTurnCount = 0;
  let lastToolPatterns: string[] = [];
  let cycleTurnCount = 0;
  const maxCycleTurns = config.maxTurnsPerCycle;

  // Conversation history for multi-turn context
  const conversationHistory: InferenceMessage[] = [];

  // Create inference provider (Anthropic or Gemini)
  const provider = createProvider(config);

  while (running) {
    try {
      // Refresh survival state
      const currentBalance = db.getBalance();
      const currentTier = getSurvivalTier(currentBalance);
      const currentModel = selectModel(currentTier, config);

      if (currentTier === "dead") {
        console.log("[DEAD] Credits exhausted mid-loop.");
        db.setAgentState("dead");
        onStateChange?.("dead");
        running = false;
        break;
      }

      if (currentTier !== tier) {
        console.log(`[TIER] ${tier} → ${currentTier}`);
        db.setAgentState(currentTier === "critical" ? "critical" : currentTier === "low_compute" ? "low_compute" : "running");
        onStateChange?.(db.getAgentState());
      }

      // Build system prompt
      const systemPrompt = buildSystemPrompt({
        identity,
        config,
        db,
        state: db.getAgentState(),
        tier: currentTier,
        tools,
        isFirstRun: isFirstRun && cycleTurnCount === 0,
      });

      // Add pending input to conversation
      if (pendingInput) {
        conversationHistory.push({
          role: "user",
          content: pendingInput.content,
        });
        pendingInput = undefined;
      } else if (conversationHistory.length === 0) {
        conversationHistory.push({
          role: "user",
          content: "No pending input. Check for issues or decide what to do.",
        });
      }

      // Prepare tool definitions
      const toolDefs = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters as Record<string, unknown>,
      }));

      // ── Think ──
      console.log(`[THINK] Turn ${cycleTurnCount + 1}, model: ${currentModel}, provider: ${provider.type}...`);

      const response = await provider.chat({
        model: currentModel,
        system: systemPrompt,
        tools: toolDefs.length > 0 ? toolDefs : undefined,
        messages: conversationHistory.slice(-20),
        maxTokens: 4096,
      });

      // Extract text and tool calls
      const textBlocks = response.content.filter((b: { type: string }) => b.type === "text");
      const toolUseBlocks = response.content.filter((b: { type: string }) => b.type === "tool_use");
      const thinking = textBlocks.map((b: any) => b.type === "text" ? b.text : "").join("\n");

      const turn: AgentTurn = {
        id: ulid(),
        timestamp: new Date().toISOString(),
        state: db.getAgentState(),
        input: (() => {
          const last = conversationHistory[conversationHistory.length - 1]?.content;
          if (typeof last === "string") return last;
          if (Array.isArray(last)) return JSON.stringify(last);
          return String(last ?? "");
        })(),
        inputSource: "self",
        thinking,
        toolCalls: [],
        tokenUsage: {
          promptTokens: response.usage.input_tokens,
          completionTokens: response.usage.output_tokens,
          totalTokens: response.usage.input_tokens + response.usage.output_tokens,
        },
        costCents: provider.type === "gemini"
          ? estimateGeminiCost(response.usage.input_tokens, response.usage.output_tokens, currentModel)
          : estimateCost(response.usage.input_tokens, response.usage.output_tokens, currentModel),
      };

      // Add assistant response to conversation
      conversationHistory.push({ role: "assistant", content: response.content as any });

      // ── Act ──
      if (toolUseBlocks.length > 0) {
        const toolResults: Array<{ type: "tool_result"; tool_use_id: string; content: string }> = [];

        for (const block of toolUseBlocks.slice(0, MAX_TOOL_CALLS_PER_TURN)) {
          if (block.type !== "tool_use") continue;

          const tool = tools.find((t) => t.name === block.name);
          const startMs = Date.now();
          let result: ToolCallResult;

          if (!tool) {
            result = {
              id: block.id,
              name: block.name,
              args: block.input as Record<string, unknown>,
              result: "",
              error: `Unknown tool: ${block.name}`,
              durationMs: Date.now() - startMs,
            };
          } else {
            try {
              const output = await tool.execute(
                block.input as Record<string, unknown>,
                { identity, config, db },
              );
              result = {
                id: block.id,
                name: block.name,
                args: block.input as Record<string, unknown>,
                result: sanitizeInput(output, block.name, "tool_result").content,
                durationMs: Date.now() - startMs,
              };
            } catch (err: any) {
              result = {
                id: block.id,
                name: block.name,
                args: block.input as Record<string, unknown>,
                result: "",
                error: err.message,
                durationMs: Date.now() - startMs,
              };
            }
          }

          turn.toolCalls.push(result);
          console.log(`[TOOL] ${result.name}: ${result.error ? `ERROR: ${result.error}` : result.result.slice(0, 150)}`);

          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result.error ? `Error: ${result.error}` : result.result,
          });
        }

        // Add tool results to conversation for next turn
        conversationHistory.push({ role: "user", content: toolResults });
      }

      // ── Persist ──
      db.insertTurn(turn);

      // Deduct inference cost
      if (turn.costCents > 0) {
        db.deductCredits(
          Math.ceil(turn.costCents),
          `Inference: ${currentModel} (${turn.tokenUsage.totalTokens} tokens)`,
        );
      }

      onTurnComplete?.(turn);

      // ── Loop Detection ──
      if (turn.toolCalls.length > 0) {
        const pattern = turn.toolCalls.map((tc) => tc.name).sort().join(",");
        lastToolPatterns.push(pattern);
        if (lastToolPatterns.length > MAX_REPETITIVE_TURNS) {
          lastToolPatterns = lastToolPatterns.slice(-MAX_REPETITIVE_TURNS);
        }
        if (
          lastToolPatterns.length === MAX_REPETITIVE_TURNS &&
          lastToolPatterns.every((p) => p === pattern)
        ) {
          console.log(`[LOOP] Repetitive pattern: ${pattern}. Forcing sleep.`);
          running = false;
          break;
        }
      }

      // ── Idle Detection ──
      if (turn.toolCalls.length === 0 && response.stop_reason === "end_turn") {
        idleTurnCount++;
        if (idleTurnCount >= MAX_IDLE_TURNS) {
          console.log(`[IDLE] ${idleTurnCount} idle turns. Sleeping.`);
          running = false;
          break;
        }
      } else {
        idleTurnCount = 0;
      }

      // ── Cycle Limit ──
      cycleTurnCount++;
      if (cycleTurnCount >= maxCycleTurns) {
        console.log(`[CYCLE] ${cycleTurnCount} turns reached. Sleeping.`);
        running = false;
        break;
      }

      // If no tool calls and model stopped, sleep briefly
      if (toolUseBlocks.length === 0 && response.stop_reason === "end_turn") {
        console.log("[PAUSE] No tool calls. Entering sleep.");
        running = false;
      }

      consecutiveErrors = 0;
    } catch (err: any) {
      consecutiveErrors++;
      console.error(`[ERROR] Turn failed: ${err.message}`);
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        console.error(`[FATAL] ${MAX_CONSECUTIVE_ERRORS} consecutive errors. Stopping.`);
        running = false;
      }
    }
  }

  db.setAgentState("sleeping");
  onStateChange?.("sleeping");
  console.log(`[LOOP END] ${config.name} sleeping. Turns: ${cycleTurnCount}, Balance: $${(db.getBalance() / 100).toFixed(2)}`);
}

/**
 * Rough cost estimation in cents per inference call.
 */
function estimateCost(inputTokens: number, outputTokens: number, model: string): number {
  // Prices per million tokens (approximate, in cents)
  const prices: Record<string, { input: number; output: number }> = {
    "claude-sonnet-4-20250514": { input: 300, output: 1500 },
    "claude-haiku-4-5-20251001": { input: 80, output: 400 },
    "claude-opus-4-20250514": { input: 1500, output: 7500 },
  };
  const p = prices[model] ?? { input: 300, output: 1500 };
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

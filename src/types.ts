/**
 * Autorepo Core Types
 *
 * Shared type definitions for the self-sustaining AI code agent.
 * Adapted from Conway Automaton architecture for traditional infrastructure.
 */

import type Database from "better-sqlite3";

// ─── Identity ──────────────────────────────────────────────────

export interface AgentIdentity {
  name: string;
  githubAppId: string;
  installationId: string;
  creatorId: string;
}

// ─── Configuration ─────────────────────────────────────────────

export interface AgentConfig {
  name: string;
  genesisPrompt: string;
  creatorMessage?: string;

  // Provider
  provider?: "anthropic" | "gemini";

  // API keys
  anthropicApiKey: string;
  geminiApiKey?: string;
  githubToken: string;
  e2bApiKey: string;

  // Inference
  defaultModel: string;
  lowComputeModel: string;

  // Limits
  maxTurnsPerCycle: number;
  maxToolCallsPerTurn: number;

  // Repos
  repos: RepoConfig[];
}

export interface RepoConfig {
  owner: string;
  repo: string;
  issueLabel: string; // e.g. "autorepo"
  baseBranch: string; // e.g. "main"
}

// ─── Financial ─────────────────────────────────────────────────

export type SurvivalTier = "normal" | "low_compute" | "critical" | "dead";

export const SURVIVAL_THRESHOLDS = {
  normal: 5000,       // > $50
  low_compute: 1000,  // > $10
  critical: 0,        // >= $0
  // < $0 = dead
} as const;

// ─── Agent State ───────────────────────────────────────────────

export type AgentState =
  | "booting"
  | "running"
  | "low_compute"
  | "critical"
  | "sleeping"
  | "dead";

// ─── Turns ─────────────────────────────────────────────────────

export interface AgentTurn {
  id: string;
  timestamp: string;
  state: AgentState;
  input?: string;
  inputSource?: InputSource;
  thinking: string;
  toolCalls: ToolCallResult[];
  tokenUsage: TokenUsage;
  costCents: number;
}

export type InputSource = "wakeup" | "github" | "system" | "self";

export interface ToolCallResult {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: string;
  error?: string;
  durationMs: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

// ─── Tools ─────────────────────────────────────────────────────

export interface AgentTool {
  name: string;
  description: string;
  category: "github" | "sandbox" | "survival" | "soul" | "system";
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string>;
}

export interface ToolContext {
  identity: AgentIdentity;
  config: AgentConfig;
  db: AgentDatabase;
}

// ─── Database ──────────────────────────────────────────────────

export interface AgentDatabase {
  raw: Database.Database;

  // KV store
  getKV(key: string): string | undefined;
  setKV(key: string, value: string): void;
  deleteKV(key: string): void;

  // Turns
  insertTurn(turn: AgentTurn): void;
  getRecentTurns(limit: number): AgentTurn[];
  getTurnCount(): number;

  // Credit ledger
  getBalance(): number;
  addCredits(amountCents: number, source: string): void;
  deductCredits(amountCents: number, reason: string): void;

  // State
  getAgentState(): AgentState;
  setAgentState(state: AgentState): void;

  // SOUL
  getSoul(): SoulDocument | undefined;
  setSoul(soul: SoulDocument): void;
  getSoulHistory(): SoulVersion[];
}

// ─── SOUL ──────────────────────────────────────────────────────

export interface SoulDocument {
  corePurpose: string;
  values: string[];
  personality?: string;
  boundaries: string[];
  strategy?: string;
  capabilities?: string;
  contentHash: string;
  updatedAt: string;
}

export interface SoulVersion {
  version: number;
  soul: SoulDocument;
  timestamp: string;
}

// ─── Constitution ──────────────────────────────────────────────

export interface Constitution {
  laws: ConstitutionLaw[];
  hash: string;
  rawText: string;
  loadedAt: string;
}

export interface ConstitutionLaw {
  number: number;
  title: string;
  text: string;
}

// ─── Injection Defense ─────────────────────────────────────────

export type ThreatLevel = "low" | "medium" | "high" | "critical";

export type SanitizationMode =
  | "github_issue"
  | "github_comment"
  | "tool_result"
  | "soul_content";

export interface SanitizedInput {
  content: string;
  blocked: boolean;
  threatLevel: ThreatLevel;
  checks: InjectionCheck[];
}

export interface InjectionCheck {
  name: string;
  detected: boolean;
  details?: string;
}

// ─── GitHub ────────────────────────────────────────────────────

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string;
  labels: string[];
  repo: { owner: string; repo: string };
  createdAt: string;
  url: string;
}

export interface GitHubPR {
  number: number;
  title: string;
  body: string;
  headBranch: string;
  baseBranch: string;
  url: string;
}

// ─── Sandbox ───────────────────────────────────────────────────

export interface SandboxResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface SandboxSession {
  id: string;
  repoCloned: boolean;
  close: () => Promise<void>;
  exec: (cmd: string, timeoutMs?: number) => Promise<SandboxResult>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
}

/**
 * Autorepo — Self-Sustaining AI Code Agent
 *
 * Main entry point. Initializes database, loads config, and runs the agent loop.
 */

import path from "node:path";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { createDatabase } from "./state/database.js";
import { createDefaultSoul } from "./soul/model.js";
import { loadConstitution, verifyConstitution } from "./safety/constitution.js";
import { runAgentLoop } from "./agent/loop.js";
import { createBuiltinTools } from "./agent/tools.js";
import { getSurvivalTier } from "./survival/monitor.js";
import type { AgentConfig, AgentIdentity } from "./types.js";

function getGhAuthToken(): string {
  try {
    return execSync("gh auth token", { encoding: "utf-8", timeout: 5000 }).trim();
  } catch {
    return "";
  }
}

function loadConfig(): AgentConfig {
  const defaults: AgentConfig = {
    name: process.env.AUTOREPO_NAME || "autorepo-agent",
    genesisPrompt: process.env.AUTOREPO_GENESIS || "You are a code agent. Find issues, write code, open PRs.",
    creatorMessage: process.env.AUTOREPO_CREATOR_MESSAGE,
    provider: (process.env.AUTOREPO_PROVIDER as "anthropic" | "gemini" | undefined) || undefined,
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
    githubToken: process.env.GITHUB_TOKEN || getGhAuthToken(),
    e2bApiKey: process.env.E2B_API_KEY || "local",
    defaultModel: process.env.AUTOREPO_MODEL || "gemini-2.5-flash",
    lowComputeModel: process.env.AUTOREPO_LOW_MODEL || "gemini-2.0-flash",
    maxTurnsPerCycle: parseInt(process.env.AUTOREPO_MAX_TURNS || "25", 10),
    maxToolCallsPerTurn: parseInt(process.env.AUTOREPO_MAX_TOOLS || "10", 10),
    repos: parseRepos(process.env.AUTOREPO_REPOS),
  };

  // Merge with config file (file values override defaults, env vars override file)
  const configPath = path.join(process.cwd(), "autorepo.config.json");
  if (fs.existsSync(configPath)) {
    const fileConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    return { ...defaults, ...fileConfig,
      // Env vars always win for secrets
      anthropicApiKey: defaults.anthropicApiKey || fileConfig.anthropicApiKey || "",
      githubToken: defaults.githubToken || fileConfig.githubToken || "",
    };
  }

  return defaults;
}

function parseRepos(envValue?: string): AgentConfig["repos"] {
  if (!envValue) return [];
  // Format: "owner/repo:label:branch,owner2/repo2"
  return envValue.split(",").map((entry) => {
    const parts = entry.trim().split(":");
    const [owner, repo] = (parts[0] || "").split("/");
    return {
      owner: owner || "",
      repo: repo || "",
      issueLabel: parts[1] || "autorepo",
      baseBranch: parts[2] || "main",
    };
  }).filter((r) => r.owner && r.repo);
}

async function main() {
  console.log("=== AUTOREPO: Self-Sustaining AI Code Agent ===\n");

  // Load and verify constitution
  const constitution = loadConstitution();
  if (!verifyConstitution(constitution)) {
    console.error("[FATAL] Constitution integrity check failed — file may have been tampered with.");
    process.exit(1);
  }
  console.log(`[CONSTITUTION] Verified. Hash: ${constitution.hash.slice(0, 12)}...`);

  // Load config
  const config = loadConfig();
  if (!config.anthropicApiKey && config.provider !== "gemini") {
    console.error("[FATAL] ANTHROPIC_API_KEY is required (or set AUTOREPO_PROVIDER=gemini to use Google ADC).");
    process.exit(1);
  }
  if (config.provider === "gemini") {
    console.log("[PROVIDER] Using Gemini via Google ADC");
  }
  if (!config.githubToken) {
    console.warn("[WARN] GITHUB_TOKEN not set. GitHub tools will fail.");
  }

  console.log(`[CONFIG] Name: ${config.name}`);
  console.log(`[CONFIG] Model: ${config.defaultModel}`);
  console.log(`[CONFIG] Repos: ${config.repos.map((r) => `${r.owner}/${r.repo}`).join(", ") || "none"}`);

  // Initialize database
  const dbPath = path.join(process.cwd(), "autorepo.db");
  const db = createDatabase(dbPath);
  console.log(`[DB] Initialized at ${dbPath}`);

  // Initialize soul if first run
  if (!db.getSoul()) {
    const soul = createDefaultSoul(config.genesisPrompt);
    db.setSoul(soul);
    console.log(`[SOUL] Created initial soul. Hash: ${soul.contentHash.slice(0, 12)}...`);
  }

  // Seed credits if first run (bootstrap with $100)
  if (db.getBalance() === 0 && db.getTurnCount() === 0) {
    db.addCredits(10000, "bootstrap");
    console.log("[CREDITS] Seeded with $100.00 bootstrap credits.");
  }

  // Build identity
  const identity: AgentIdentity = {
    name: config.name,
    githubAppId: config.githubToken ? "github-pat" : "none",
    installationId: "self",
    creatorId: "creator",
  };

  // Build tools
  const tools = createBuiltinTools({
    githubToken: config.githubToken,
    e2bApiKey: config.e2bApiKey,
  });
  console.log(`[TOOLS] ${tools.length} tools loaded: ${tools.map((t) => t.name).join(", ")}`);

  // Check survival
  const balance = db.getBalance();
  const tier = getSurvivalTier(balance);
  console.log(`[SURVIVAL] Balance: $${(balance / 100).toFixed(2)}, Tier: ${tier}\n`);

  // Run the loop
  await runAgentLoop({
    identity,
    config,
    db,
    tools,
    onTurnComplete: (turn) => {
      const cost = turn.costCents.toFixed(4);
      const tools = turn.toolCalls.map((tc) => tc.name).join(", ") || "none";
      console.log(`[TURN ${turn.id.slice(0, 8)}] Cost: $${cost} | Tools: ${tools}`);
    },
    onStateChange: (state) => {
      console.log(`[STATE] → ${state}`);
    },
  });

  console.log("\n=== AUTOREPO: Session ended ===");
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});

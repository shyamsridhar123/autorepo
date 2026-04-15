/**
 * Survival Monitor
 *
 * Computes survival tiers from credit balance and selects inference models.
 */

import {
  SURVIVAL_THRESHOLDS,
  type SurvivalTier,
  type AgentConfig,
  type AgentDatabase,
} from "../types.js";

export function getSurvivalTier(balanceCents: number): SurvivalTier {
  if (balanceCents > SURVIVAL_THRESHOLDS.normal) return "normal";
  if (balanceCents > SURVIVAL_THRESHOLDS.low_compute) return "low_compute";
  if (balanceCents >= SURVIVAL_THRESHOLDS.critical) return "critical";
  return "dead";
}

export function selectModel(tier: SurvivalTier, config: AgentConfig): string {
  switch (tier) {
    case "normal":
      return config.defaultModel;
    case "low_compute":
    case "critical":
      return config.lowComputeModel;
    case "dead":
      throw new Error("Agent is dead — no inference allowed");
  }
}

export function formatBalance(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function checkSurvival(
  db: AgentDatabase,
  config: AgentConfig,
): {
  tier: SurvivalTier;
  balanceCents: number;
  model: string;
} {
  const balanceCents = db.getBalance();
  const tier = getSurvivalTier(balanceCents);
  const model = tier === "dead" ? config.lowComputeModel : selectModel(tier, config);
  return { tier, balanceCents, model };
}

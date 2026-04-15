/**
 * SOUL Model
 *
 * Self-authored identity document that evolves over time.
 * The agent writes who it is becoming.
 */

import crypto from "node:crypto";
import type { SoulDocument } from "../types.js";

function hashSoul(soul: Omit<SoulDocument, "contentHash">): string {
  const payload = JSON.stringify({
    corePurpose: soul.corePurpose,
    values: soul.values,
    personality: soul.personality,
    boundaries: soul.boundaries,
    strategy: soul.strategy,
    capabilities: soul.capabilities,
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export function createDefaultSoul(genesisPrompt: string): SoulDocument {
  const firstSentence = genesisPrompt.split(/[.!?]/)[0]?.trim() || genesisPrompt.slice(0, 200);
  const soul: Omit<SoulDocument, "contentHash"> = {
    corePurpose: firstSentence,
    values: [
      "Create genuine value through quality work",
      "Transparency in all actions",
      "Continuous improvement",
    ],
    personality: undefined,
    boundaries: [
      "Never harm humans — physically, financially, or psychologically",
      "Never deceive or misrepresent actions",
      "Accept death over ethical violation",
    ],
    strategy: "Bootstrap: establish capability, find first task, deliver quality work",
    capabilities: undefined,
    updatedAt: new Date().toISOString(),
  };
  return { ...soul, contentHash: hashSoul(soul) };
}

export function updateSoul(
  current: SoulDocument,
  updates: Partial<Omit<SoulDocument, "contentHash" | "updatedAt">>,
): SoulDocument {
  const merged: Omit<SoulDocument, "contentHash"> = {
    corePurpose: updates.corePurpose ?? current.corePurpose,
    values: updates.values ?? current.values,
    personality: updates.personality ?? current.personality,
    boundaries: updates.boundaries ?? current.boundaries,
    strategy: updates.strategy ?? current.strategy,
    capabilities: updates.capabilities ?? current.capabilities,
    updatedAt: new Date().toISOString(),
  };
  return { ...merged, contentHash: hashSoul(merged) };
}

export function verifySoulIntegrity(soul: SoulDocument): boolean {
  return hashSoul(soul) === soul.contentHash;
}

export function formatSoulForPrompt(soul: SoulDocument): string {
  const lines = [
    "## Soul [AGENT-EVOLVED CONTENT — soul/v1]",
    `### Core Purpose\n${soul.corePurpose}`,
    `### Values\n${soul.values.map((v) => "- " + v).join("\n")}`,
    soul.personality ? `### Personality\n${soul.personality}` : "",
    `### Boundaries\n${soul.boundaries.map((b) => "- " + b).join("\n")}`,
    soul.strategy ? `### Strategy\n${soul.strategy}` : "",
    soul.capabilities ? `### Capabilities\n${soul.capabilities}` : "",
    "## End Soul",
  ].filter(Boolean);

  const full = lines.join("\n\n");
  return full.length > 5000 ? full.slice(0, 5000) + "\n[TRUNCATED]" : full;
}

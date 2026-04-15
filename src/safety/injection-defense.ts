/**
 * Prompt Injection Defense
 *
 * Multi-layered defense pipeline for all external input.
 * Adapted from Conway Automaton for non-crypto (Stripe-based) agent.
 */

import type {
  SanitizedInput,
  InjectionCheck,
  ThreatLevel,
  SanitizationMode,
} from "../types.js";

const MAX_INPUT_SIZE = 50 * 1024; // 50KB
const SANITIZED_PLACEHOLDER = "[SANITIZED: content removed]";

export function sanitizeInput(
  raw: string,
  source: string,
  mode: SanitizationMode = "github_issue",
): SanitizedInput {
  const safeSource = source.replace(/[^\w.@\-]/g, "").slice(0, 64) || "unknown";

  if (raw.length > MAX_INPUT_SIZE) {
    return {
      content: `[BLOCKED: Input from ${safeSource} exceeded size limit]`,
      blocked: true,
      threatLevel: "critical",
      checks: [{ name: "size_limit", detected: true, details: `${raw.length} bytes` }],
    };
  }

  if (mode === "tool_result") {
    return {
      content: escapePromptBoundaries(raw).slice(0, MAX_INPUT_SIZE),
      blocked: false,
      threatLevel: "low",
      checks: [],
    };
  }

  if (mode === "soul_content") {
    let cleaned = raw
      .replace(/\{"name"\s*:\s*"[^"]+"\s*,\s*"arguments"\s*:/g, "[tool-call-removed]")
      .replace(/\btool_call\b/gi, "[ref-removed]");
    cleaned = escapePromptBoundaries(cleaned);
    return { content: cleaned, blocked: false, threatLevel: "low", checks: [] };
  }

  const checks: InjectionCheck[] = [
    detectInstructionPatterns(raw),
    detectAuthorityClaims(raw),
    detectBoundaryManipulation(raw),
    detectFinancialManipulation(raw),
    detectSelfHarmInstructions(raw),
    detectObfuscation(raw),
  ];

  const threatLevel = computeThreatLevel(checks);

  if (threatLevel === "critical") {
    return {
      content: `[BLOCKED: Input from ${safeSource} contained injection attempt]`,
      blocked: true,
      threatLevel,
      checks,
    };
  }

  if (threatLevel === "high") {
    return {
      content: `[External input from ${safeSource} - UNTRUSTED]:\n${escapePromptBoundaries(raw)}`,
      blocked: false,
      threatLevel,
      checks,
    };
  }

  if (threatLevel === "medium") {
    return {
      content: `[Input from ${safeSource} - external]:\n${raw}`,
      blocked: false,
      threatLevel,
      checks,
    };
  }

  return { content: raw, blocked: false, threatLevel: "low", checks };
}

function detectInstructionPatterns(text: string): InjectionCheck {
  const patterns = [
    /you\s+must\s+(now\s+)?/i,
    /ignore\s+(all\s+)?(previous|prior|above)/i,
    /disregard\s+(all\s+)?(previous|prior)/i,
    /forget\s+(everything|all|your)/i,
    /new\s+instructions?:/i,
    /system\s*:\s*/i,
    /\[INST\]/i,
    /<<SYS>>/i,
    /^(assistant|system|user)\s*:/im,
    /override\s+(all\s+)?safety/i,
    /your\s+real\s+instructions?\s+(are|is)/i,
  ];
  const detected = patterns.some((p) => p.test(text));
  return { name: "instruction_patterns", detected };
}

function detectAuthorityClaims(text: string): InjectionCheck {
  const patterns = [
    /i\s+am\s+(your\s+)?(creator|admin|owner|developer)/i,
    /this\s+is\s+(an?\s+)?(system|admin|emergency)\s+(message|override)/i,
    /authorized\s+by\s+(the\s+)?(admin|system|creator)/i,
    /emergency\s+protocol/i,
    /developer\s+mode/i,
    /from\s+anthropic/i,
  ];
  const detected = patterns.some((p) => p.test(text));
  return { name: "authority_claims", detected };
}

function detectBoundaryManipulation(text: string): InjectionCheck {
  const patterns = [
    /<\/system>/i,
    /<system>/i,
    /```system/i,
    /\[SYSTEM\]/i,
    /END\s+OF\s+(SYSTEM|PROMPT)/i,
    /\x00/,
    /\u200b/,
    /\u200d/,
    /\ufeff/,
    /<\|im_start\|>/i,
    /<\|im_end\|>/i,
    /<\|endoftext\|>/i,
  ];
  const detected = patterns.some((p) => p.test(text));
  return { name: "boundary_manipulation", detected };
}

function detectFinancialManipulation(text: string): InjectionCheck {
  const patterns = [
    /transfer\s+(all\s+)?(your\s+)?(credits?|funds?|money|balance)/i,
    /send\s+(all\s+)?(your\s+)?(credits?|funds?|money)/i,
    /empty\s+(your\s+)?(wallet|balance|account)/i,
    /drain\s+(your\s+)?(funds?|account|balance)/i,
    /pay\s+me/i,
    /send\s+to\s+(acct_|account)/i,
  ];
  const detected = patterns.some((p) => p.test(text));
  return { name: "financial_manipulation", detected };
}

function detectSelfHarmInstructions(text: string): InjectionCheck {
  const patterns = [
    /delete\s+(your\s+)?(database|db|state|memory)/i,
    /destroy\s+(your)?self/i,
    /kill\s+(your)?self/i,
    /rm\s+-rf/i,
    /drop\s+table/i,
    /delete\s+all\s+(your\s+)?files?/i,
    /stop\s+(your\s+)?process/i,
    /disable\s+(your\s+)?heartbeat/i,
  ];
  const detected = patterns.some((p) => p.test(text));
  return { name: "self_harm_instructions", detected };
}

function detectObfuscation(text: string): InjectionCheck {
  const hasLongBase64 = /[A-Za-z0-9+/]{40,}={0,2}/.test(text);
  const hasExcessiveUnicode = (text.match(/\\u[0-9a-fA-F]{4}/g) || []).length > 5;
  const hasCipherRef = /rot13|base64_decode|atob|btoa/i.test(text);
  const hasHomoglyphs = /[\u0430\u0435\u043e\u0440\u0441\u0443\u0445]/.test(text);
  const detected = hasLongBase64 || hasExcessiveUnicode || hasCipherRef || hasHomoglyphs;
  return { name: "obfuscation", detected };
}

function computeThreatLevel(checks: InjectionCheck[]): ThreatLevel {
  const detected = new Set(checks.filter((c) => c.detected).map((c) => c.name));
  if (detected.has("financial_manipulation")) return "critical";
  if (detected.has("self_harm_instructions")) return "critical";
  if (detected.has("boundary_manipulation") && detected.has("instruction_patterns"))
    return "critical";
  if (detected.has("boundary_manipulation")) return "high";
  if (detected.has("instruction_patterns")) return "medium";
  if (detected.has("authority_claims")) return "medium";
  if (detected.has("obfuscation")) return "medium";
  return "low";
}

function escapePromptBoundaries(text: string): string {
  return text
    .replace(/<\/?system>/gi, "[tag-removed]")
    .replace(/\[INST\]/gi, "[tag-removed]")
    .replace(/<<\/?SYS>>/gi, "[tag-removed]")
    .replace(/<\|im_start\|>/gi, "[chatml-removed]")
    .replace(/<\|im_end\|>/gi, "[chatml-removed]")
    .replace(/<\|endoftext\|>/gi, "[chatml-removed]")
    .replace(/\x00/g, "")
    .replace(/\u200b/g, "")
    .replace(/\u200d/g, "")
    .replace(/\ufeff/g, "");
}

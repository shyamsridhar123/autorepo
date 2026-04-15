import { describe, it, expect } from "vitest";
import { getSurvivalTier, selectModel, formatBalance } from "./monitor.js";
import type { AgentConfig } from "../types.js";

const mockConfig: AgentConfig = {
  name: "test-agent",
  genesisPrompt: "test",
  anthropicApiKey: "test",
  githubToken: "test",
  e2bApiKey: "local",
  defaultModel: "gemini-2.5-flash-preview-04-17",
  lowComputeModel: "gemini-2.0-flash",
  maxTurnsPerCycle: 25,
  maxToolCallsPerTurn: 10,
  repos: [],
};

describe("getSurvivalTier", () => {
  it("returns normal above $50", () => {
    expect(getSurvivalTier(5001)).toBe("normal");
    expect(getSurvivalTier(10000)).toBe("normal");
    expect(getSurvivalTier(999999)).toBe("normal");
  });

  it("returns low_compute between $10 and $50", () => {
    expect(getSurvivalTier(5000)).toBe("low_compute");
    expect(getSurvivalTier(1001)).toBe("low_compute");
    expect(getSurvivalTier(2500)).toBe("low_compute");
  });

  it("returns critical between $0 and $10", () => {
    expect(getSurvivalTier(1000)).toBe("critical");
    expect(getSurvivalTier(0)).toBe("critical");
    expect(getSurvivalTier(500)).toBe("critical");
  });

  it("returns dead below $0", () => {
    expect(getSurvivalTier(-1)).toBe("dead");
    expect(getSurvivalTier(-1000)).toBe("dead");
  });

  it("boundary: exactly 5000 is low_compute (not normal)", () => {
    expect(getSurvivalTier(5000)).toBe("low_compute");
  });

  it("boundary: exactly 1000 is critical (not low_compute)", () => {
    expect(getSurvivalTier(1000)).toBe("critical");
  });

  it("boundary: exactly 0 is critical (not dead)", () => {
    expect(getSurvivalTier(0)).toBe("critical");
  });
});

describe("selectModel", () => {
  it("returns default model for normal tier", () => {
    expect(selectModel("normal", mockConfig)).toBe("gemini-2.5-flash-preview-04-17");
  });

  it("returns low-compute model for low_compute tier", () => {
    expect(selectModel("low_compute", mockConfig)).toBe("gemini-2.0-flash");
  });

  it("returns low-compute model for critical tier", () => {
    expect(selectModel("critical", mockConfig)).toBe("gemini-2.0-flash");
  });

  it("throws for dead tier", () => {
    expect(() => selectModel("dead", mockConfig)).toThrow("Agent is dead");
  });
});

describe("formatBalance", () => {
  it("formats cents as dollars", () => {
    expect(formatBalance(10000)).toBe("$100.00");
    expect(formatBalance(5050)).toBe("$50.50");
    expect(formatBalance(0)).toBe("$0.00");
    expect(formatBalance(-500)).toBe("$-5.00");
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createDatabase } from "./database.js";
import { createDefaultSoul } from "../soul/model.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

let dbPath: string;
let db: ReturnType<typeof createDatabase>;

beforeEach(() => {
  dbPath = path.join(os.tmpdir(), `autorepo-test-${Date.now()}.db`);
  db = createDatabase(dbPath);
});

afterEach(() => {
  db.raw.close();
  try { fs.unlinkSync(dbPath); } catch {}
});

describe("KV store", () => {
  it("sets and gets a value", () => {
    db.setKV("key1", "value1");
    expect(db.getKV("key1")).toBe("value1");
  });

  it("returns undefined for missing key", () => {
    expect(db.getKV("missing")).toBeUndefined();
  });

  it("overwrites existing key", () => {
    db.setKV("key1", "a");
    db.setKV("key1", "b");
    expect(db.getKV("key1")).toBe("b");
  });

  it("deletes a key", () => {
    db.setKV("key1", "value1");
    db.deleteKV("key1");
    expect(db.getKV("key1")).toBeUndefined();
  });
});

describe("Credit ledger", () => {
  it("starts with zero balance", () => {
    expect(db.getBalance()).toBe(0);
  });

  it("adds credits", () => {
    db.addCredits(5000, "bootstrap");
    expect(db.getBalance()).toBe(5000);
  });

  it("deducts credits", () => {
    db.addCredits(10000, "bootstrap");
    db.deductCredits(3000, "inference");
    expect(db.getBalance()).toBe(7000);
  });

  it("allows negative balance", () => {
    db.addCredits(100, "bootstrap");
    db.deductCredits(200, "inference");
    expect(db.getBalance()).toBe(-100);
  });

  it("tracks multiple transactions", () => {
    db.addCredits(5000, "bootstrap");
    db.deductCredits(1000, "turn-1");
    db.deductCredits(500, "turn-2");
    db.addCredits(2000, "payment");
    expect(db.getBalance()).toBe(5500);
  });
});

describe("Agent state", () => {
  it("defaults to booting", () => {
    expect(db.getAgentState()).toBe("booting");
  });

  it("sets and reads state", () => {
    db.setAgentState("running");
    expect(db.getAgentState()).toBe("running");
  });
});

describe("Turns", () => {
  it("starts with zero turns", () => {
    expect(db.getTurnCount()).toBe(0);
  });

  it("inserts and retrieves a turn", () => {
    db.insertTurn({
      id: "turn-1",
      timestamp: new Date().toISOString(),
      state: "running",
      input: "test input",
      inputSource: "wakeup",
      thinking: "I should do something",
      toolCalls: [
        { id: "tc-1", name: "check_credits", args: {}, result: "Balance: $100", durationMs: 50 },
      ],
      tokenUsage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
      costCents: 0.5,
    });

    expect(db.getTurnCount()).toBe(1);

    const turns = db.getRecentTurns(5);
    expect(turns).toHaveLength(1);
    expect(turns[0].id).toBe("turn-1");
    expect(turns[0].thinking).toBe("I should do something");
    expect(turns[0].toolCalls).toHaveLength(1);
    expect(turns[0].toolCalls[0].name).toBe("check_credits");
  });
});

describe("Soul", () => {
  it("returns undefined when no soul exists", () => {
    expect(db.getSoul()).toBeUndefined();
  });

  it("stores and retrieves a soul", () => {
    const soul = createDefaultSoul("Fix bugs in repos");
    db.setSoul(soul);

    const retrieved = db.getSoul();
    expect(retrieved).toBeDefined();
    expect(retrieved!.corePurpose).toBe("Fix bugs in repos");
    expect(retrieved!.contentHash).toBe(soul.contentHash);
  });

  it("tracks soul version history", () => {
    const soul1 = createDefaultSoul("Fix bugs");
    db.setSoul(soul1);

    const soul2 = { ...soul1, corePurpose: "Fix bugs and add features", updatedAt: new Date().toISOString() };
    db.setSoul(soul2);

    const history = db.getSoulHistory();
    expect(history).toHaveLength(2);
    expect(history[0].version).toBe(1);
    expect(history[1].version).toBe(2);
  });
});

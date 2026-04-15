/**
 * Database Layer
 *
 * SQLite-backed persistence for agent state, turns, credits, and soul.
 */

import Database from "better-sqlite3";
import type {
  AgentDatabase,
  AgentState,
  AgentTurn,
  SoulDocument,
  SoulVersion,
  ToolCallResult,
} from "../types.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  state TEXT NOT NULL,
  input TEXT,
  input_source TEXT,
  thinking TEXT NOT NULL,
  token_usage TEXT NOT NULL,
  cost_cents REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  turn_id TEXT NOT NULL,
  name TEXT NOT NULL,
  args TEXT NOT NULL,
  result TEXT NOT NULL,
  error TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (turn_id) REFERENCES turns(id)
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  balance_cents INTEGER NOT NULL,
  source TEXT,
  reason TEXT
);
CREATE TABLE IF NOT EXISTS soul_versions (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  soul TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  timestamp TEXT NOT NULL
);
`;

export function createDatabase(dbPath: string): AgentDatabase {
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);

  const stmts = {
    getKV: db.prepare("SELECT value FROM kv WHERE key = ?"),
    setKV: db.prepare("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)"),
    deleteKV: db.prepare("DELETE FROM kv WHERE key = ?"),
    insertTurn: db.prepare(`INSERT INTO turns (id, timestamp, state, input, input_source, thinking, token_usage, cost_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    insertToolCall: db.prepare(`INSERT INTO tool_calls (id, turn_id, name, args, result, error, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    getRecentTurns: db.prepare("SELECT * FROM turns ORDER BY timestamp DESC LIMIT ?"),
    getToolCalls: db.prepare("SELECT * FROM tool_calls WHERE turn_id = ?"),
    countTurns: db.prepare("SELECT COUNT(*) as count FROM turns"),
    getLatestBalance: db.prepare("SELECT balance_cents FROM credit_ledger ORDER BY id DESC LIMIT 1"),
    insertLedgerEntry: db.prepare("INSERT INTO credit_ledger (timestamp, amount_cents, balance_cents, source, reason) VALUES (?, ?, ?, ?, ?)"),
    getLatestSoul: db.prepare("SELECT * FROM soul_versions ORDER BY version DESC LIMIT 1"),
    insertSoul: db.prepare("INSERT INTO soul_versions (soul, content_hash, timestamp) VALUES (?, ?, ?)"),
    getSoulHistory: db.prepare("SELECT * FROM soul_versions ORDER BY version ASC"),
  };

  const insertTurnTx = db.transaction((turn: AgentTurn) => {
    stmts.insertTurn.run(turn.id, turn.timestamp, turn.state, turn.input ?? null, turn.inputSource ?? null, turn.thinking, JSON.stringify(turn.tokenUsage), turn.costCents);
    for (const tc of turn.toolCalls) {
      stmts.insertToolCall.run(tc.id, turn.id, tc.name, JSON.stringify(tc.args), tc.result, tc.error ?? null, tc.durationMs);
    }
  });

  const agentDb: AgentDatabase = {
    raw: db,

    getKV(key: string): string | undefined {
      const row = stmts.getKV.get(key) as { value: string } | undefined;
      return row?.value;
    },
    setKV(key: string, value: string): void { stmts.setKV.run(key, value); },
    deleteKV(key: string): void { stmts.deleteKV.run(key); },

    insertTurn(turn: AgentTurn): void { insertTurnTx(turn); },

    getRecentTurns(limit: number): AgentTurn[] {
      const rows = stmts.getRecentTurns.all(limit) as any[];
      return rows.reverse().map((row) => {
        const toolCalls = (stmts.getToolCalls.all(row.id) as any[]).map((tc): ToolCallResult => ({
          id: tc.id, name: tc.name, args: JSON.parse(tc.args), result: tc.result, error: tc.error ?? undefined, durationMs: tc.duration_ms,
        }));
        return {
          id: row.id, timestamp: row.timestamp, state: row.state as AgentState, input: row.input ?? undefined, inputSource: row.input_source ?? undefined,
          thinking: row.thinking, toolCalls, tokenUsage: JSON.parse(row.token_usage), costCents: row.cost_cents,
        };
      });
    },

    getTurnCount(): number { return (stmts.countTurns.get() as { count: number }).count; },

    getBalance(): number {
      const row = stmts.getLatestBalance.get() as { balance_cents: number } | undefined;
      return row?.balance_cents ?? 0;
    },
    addCredits(amountCents: number, source: string): void {
      const newBalance = agentDb.getBalance() + amountCents;
      stmts.insertLedgerEntry.run(new Date().toISOString(), amountCents, newBalance, source, `Credit: +${amountCents} from ${source}`);
    },
    deductCredits(amountCents: number, reason: string): void {
      const newBalance = agentDb.getBalance() - amountCents;
      stmts.insertLedgerEntry.run(new Date().toISOString(), -amountCents, newBalance, "deduction", reason);
    },

    getAgentState(): AgentState { return (agentDb.getKV("agent_state") as AgentState) ?? "booting"; },
    setAgentState(state: AgentState): void { agentDb.setKV("agent_state", state); },

    getSoul(): SoulDocument | undefined {
      const row = stmts.getLatestSoul.get() as { soul: string } | undefined;
      if (!row) return undefined;
      return JSON.parse(row.soul);
    },
    setSoul(soul: SoulDocument): void { stmts.insertSoul.run(JSON.stringify(soul), soul.contentHash, soul.updatedAt); },
    getSoulHistory(): SoulVersion[] {
      return (stmts.getSoulHistory.all() as any[]).map((row) => ({ version: row.version, soul: JSON.parse(row.soul), timestamp: row.timestamp }));
    },
  };

  return agentDb;
}

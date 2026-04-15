/**
 * Sandbox Executor
 *
 * Isolated code execution. E2B when available, local fallback for dev.
 */

import { exec as execCb, execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import type { SandboxSession, SandboxResult } from "../types.js";

const execAsync = promisify(execCb);
const execFileAsync = promisify(execFileCb);

export async function createSandbox(apiKey: string, repoUrl?: string): Promise<SandboxSession> {
  if (!apiKey || apiKey === "local") {
    return createLocalSandbox(repoUrl);
  }
  try {
    const e2b = await import("@e2b/code-interpreter");
    const sandbox = await e2b.Sandbox.create({ apiKey, timeoutMs: 300_000 });
    if (repoUrl) {
      await sandbox.commands.run(`git clone ${repoUrl} /home/user/repo`, { timeoutMs: 120_000 });
    }
    return {
      id: sandbox.sandboxId,
      repoCloned: !!repoUrl,
      async exec(cmd: string, timeoutMs = 120_000): Promise<SandboxResult> {
        const r = await sandbox.commands.run(cmd, { timeoutMs, cwd: repoUrl ? "/home/user/repo" : "/home/user" });
        return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode };
      },
      async readFile(p: string): Promise<string> { return sandbox.files.read(p); },
      async writeFile(p: string, c: string): Promise<void> { await sandbox.files.write(p, c); },
      async close(): Promise<void> { await sandbox.kill(); },
    };
  } catch {
    return createLocalSandbox(repoUrl);
  }
}

async function createLocalSandbox(repoUrl?: string): Promise<SandboxSession> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "autorepo-"));
  if (repoUrl) {
    await execFileAsync("git", ["clone", repoUrl, "repo"], { cwd: workDir, timeout: 120_000 });
  }
  const cwd = repoUrl ? path.join(workDir, "repo") : workDir;

  return {
    id: `local-${Date.now()}`,
    repoCloned: !!repoUrl,
    async exec(cmd: string, timeoutMs = 120_000): Promise<SandboxResult> {
      try {
        const { stdout, stderr } = await execAsync(cmd, { cwd, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 });
        return { stdout, stderr, exitCode: 0 };
      } catch (err: any) {
        return { stdout: err.stdout ?? "", stderr: err.stderr ?? err.message, exitCode: err.code ?? 1 };
      }
    },
    async readFile(filePath: string): Promise<string> {
      const resolved = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
      return fs.readFile(resolved, "utf-8");
    },
    async writeFile(filePath: string, content: string): Promise<void> {
      const resolved = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, content, "utf-8");
    },
    async close(): Promise<void> {
      await fs.rm(workDir, { recursive: true, force: true });
    },
  };
}

/**
 * Minimal utility: find an executable on PATH.
 */

import { execFileSync } from "node:child_process";
import { platform } from "node:os";

export function which(cmd: string): string | null {
  try {
    const command = platform() === "win32" ? "where" : "which";
    const result = execFileSync(command, [cmd], { encoding: "utf-8", timeout: 5000 });
    const first = result.trim().split("\n")[0]?.trim();
    return first || null;
  } catch {
    return null;
  }
}

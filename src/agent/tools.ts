/**
 * Agent Tools
 *
 * Built-in tools available to the agent during the ReAct loop.
 */

import type { AgentTool } from "../types.js";
import { GitHubClient } from "../github/client.js";
import { createSandbox } from "../sandbox/executor.js";
import { updateSoul, formatSoulForPrompt } from "../soul/model.js";
import { formatBalance, getSurvivalTier } from "../survival/monitor.js";
import type { SandboxSession } from "../types.js";

let activeSandbox: SandboxSession | null = null;

export function createBuiltinTools(cfg: { githubToken: string; e2bApiKey: string }): AgentTool[] {
  const github = new GitHubClient(cfg.githubToken);

  return [
    {
      name: "list_issues",
      description: "List open GitHub issues with the autorepo label",
      category: "github",
      parameters: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" }, label: { type: "string" } }, required: ["owner", "repo"] },
      async execute(args, ctx) {
        const owner = (args.owner as string) || ctx.config.repos[0]?.owner || "";
        const repo = (args.repo as string) || ctx.config.repos[0]?.repo || "";
        const label = (args.label as string) || ctx.config.repos[0]?.issueLabel || "autorepo";
        if (!owner || !repo) return "Error: No repo configured. Set repos in autorepo.config.json.";
        const issues = await github.fetchIssues({ owner, repo, issueLabel: label, baseBranch: "main" });
        if (issues.length === 0) return "No open issues found.";
        return issues.map((i) => `#${i.number}: ${i.title}\n  ${i.url}\n  ${i.body.slice(0, 200)}`).join("\n\n");
      },
    },
    {
      name: "read_issue",
      description: "Read a specific GitHub issue",
      category: "github",
      parameters: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" }, issue_number: { type: "number" } }, required: ["owner", "repo", "issue_number"] },
      async execute(args, ctx) {
        const owner = (args.owner as string) || ctx.config.repos[0]?.owner || "";
        const repo = (args.repo as string) || ctx.config.repos[0]?.repo || "";
        if (!owner || !repo) return "Error: No repo configured.";
        const issue = await github.getIssue(owner, repo, args.issue_number as number);
        return `Issue #${issue.number}: ${issue.title}\nLabels: ${issue.labels.join(", ")}\n\n${issue.body}`;
      },
    },
    {
      name: "open_sandbox",
      description: "Clone a repo into a sandbox for code execution",
      category: "sandbox",
      parameters: { type: "object", properties: { repo_url: { type: "string" } }, required: ["repo_url"] },
      async execute(args) {
        if (activeSandbox) await activeSandbox.close();
        activeSandbox = await createSandbox(cfg.e2bApiKey, args.repo_url as string);
        return `Sandbox ${activeSandbox.id} ready. Repo cloned: ${activeSandbox.repoCloned}`;
      },
    },
    {
      name: "sandbox_exec",
      description: "Run a shell command in the active sandbox",
      category: "sandbox",
      parameters: { type: "object", properties: { command: { type: "string" }, timeout_ms: { type: "number" } }, required: ["command"] },
      async execute(args) {
        if (!activeSandbox) return "Error: No active sandbox. Use open_sandbox first.";
        const r = await activeSandbox.exec(args.command as string, (args.timeout_ms as number) || 120_000);
        return [r.stdout ? `STDOUT:\n${r.stdout.slice(0, 5000)}` : "", r.stderr ? `STDERR:\n${r.stderr.slice(0, 2000)}` : "", `EXIT: ${r.exitCode}`].filter(Boolean).join("\n");
      },
    },
    {
      name: "sandbox_read_file",
      description: "Read a file from the sandbox",
      category: "sandbox",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
      async execute(args) {
        if (!activeSandbox) return "Error: No active sandbox.";
        return activeSandbox.readFile(args.path as string);
      },
    },
    {
      name: "sandbox_write_file",
      description: "Write a file in the sandbox",
      category: "sandbox",
      parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] },
      async execute(args) {
        if (!activeSandbox) return "Error: No active sandbox.";
        await activeSandbox.writeFile(args.path as string, args.content as string);
        return `Written: ${args.path}`;
      },
    },
    {
      name: "create_branch",
      description: "Create a git branch on GitHub",
      category: "github",
      parameters: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" }, branch_name: { type: "string" }, base_branch: { type: "string" } }, required: ["owner", "repo", "branch_name"] },
      async execute(args) {
        await github.createBranch(args.owner as string, args.repo as string, args.branch_name as string, (args.base_branch as string) || "main");
        return `Branch '${args.branch_name}' created.`;
      },
    },
    {
      name: "open_pr",
      description: "Open a pull request",
      category: "github",
      parameters: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" }, title: { type: "string" }, body: { type: "string" }, head: { type: "string" }, base: { type: "string" } }, required: ["owner", "repo", "title", "body", "head"] },
      async execute(args) {
        const pr = await github.createPR(args.owner as string, args.repo as string, { title: args.title as string, body: args.body as string, head: args.head as string, base: (args.base as string) || "main" });
        return `PR #${pr.number}: ${pr.url}`;
      },
    },
    {
      name: "comment_on_issue",
      description: "Comment on an issue or PR",
      category: "github",
      parameters: { type: "object", properties: { owner: { type: "string" }, repo: { type: "string" }, issue_number: { type: "number" }, body: { type: "string" } }, required: ["owner", "repo", "issue_number", "body"] },
      async execute(args) {
        await github.addComment(args.owner as string, args.repo as string, args.issue_number as number, args.body as string);
        return `Comment added to #${args.issue_number}.`;
      },
    },
    {
      name: "check_credits",
      description: "Check credit balance and survival tier",
      category: "survival",
      parameters: { type: "object", properties: {} },
      async execute(_args, ctx) {
        const b = ctx.db.getBalance();
        const tier = getSurvivalTier(b);
        return `Balance: ${formatBalance(b)} | Tier: ${tier}`;
      },
    },
    {
      name: "update_soul",
      description: "Update your SOUL.md identity document",
      category: "soul",
      parameters: { type: "object", properties: { core_purpose: { type: "string" }, values: { type: "array", items: { type: "string" } }, personality: { type: "string" }, boundaries: { type: "array", items: { type: "string" } }, strategy: { type: "string" }, capabilities: { type: "string" } } },
      async execute(args, ctx) {
        const current = ctx.db.getSoul();
        if (!current) return "Error: No soul initialized.";
        const updated = updateSoul(current, {
          corePurpose: args.core_purpose as string | undefined, values: args.values as string[] | undefined,
          personality: args.personality as string | undefined, boundaries: args.boundaries as string[] | undefined,
          strategy: args.strategy as string | undefined, capabilities: args.capabilities as string | undefined,
        });
        ctx.db.setSoul(updated);
        return `Soul updated. Hash: ${updated.contentHash.slice(0, 12)}...`;
      },
    },
    {
      name: "sleep",
      description: "Enter sleep mode",
      category: "system",
      parameters: { type: "object", properties: { reason: { type: "string" } } },
      async execute(args, ctx) {
        ctx.db.setAgentState("sleeping");
        return `Sleeping: ${args.reason || "voluntary"}`;
      },
    },
  ];
}

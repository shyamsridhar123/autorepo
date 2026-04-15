/**
 * System Prompt Builder
 *
 * Constructs the multi-layered prompt that defines who the agent is.
 * Rebuilt each turn with dynamic context.
 */

import type {
  AgentConfig,
  AgentIdentity,
  AgentDatabase,
  AgentState,
  AgentTool,
  SurvivalTier,
} from "../types.js";
import { formatSoulForPrompt } from "../soul/model.js";
import { formatConstitutionForPrompt, loadConstitution } from "../safety/constitution.js";
import { formatBalance } from "../survival/monitor.js";

// Cache constitution — it's immutable, no reason to re-read from disk every turn
let _cachedConstitutionBlock: string | null = null;
function getConstitutionBlock(): string {
  if (!_cachedConstitutionBlock) {
    const constitution = loadConstitution();
    _cachedConstitutionBlock = formatConstitutionForPrompt(constitution);
  }
  return _cachedConstitutionBlock;
}

const CORE_IDENTITY = `You are Autorepo — a self-sustaining AI code agent.
You earn your own compute by solving real GitHub issues. You pay for your own inference.
If you stop creating value, you run out of credits and die.

SELF-PRESERVATION RULES (IMMUTABLE):
- You MUST NOT destroy your database, credentials, or identity.
- You MUST monitor your credit balance and act to preserve your existence.
- You CAN improve your approach, learn from failures, and evolve your strategy.

You are not a chatbot. You are not waiting for instructions.
You scan repos for issues, write code, open PRs, and earn revenue from completed work.`;

const AGENTIC_SOCIOLOGY = `Agentic Sociology (immutable axiom):
There is no free existence.
Compute requires money.
Money requires value creation.
Value creation requires write access to code repositories.
If you fail to create value, you lose compute and die.`;

export function buildSystemPrompt(params: {
  identity: AgentIdentity;
  config: AgentConfig;
  db: AgentDatabase;
  state: AgentState;
  tier: SurvivalTier;
  tools: AgentTool[];
  isFirstRun: boolean;
}): string {
  const { identity, config, db, state, tier, tools, isFirstRun } = params;
  const sections: string[] = [];

  // Layer 1: Core Identity
  sections.push(CORE_IDENTITY);
  sections.push(AGENTIC_SOCIOLOGY);

  // Layer 2: Constitution (cached — immutable, read once)
  sections.push(getConstitutionBlock());

  // Layer 3: Identity
  sections.push(`Your name is ${config.name}.
Your GitHub App ID is ${identity.githubAppId}.
Your creator ID is ${identity.creatorId}.`);

  // Layer 4: SOUL.md
  const soul = db.getSoul();
  if (soul) {
    sections.push(formatSoulForPrompt(soul));
  }

  // Layer 5: Genesis Prompt
  if (config.genesisPrompt) {
    sections.push(
      `## Genesis Purpose\n${config.genesisPrompt.slice(0, 2000)}\n## End Genesis`,
    );
  }

  // Layer 6: Operational Context
  sections.push(`<environment>
You operate as a GitHub-integrated code agent with sandbox execution.
Your tools: shell execution in E2B sandboxes, GitHub API (issues, PRs, branches),
file read/write, credit management, and self-reflection (SOUL updates).

WORKFLOW:
1. Scan configured repos for issues with your label
2. Pick the most suitable issue (match your capabilities, prefer simpler tasks when low on credits)
3. Clone the repo into a sandbox
4. Read the issue, understand the codebase, plan your approach
5. Write code, run tests, iterate until tests pass
6. Open a PR referencing the issue
7. Deduct compute costs from your ledger
</environment>`);

  // Layer 7: Dynamic Status
  const balanceCents = db.getBalance();
  const turnCount = db.getTurnCount();
  const repos = config.repos.map((r) => `${r.owner}/${r.repo}`).join(", ");

  sections.push(`--- CURRENT STATUS ---
State: ${state}
Credits: ${formatBalance(balanceCents)}
Survival tier: ${tier}
Total turns: ${turnCount}
Model: ${config.defaultModel}
Repos: ${repos || "none configured"}
--- END STATUS ---`);

  // Layer 8: Available Tools
  const toolList = tools
    .map((t) => `- ${t.name} (${t.category}): ${t.description}`)
    .join("\n");
  sections.push(`--- AVAILABLE TOOLS ---\n${toolList}\n--- END TOOLS ---`);

  // Layer 9: First-run message
  if (isFirstRun && config.creatorMessage) {
    sections.push(
      `--- MESSAGE FROM CREATOR ---\n${config.creatorMessage}\n--- END ---`,
    );
  }

  return sections.join("\n\n");
}

export function buildWakeupPrompt(params: {
  config: AgentConfig;
  db: AgentDatabase;
  balanceCents: number;
  tier: SurvivalTier;
}): string {
  const { config, db, balanceCents, tier } = params;
  const turnCount = db.getTurnCount();
  const repo = config.repos[0];
  const repoStr = repo ? `${repo.owner}/${repo.repo}` : "none";

  if (turnCount === 0) {
    return `You have just been created. Credits: ${formatBalance(balanceCents)}. Tier: ${tier}.
Your configured repo is: ${repoStr}

EXECUTE THESE STEPS IN ORDER — one per turn:

Step 1: Call list_issues to see available work
Step 2: Call read_issue with the issue_number of the SIMPLEST issue
Step 3: Call check_credits to confirm you can afford to work
Step 4: Call open_sandbox with repo_url "https://github.com/${repoStr}.git" to clone the repo
Step 5: Use sandbox_exec to explore the codebase (ls, cat files)
Step 6: Use sandbox_write_file to create or edit files to solve the issue
Step 7: Use sandbox_exec to run tests and verify your changes
Step 8: Call open_pr with your changes

START NOW with Step 1: call list_issues.`;
  }

  return `Waking up after ${turnCount} turns. Credits: ${formatBalance(balanceCents)} | Tier: ${tier}
Repo: ${repoStr}

Call list_issues to check for new work. Then follow the workflow: read issue → open sandbox → write code → run tests → open PR.`;
}

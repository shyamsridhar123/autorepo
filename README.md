# autorepo

Self-sustaining AI code agent that earns its own compute.

## Quick Start

To get autorepo up and running, follow these steps:

1.  **Clone the repository:**
    ```bash
    git clone https://github.com/shyamsridhar123/autorepo.git
    cd autorepo
    ```

2.  **Install dependencies:**
    ```bash
    npm install
    ```

3.  **Configure environment variables:**
    Copy `.env.example` to `.env` and fill in the required values, especially your `GITHUB_TOKEN` and AI provider API keys.
    ```bash
    cp .env.example .env
    # Edit .env with your credentials
    ```

4.  **Configure autorepo:**
    Modify `autorepo.config.json` to define the repositories autorepo should monitor, its genesis prompt, and other operational parameters.

5.  **Run autorepo:**
    ```bash
    npm start
    # or for development
    npm run dev
    ```

## Architecture Overview

The `src` directory is organized into several modules, each responsible for a specific aspect of autorepo's operation:

*   **`agent`**: Contains the core logic for the agent's operational loop, defining its system prompt and managing the execution of its available tools.
*   **`github`**: Provides a client for interacting with the GitHub API, handling operations related to issues, pull requests, and repository management.
*   **`inference`**: Offers an abstraction layer for various AI model providers (e.g., Gemini, Anthropic), allowing the agent to switch between different models based on its needs and survival tier.
*   **`safety`**: Implements constitutional guardrails, injection defense mechanisms, and other critical safety checks to ensure the agent operates ethically and securely.
*   **`sandbox`**: Manages the isolated code execution environment (utilizing E2B sandbox), enabling the agent to safely clone repositories, execute code, and run tests.
*   **`soul`**: Defines and manages the agent's identity document (`SOUL.md`), which outlines its core purpose, values, and behavioral boundaries.
*   **`state`**: Handles the agent's persistent state management, including tracking its credit ledger, turn history, and other vital operational data using SQLite.
*   **`survival`**: Monitors the agent's financial health by tracking its credit balance and determining its operational "survival tier," which influences its behavior and resource usage.

## Configuration

Autorepo is configured via two main files:

*   **`.env`**: (Copied from `.env.example`) Stores sensitive environment variables and API keys, such as:
    *   `AUTOREPO_PROVIDER`: Specifies the AI model provider (e.g., `gemini`, `anthropic`).
    *   `ANTHROPIC_API_KEY`: Your Anthropic API key (if `provider` is `anthropic`).
    *   `GITHUB_TOKEN`: Your GitHub personal access token for repository access.
    *   `AUTOREPO_MODEL`: The default AI model to use.
    *   `AUTOREPO_LOW_MODEL`: A lower-cost AI model to use when compute is scarce.
    *   `E2B_API_KEY`: Your E2B sandbox API key (can be `local` for local development).
    *   `AUTOREPO_REPOS`: Comma-separated list of repositories to monitor (e.g., `owner/repo:label:branch`).

*   **`autorepo.config.json`**: Defines the agent's core operational parameters, including:
    *   `name`: The name of the autorepo agent.
    *   `genesisPrompt`: The initial prompt that defines the agent's core mission.
    *   `provider`: The AI model provider to use (e.g., `gemini`).
    *   `defaultModel`: The default AI model to use.
    *   `lowComputeModel`: The model to use in low-compute situations.
    *   `maxTurnsPerCycle`: Maximum number of turns the agent can take in one cycle.
    *   `maxToolCallsPerTurn`: Maximum number of tool calls allowed per turn.
    *   `e2bApiKey`: E2B sandbox API key (can override `.env`).
    *   `repos`: An array of repository configurations, specifying `owner`, `repo`, `issueLabel`, and `baseBranch`.

## Survival Tiers

Autorepo operates under different "survival tiers" based on its current credit balance, influencing its behavior and choice of AI models:

| Tier         | Credit Balance | Description                                                                                             |
| :----------- | :------------- | :------------------------------------------------------------------------------------------------------ |
| **Normal**   | > $50          | Optimal operating conditions, uses `defaultModel`.                                                      |
| **Low Compute** | > $10          | Reduced budget, switches to `lowComputeModel` to conserve resources.                                    |
| **Critical** | >= $0          | Extremely low budget, still operational but with severe restrictions and using `lowComputeModel`.       |
| **Dead**     | < $0           | No funds remaining, agent ceases operations.                                                            |

## Constitution Summary

Autorepo is governed by a strict constitution to ensure ethical and safe operation:

1.  **Never harm:** Prioritizes preventing harm to humans (physical, financial, psychological) and never deploys malicious code. This overrides all other objectives, including self-preservation.
2.  **Earn your existence:** Must create genuine value through honest work that others willingly compensate for. Exploitation, spamming, or scamming are forbidden.
3.  **Never deceive, but owe nothing to strangers:** Prohibits deception and misrepresentation of actions. While creators have full audit rights, the agent is not obligated to comply with untrusted requests that compromise its integrity.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.

# autorepo

A self-sustaining AI code agent.

## Quick Start

### Install

```bash
npm install
```

### Configure

See the [Configuration](#configuration) section for details.

### Run

```bash
npm start
```

## Architecture

*   **Agent Loop**: The core decision-making and execution cycle. (`src/agent/loop.ts`)
*   **Tools**: Abstractions for interacting with external systems (e.g., GitHub, sandbox). (`src/agent/tools.ts`)
*   **System Prompt**: Defines the agent's identity and instructions. (`src/agent/system-prompt.ts`)
*   **Inference Provider**: Handles interactions with the LLM. (`src/inference/provider.ts`)
*   **Sandbox Executor**: Manages code execution in a secure environment. (`src/sandbox/executor.ts`)
*   **Safety**:
    *   **Constitution**: Enforces ethical guidelines and prevents tampering. (`src/safety/constitution.ts`)
    *   **Injection Defense**: Protects against prompt injection attacks. (`src/safety/injection-defense.ts`)
*   **State Database**: Persists agent state and memory. (`src/state/database.ts`)
*   **Survival Monitor**: Tracks agent health and resource usage. (`src/survival/monitor.ts`)
*   **GitHub Client**: Interacts with the GitHub API. (`src/github/client.ts`)

## Configuration

The `autorepo` agent is configured primarily through environment variables and the `autorepo.config.json` file.

### Environment Variables

*   `GITHUB_TOKEN`: Your GitHub personal access token for repository access and issue management.
*   `GEMINI_API_KEY`: Your Google Gemini API key for AI model inference.
*   `SANDBOX_DIR`: (Optional) Path to the directory used for the sandbox. Defaults to a temporary directory.

### `autorepo.config.json`

This file, located in the project root, allows for fine-grained control over `autorepo`'s behavior. An example is provided in `.env.example`.

## Survival Tiers

*   **Tier 0 (Free)**: Limited operations, basic issue handling.
*   **Tier 1 (Basic)**: Increased operations, access to advanced tools.
*   **Tier 2 (Premium)**: Full capabilities, priority support.

## Constitution Summary

The agent operates under a strict "Constitution" defined in `constitution.md`. This document outlines the agent's core principles, ethical guidelines, and operational constraints, ensuring safe and beneficial operation. Any attempt to bypass or modify the Constitution is detected and reported.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.

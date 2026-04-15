/**
 * GitHub Client
 *
 * Wraps Octokit for issue reading, branch creation, and PR management.
 */

import { Octokit } from "octokit";
import type { GitHubIssue, GitHubPR, RepoConfig } from "../types.js";

export class GitHubClient {
  private octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async fetchIssues(repo: RepoConfig): Promise<GitHubIssue[]> {
    try {
      const { data } = await this.octokit.rest.issues.listForRepo({
        owner: repo.owner,
        repo: repo.repo,
        labels: repo.issueLabel,
        state: "open",
        per_page: 20,
        sort: "created",
        direction: "asc",
      });

      return data
        .filter((issue) => !issue.pull_request)
        .map((issue) => ({
          id: issue.id,
          number: issue.number,
          title: issue.title,
          body: issue.body ?? "",
          labels: issue.labels
            .map((l) => (typeof l === "string" ? l : l.name ?? ""))
            .filter(Boolean),
          repo: { owner: repo.owner, repo: repo.repo },
          createdAt: issue.created_at,
          url: issue.html_url,
        }));
    } catch (err: any) {
      if (err.status === 403 && err.response?.headers?.["x-ratelimit-remaining"] === "0") {
        const resetAt = err.response?.headers?.["x-ratelimit-reset"];
        throw new Error(`GitHub rate limit exceeded. Resets at ${resetAt}`);
      }
      throw err;
    }
  }

  async getIssue(owner: string, repo: string, issueNumber: number): Promise<GitHubIssue> {
    const { data } = await this.octokit.rest.issues.get({
      owner,
      repo,
      issue_number: issueNumber,
    });

    return {
      id: data.id,
      number: data.number,
      title: data.title,
      body: data.body ?? "",
      labels: data.labels
        .map((l) => (typeof l === "string" ? l : l.name ?? ""))
        .filter(Boolean),
      repo: { owner, repo },
      createdAt: data.created_at,
      url: data.html_url,
    };
  }

  async createBranch(
    owner: string,
    repo: string,
    branchName: string,
    baseBranch: string,
  ): Promise<void> {
    const { data: ref } = await this.octokit.rest.git.getRef({
      owner,
      repo,
      ref: `heads/${baseBranch}`,
    });

    await this.octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: ref.object.sha,
    });
  }

  async createPR(
    owner: string,
    repo: string,
    pr: { title: string; body: string; head: string; base: string },
  ): Promise<GitHubPR> {
    const { data } = await this.octokit.rest.pulls.create({
      owner,
      repo,
      title: pr.title,
      body: pr.body,
      head: pr.head,
      base: pr.base,
    });

    return {
      number: data.number,
      title: data.title,
      body: data.body ?? "",
      headBranch: data.head.ref,
      baseBranch: data.base.ref,
      url: data.html_url,
    };
  }

  async addComment(
    owner: string,
    repo: string,
    issueNumber: number,
    body: string,
  ): Promise<void> {
    await this.octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });
  }

  async addLabel(
    owner: string,
    repo: string,
    issueNumber: number,
    label: string,
  ): Promise<void> {
    await this.octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: issueNumber,
      labels: [label],
    });
  }
}

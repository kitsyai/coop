import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PluginActionGitHubPr, PluginManifest, PluginTrigger, Task } from "@kitsy/coop-core";
import { writeTask } from "@kitsy/coop-core";

import {
  executeGitHubPluginAction,
  processGitHubWebhook,
  type GitHubClient,
  type GitHubRepoConfig,
} from "../github";

const tempRoots: string[] = [];

const githubConfig: GitHubRepoConfig = {
  owner: "kitsy",
  repo: "coop",
  baseBranch: "main",
  token: "test-token",
  tokenEnv: "GITHUB_TOKEN",
  mergeMethod: "squash",
};

const plugin: PluginManifest = {
  id: "github-pr",
  name: "GitHub PR Sync",
  version: "1.0.0",
  secrets: [],
  file_path: ".coop/plugins/github-pr.yml",
  triggers: [],
};

const createTrigger: PluginTrigger = {
  event: "task.transitioned",
  filter: { to: ["in_review"] },
  action: {
    type: "github_pr",
    operation: "create_or_update",
    branch: "feature/t-101",
    base_branch: "main",
  },
};

const mergeTrigger: PluginTrigger = {
  event: "task.transitioned",
  filter: { to: ["done"] },
  action: {
    type: "github_pr",
    operation: "merge",
  },
};

function makeRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-github-"));
  tempRoots.push(root);
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "plugins"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".coop", "config.yml"),
    [
      "version: 2",
      "project:",
      "  name: GitHub test",
      "github:",
      "  owner: kitsy",
      "  repo: coop",
      "  base_branch: main",
      "  token_env: GITHUB_TOKEN",
      "  merge_method: squash",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".coop", "plugins", "github-pr.yml"),
    [
      "id: github-pr",
      "name: GitHub PR Sync",
      "version: \"1.0.0\"",
      "triggers:",
      "  - event: task.transitioned",
      "    filter:",
      "      to: [done]",
      "    action:",
      "      type: github_pr",
      "      operation: merge",
      "",
    ].join("\n"),
    "utf8",
  );
  return root;
}

function writeSampleTask(
  root: string,
  overrides: Partial<Task> = {},
  rawEnterprise?: Record<string, unknown>,
): string {
  const filePath = path.join(root, ".coop", "tasks", "T-101.md");
  const task: Task = {
    id: "T-101",
    title: "GitHub sync task",
    type: "feature",
    status: "in_review",
    created: "2026-03-18",
    updated: "2026-03-18",
    track: "backend",
    depends_on: [],
    acceptance: ["Sync metadata", "Merge PR"],
    tests_required: ["Webhook integration test"],
    origin: {
      authority_refs: ["docs/webapp-mvp-plan.md#github"],
      derived_refs: ["docs/refinements/github-sync.md#task"],
    },
    ...(rawEnterprise ? { enterprise: rawEnterprise } : {}),
    ...overrides,
  };
  writeTask(task, {
    body: ["## Context", "Implement the sync.", "", "## Acceptance Criteria", "- Sync metadata", "- Merge PR"].join("\n"),
    filePath,
  });
  return filePath;
}

function readTaskFile(root: string): string {
  return fs.readFileSync(path.join(root, ".coop", "tasks", "T-101.md"), "utf8");
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("GitHub integration", () => {
  it("creates and records pull request metadata from task transitions", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = makeRepo();
    writeSampleTask(root);

    const client: GitHubClient = {
      createPullRequest: vi.fn(async () => ({
        number: 42,
        url: "https://github.com/kitsy/coop/pull/42",
        state: "open" as const,
        draft: false,
      })),
      updatePullRequest: vi.fn(),
      getPullRequest: vi.fn(async () => ({
        number: 42,
        url: "https://github.com/kitsy/coop/pull/42",
        state: "open" as const,
      })),
      mergePullRequest: vi.fn(async () => ({ merged: true, sha: "abc123" })),
    };

    const action = createTrigger.action as PluginActionGitHubPr;
    const result = await executeGitHubPluginAction(root, plugin, createTrigger, action, "T-101", {
      config: githubConfig,
      client,
    });

    expect(result.message).toContain("GitHub PR synced");
    expect(client.createPullRequest).toHaveBeenCalledTimes(1);
    expect(client.createPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("## Acceptance Criteria"),
      }),
    );
    expect(client.createPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("## Tests Required"),
      }),
    );
    expect(client.createPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("Authority: docs/webapp-mvp-plan.md#github"),
      }),
    );
    const taskFile = readTaskFile(root);
    expect(taskFile).toContain("pr_number: 42");
    expect(taskFile).toContain("pr_url: https://github.com/kitsy/coop/pull/42");
    expect(taskFile).toContain("branch: feature/t-101");
  });

  it("processes GitHub approval webhook and transitions the task to done", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = makeRepo();
    writeSampleTask(root, {}, {
      github: {
        owner: "kitsy",
        repo: "coop",
        pr_number: 42,
        pr_url: "https://github.com/kitsy/coop/pull/42",
        branch: "feature/t-101",
        base_branch: "main",
        state: "open",
      },
    });

    const client: GitHubClient = {
      createPullRequest: vi.fn(async () => ({
        number: 42,
        url: "https://github.com/kitsy/coop/pull/42",
        state: "open" as const,
      })),
      updatePullRequest: vi.fn(async () => ({
        number: 42,
        url: "https://github.com/kitsy/coop/pull/42",
        state: "open" as const,
      })),
      getPullRequest: vi.fn(async () => ({
        number: 42,
        url: "https://github.com/kitsy/coop/pull/42",
        state: "open" as const,
        merged: false,
      })),
      mergePullRequest: vi.fn(async () => ({ merged: true, sha: "def456" })),
    };

    const payload = JSON.stringify({
      action: "submitted",
      review: {
        state: "approved",
        user: {
          login: "reviewer-user",
        },
      },
      pull_request: {
        number: 42,
        html_url: "https://github.com/kitsy/coop/pull/42",
      },
    });

    const result = await processGitHubWebhook(
      root,
      {
        "x-github-event": "pull_request_review",
      },
      payload,
      {
        config: githubConfig,
        client,
      },
    );

    expect(result.statusCode).toBe(200);
    expect(result.body).toContain("transitioned to done");
    expect(client.mergePullRequest).toHaveBeenCalledTimes(1);
    const taskFile = readTaskFile(root);
    expect(taskFile).toContain("status: done");
    expect(taskFile).toContain("state: merged");
  });
});

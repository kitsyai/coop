import crypto from "node:crypto";
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { spawnSync } from "node:child_process";

import {
  load_graph,
  parseTaskFile,
  run_plugins_for_event,
  transition,
  validateStructural,
  writeTask,
  type PluginActionGitHubPr,
  type PluginManifest,
  type PluginTrigger,
  type Task,
} from "@kitsy/coop-core";
import { Octokit } from "octokit";

import { coopDir, findTaskFileById, listTaskFiles, readCoopConfig, resolveRepoRoot } from "../utils/repo";

type GitHubSyncState = "open" | "merged" | "closed";

export type GitHubTaskMetadata = {
  provider: "github";
  owner: string;
  repo: string;
  pr_number?: number;
  pr_url?: string;
  branch?: string;
  base_branch?: string;
  state?: GitHubSyncState;
  draft?: boolean;
  last_synced_at?: string;
};

export type GitHubRepoConfig = {
  owner: string;
  repo: string;
  baseBranch: string;
  token: string;
  tokenEnv: string;
  webhookSecret?: string;
  webhookSecretEnv?: string;
  mergeMethod: "merge" | "squash" | "rebase";
  apiBaseUrl?: string;
};

export type GitHubPullRequest = {
  number: number;
  url: string;
  state: GitHubSyncState;
  merged?: boolean;
  draft?: boolean;
};

export type GitHubClient = {
  createPullRequest(input: {
    owner: string;
    repo: string;
    title: string;
    body: string;
    head: string;
    base: string;
    draft?: boolean;
  }): Promise<GitHubPullRequest>;
  updatePullRequest(input: {
    owner: string;
    repo: string;
    pull_number: number;
    title: string;
    body: string;
    base?: string;
  }): Promise<GitHubPullRequest>;
  getPullRequest(input: { owner: string; repo: string; pull_number: number }): Promise<GitHubPullRequest>;
  mergePullRequest(input: {
    owner: string;
    repo: string;
    pull_number: number;
    merge_method: "merge" | "squash" | "rebase";
  }): Promise<{ merged: boolean; sha?: string }>;
};

export type GitHubWebhookProcessResult = {
  statusCode: number;
  body: string;
};

type ParsedTaskRecord = ReturnType<typeof parseTaskFile> & { filePath: string };

type OctokitOptions = {
  root?: string;
  config?: GitHubRepoConfig;
  client?: GitHubClient;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeBranchPart(input: string, fallback: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || fallback;
}

function readGitRemote(root: string): string | null {
  const result = spawnSync("git", ["remote", "get-url", "origin"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if ((result.status ?? 1) !== 0) {
    return null;
  }
  const value = result.stdout.trim();
  return value.length > 0 ? value : null;
}

function inferGitHubRepo(root: string): { owner: string; repo: string } | null {
  const remote = readGitRemote(root);
  if (!remote) return null;

  const sshMatch = /^git@github\.com:(.+?)\/(.+?)(?:\.git)?$/i.exec(remote);
  if (sshMatch?.[1] && sshMatch[2]) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  const httpsMatch = /^https?:\/\/github\.com\/(.+?)\/(.+?)(?:\.git)?$/i.exec(remote);
  if (httpsMatch?.[1] && httpsMatch[2]) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }

  return null;
}

function currentGitBranch(root: string): string | null {
  const result = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if ((result.status ?? 1) !== 0) {
    return null;
  }
  const branch = result.stdout.trim();
  if (!branch || branch === "HEAD") {
    return null;
  }
  return branch;
}

function getTaskEnterpriseGithub(task: Task): GitHubTaskMetadata | null {
  const enterprise = task.enterprise;
  if (!isObject(enterprise)) return null;
  const github = enterprise.github;
  if (!isObject(github)) return null;
  const owner = typeof github.owner === "string" ? github.owner : "";
  const repo = typeof github.repo === "string" ? github.repo : "";
  if (!owner || !repo) return null;
  return {
    provider: "github",
    owner,
    repo,
    pr_number: typeof github.pr_number === "number" ? github.pr_number : undefined,
    pr_url: typeof github.pr_url === "string" ? github.pr_url : undefined,
    branch: typeof github.branch === "string" ? github.branch : undefined,
    base_branch: typeof github.base_branch === "string" ? github.base_branch : undefined,
    state: typeof github.state === "string" ? (github.state as GitHubSyncState) : undefined,
    draft: typeof github.draft === "boolean" ? github.draft : undefined,
    last_synced_at: typeof github.last_synced_at === "string" ? github.last_synced_at : undefined,
  };
}

function withGitHubMetadata(task: Task, metadata: GitHubTaskMetadata): Task {
  const enterprise = isObject(task.enterprise) ? { ...task.enterprise } : {};
  enterprise.github = {
    owner: metadata.owner,
    repo: metadata.repo,
    pr_number: metadata.pr_number,
    pr_url: metadata.pr_url,
    branch: metadata.branch,
    base_branch: metadata.base_branch,
    state: metadata.state,
    draft: metadata.draft,
    last_synced_at: metadata.last_synced_at,
  };
  return {
    ...task,
    enterprise,
  };
}

function buildPrTitle(task: Task): string {
  return `[${task.id}] ${task.title}`;
}

function extractAcceptanceCriteria(body: string): string[] {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+acceptance/i.test(line.trim()));
  if (start < 0) {
    return [];
  }
  const items: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]?.trim() ?? "";
    if (line.startsWith("## ")) break;
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet?.[1]) {
      items.push(bullet[1]);
    }
  }
  return items;
}

function extractTaskAcceptance(task: Task, markdownBody: string): string[] {
  if (Array.isArray(task.acceptance) && task.acceptance.length > 0) {
    return task.acceptance.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
  }
  return extractAcceptanceCriteria(markdownBody);
}

function extractTaskTests(task: Task): string[] {
  if (!Array.isArray(task.tests_required)) {
    return [];
  }
  return task.tests_required.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

function buildPrBody(task: Task, markdownBody: string): string {
  const acceptance = extractTaskAcceptance(task, markdownBody);
  const testsRequired = extractTaskTests(task);
  const lines = [
    `## COOP Task`,
    `- ID: ${task.id}`,
    `- Title: ${task.title}`,
    `- Status: ${task.status}`,
    task.track ? `- Track: ${task.track}` : undefined,
    task.priority ? `- Priority: ${task.priority}` : undefined,
    "",
    "## Context",
    markdownBody.trim() || "No additional context.",
  ].filter((line): line is string => typeof line === "string");

  if (acceptance.length > 0) {
    lines.push("", "## Acceptance Criteria", ...acceptance.map((item) => `- ${item}`));
  }

  if (testsRequired.length > 0) {
    lines.push("", "## Tests Required", ...testsRequired.map((item) => `- ${item}`));
  }

  const authorityRefs = task.origin?.authority_refs ?? [];
  const derivedRefs = task.origin?.derived_refs ?? [];
  if (authorityRefs.length > 0 || derivedRefs.length > 0) {
    lines.push("", "## Planning Refs");
    if (authorityRefs.length > 0) {
      lines.push(...authorityRefs.map((item) => `- Authority: ${item}`));
    }
    if (derivedRefs.length > 0) {
      lines.push(...derivedRefs.map((item) => `- Derived: ${item}`));
    }
  }

  return lines.join("\n");
}

function parsePrNumber(prUrl: string): number {
  const match = /\/pull\/(\d+)(?:\/|$)/.exec(prUrl);
  if (!match?.[1]) {
    throw new Error(`Could not parse pull request number from '${prUrl}'.`);
  }
  return Number(match[1]);
}

function toGitHubClient(config: GitHubRepoConfig): GitHubClient {
  const octokit = new Octokit({
    auth: config.token,
    baseUrl: config.apiBaseUrl,
  });

  return {
    async createPullRequest(input) {
      const response = await octokit.rest.pulls.create({
        owner: input.owner,
        repo: input.repo,
        title: input.title,
        body: input.body,
        head: input.head,
        base: input.base,
        draft: input.draft,
      });
      return {
        number: response.data.number,
        url: response.data.html_url,
        state: response.data.merged_at ? "merged" : (response.data.state as GitHubSyncState),
        merged: Boolean(response.data.merged_at),
        draft: response.data.draft,
      };
    },
    async updatePullRequest(input) {
      const response = await octokit.rest.pulls.update({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.pull_number,
        title: input.title,
        body: input.body,
        base: input.base,
      });
      return {
        number: response.data.number,
        url: response.data.html_url,
        state: response.data.merged_at ? "merged" : (response.data.state as GitHubSyncState),
        merged: Boolean(response.data.merged_at),
        draft: response.data.draft,
      };
    },
    async getPullRequest(input) {
      const response = await octokit.rest.pulls.get({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.pull_number,
      });
      return {
        number: response.data.number,
        url: response.data.html_url,
        state: response.data.merged_at ? "merged" : (response.data.state as GitHubSyncState),
        merged: Boolean(response.data.merged_at),
        draft: response.data.draft,
      };
    },
    async mergePullRequest(input) {
      const response = await octokit.rest.pulls.merge({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.pull_number,
        merge_method: input.merge_method,
      });
      return {
        merged: response.data.merged,
        sha: response.data.sha,
      };
    },
  };
}

export function readGitHubConfig(root: string): GitHubRepoConfig {
  const configView = readCoopConfig(root);
  const githubRaw = isObject(configView.raw.github) ? configView.raw.github : {};
  const inferred = inferGitHubRepo(root);
  const owner = typeof githubRaw.owner === "string" && githubRaw.owner.trim() ? githubRaw.owner.trim() : inferred?.owner;
  const repo = typeof githubRaw.repo === "string" && githubRaw.repo.trim() ? githubRaw.repo.trim() : inferred?.repo;
  if (!owner || !repo) {
    throw new Error(
      "GitHub integration requires github.owner and github.repo in the active COOP project config or a GitHub origin remote.",
    );
  }

  const tokenEnv =
    typeof githubRaw.token_env === "string" && githubRaw.token_env.trim() ? githubRaw.token_env.trim() : "GITHUB_TOKEN";
  const token = process.env[tokenEnv];
  if (!token) {
    throw new Error(`GitHub integration requires environment variable '${tokenEnv}'.`);
  }

  const webhookSecretEnv =
    typeof githubRaw.webhook_secret_env === "string" && githubRaw.webhook_secret_env.trim()
      ? githubRaw.webhook_secret_env.trim()
      : "GITHUB_WEBHOOK_SECRET";

  const mergeMethodRaw =
    typeof githubRaw.merge_method === "string" && githubRaw.merge_method.trim()
      ? githubRaw.merge_method.trim().toLowerCase()
      : "squash";
  const mergeMethod =
    mergeMethodRaw === "merge" || mergeMethodRaw === "rebase" || mergeMethodRaw === "squash"
      ? mergeMethodRaw
      : "squash";

  return {
    owner,
    repo,
    baseBranch:
      typeof githubRaw.base_branch === "string" && githubRaw.base_branch.trim() ? githubRaw.base_branch.trim() : "main",
    token,
    tokenEnv,
    webhookSecret: process.env[webhookSecretEnv],
    webhookSecretEnv,
    mergeMethod,
    apiBaseUrl:
      typeof githubRaw.api_base_url === "string" && githubRaw.api_base_url.trim()
        ? githubRaw.api_base_url.trim()
        : undefined,
  };
}

function resolveOptions(root: string, options: OctokitOptions = {}): { config: GitHubRepoConfig; client: GitHubClient } {
  const config = options.config ?? readGitHubConfig(root);
  const client = options.client ?? toGitHubClient(config);
  return { config, client };
}

function resolveHeadBranch(root: string, task: Task, explicit?: string): string {
  if (explicit?.trim()) {
    return explicit.trim();
  }
  const fromMetadata = getTaskEnterpriseGithub(task)?.branch;
  if (fromMetadata?.trim()) {
    return fromMetadata.trim();
  }
  const current = currentGitBranch(root);
  if (current && current !== "main" && current !== "master") {
    return current;
  }
  return `coop/${sanitizeBranchPart(task.id, "task")}`;
}

function findTaskByPullRequest(root: string, prNumber: number, prUrl: string): ParsedTaskRecord | null {
  for (const filePath of listTaskFiles(root)) {
    const parsed = parseTaskFile(filePath);
    const github = getTaskEnterpriseGithub(parsed.task);
    if (!github) continue;
    if (github.pr_number === prNumber || github.pr_url === prUrl) {
      return { ...parsed, filePath };
    }
  }
  return null;
}

function dependencyStatuses(root: string, taskId: string): Map<string, Task["status"]> {
  const graph = load_graph(coopDir(root));
  const task = graph.nodes.get(taskId);
  const statuses = new Map<string, Task["status"]>();
  for (const depId of task?.depends_on ?? []) {
    const dep = graph.nodes.get(depId);
    if (dep) {
      statuses.set(depId, dep.status);
    }
  }
  return statuses;
}

export async function create_pr(
  task: Task,
  branch: string,
  baseBranch: string,
  options: OctokitOptions & { markdownBody?: string } = {},
): Promise<GitHubPullRequest> {
  const root = options.root ?? resolveRepoRoot();
  const { config, client } = resolveOptions(root, options);
  return client.createPullRequest({
    owner: config.owner,
    repo: config.repo,
    title: buildPrTitle(task),
    body: buildPrBody(task, options.markdownBody ?? ""),
    head: branch,
    base: baseBranch,
    draft: getTaskEnterpriseGithub(task)?.draft,
  });
}

export async function update_pr(
  task: Task,
  prUrl: string,
  options: OctokitOptions & { markdownBody?: string; baseBranch?: string } = {},
): Promise<GitHubPullRequest> {
  const root = options.root ?? resolveRepoRoot();
  const { config, client } = resolveOptions(root, options);
  return client.updatePullRequest({
    owner: config.owner,
    repo: config.repo,
    pull_number: parsePrNumber(prUrl),
    title: buildPrTitle(task),
    body: buildPrBody(task, options.markdownBody ?? ""),
    base: options.baseBranch ?? config.baseBranch,
  });
}

export async function merge_pr(task: Task, prUrl: string, options: OctokitOptions = {}): Promise<{ merged: boolean; sha?: string }> {
  const root = options.root ?? resolveRepoRoot();
  const { config, client } = resolveOptions(root, options);
  const current = await client.getPullRequest({
    owner: config.owner,
    repo: config.repo,
    pull_number: parsePrNumber(prUrl),
  });
  if (current.merged || current.state === "merged") {
    return { merged: true };
  }
  return client.mergePullRequest({
    owner: config.owner,
    repo: config.repo,
    pull_number: current.number,
    merge_method: config.mergeMethod,
  });
}

export async function executeGitHubPluginAction(
  root: string,
  plugin: PluginManifest,
  _trigger: PluginTrigger,
  action: PluginActionGitHubPr,
  taskId: string,
  options: OctokitOptions = {},
): Promise<{ message: string }> {
  const filePath = findTaskFileById(root, taskId);
  const parsed = parseTaskFile(filePath);
  const { config, client } = resolveOptions(root, options);

  if (action.operation === "create_or_update") {
    const branch = resolveHeadBranch(root, parsed.task, action.branch);
    const baseBranch = action.base_branch ?? config.baseBranch;
    const existing = getTaskEnterpriseGithub(parsed.task);
    const pr = existing?.pr_url
      ? await update_pr(parsed.task, existing.pr_url, {
          ...options,
          root,
          config,
          client,
          markdownBody: parsed.body,
          baseBranch,
        })
      : await create_pr(parsed.task, branch, baseBranch, {
          ...options,
          root,
          config,
          client,
          markdownBody: parsed.body,
        });

    const nextTask = withGitHubMetadata(parsed.task, {
      provider: "github",
      owner: config.owner,
      repo: config.repo,
      pr_number: pr.number,
      pr_url: pr.url,
      branch,
      base_branch: baseBranch,
      state: pr.state,
      draft: action.draft ?? pr.draft,
      last_synced_at: new Date().toISOString(),
    });

    writeTask(nextTask, {
      body: parsed.body,
      raw: parsed.raw,
      filePath,
    });
    console.log(`[COOP][plugin:${plugin.id}] synced PR for ${taskId}: ${pr.url}`);
    return {
      message: `GitHub PR synced: ${pr.url}`,
    };
  }

  const existing = getTaskEnterpriseGithub(parsed.task);
  if (!existing?.pr_url) {
    console.log(`[COOP][plugin:${plugin.id}] no linked PR for ${taskId}; merge skipped`);
    return {
      message: `No linked GitHub PR for ${taskId}; merge skipped.`,
    };
  }

  const merge = await merge_pr(parsed.task, existing.pr_url, {
    ...options,
    root,
    config,
    client,
  });

  const nextTask = withGitHubMetadata(parsed.task, {
    ...existing,
    provider: "github",
    owner: existing.owner,
    repo: existing.repo,
    state: merge.merged ? "merged" : existing.state ?? "open",
    last_synced_at: new Date().toISOString(),
  });
  writeTask(nextTask, {
    body: parsed.body,
    raw: parsed.raw,
    filePath,
  });
  console.log(`[COOP][plugin:${plugin.id}] merged PR for ${taskId}: ${existing.pr_url}`);
  return {
    message: merge.merged ? `GitHub PR merged: ${existing.pr_url}` : `GitHub PR merge pending: ${existing.pr_url}`,
  };
}

function verifyWebhookSignature(payload: string, headers: IncomingHttpHeaders, secret?: string): boolean {
  if (!secret) return true;
  const signatureHeader = headers["x-hub-signature-256"];
  if (typeof signatureHeader !== "string" || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(payload).digest("hex")}`;
  return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected));
}

async function transitionTaskFromGithub(
  root: string,
  parsed: ParsedTaskRecord,
  actor: string,
  options: OctokitOptions = {},
): Promise<{ changed: boolean; message: string }> {
  if (parsed.task.status === "done") {
    return { changed: false, message: `Task ${parsed.task.id} already done.` };
  }
  if (parsed.task.status !== "in_review") {
    return { changed: false, message: `Task ${parsed.task.id} is ${parsed.task.status}; expected in_review for GitHub sync.` };
  }

  const result = transition(parsed.task, "done", {
    actor,
    dependencyStatuses: dependencyStatuses(root, parsed.task.id),
    config: readCoopConfig(root).raw,
  });
  if (!result.success) {
    throw new Error(result.error ?? `Failed to transition task '${parsed.task.id}' to done.`);
  }

  const structural = validateStructural(result.task, { filePath: parsed.filePath });
  if (structural.length > 0) {
    throw new Error(structural.map((issue) => issue.message).join(" | "));
  }
  writeTask(result.task, {
    body: parsed.body,
    raw: parsed.raw,
    filePath: parsed.filePath,
  });

  const event = {
    type: "task.transitioned" as const,
    timestamp: new Date().toISOString(),
    payload: {
      task_id: parsed.task.id,
      from: parsed.task.status,
      to: "done" as const,
      actor,
    },
  };
  await run_plugins_for_event(coopDir(root), event, {
    graph: load_graph(coopDir(root)),
    action_handlers: {
      github_pr: async (plugin, trigger, pluginAction) =>
        executeGitHubPluginAction(root, plugin, trigger, pluginAction as PluginActionGitHubPr, parsed.task.id, options),
    },
  });
  return { changed: true, message: `Task ${parsed.task.id} transitioned to done from GitHub event.` };
}

export async function processGitHubWebhook(
  root: string,
  headers: IncomingHttpHeaders,
  payloadRaw: string,
  options: OctokitOptions = {},
): Promise<GitHubWebhookProcessResult> {
  const config = options.config ?? readGitHubConfig(root);
  if (!verifyWebhookSignature(payloadRaw, headers, config.webhookSecret)) {
    return { statusCode: 401, body: "Invalid GitHub webhook signature." };
  }

  const eventName = typeof headers["x-github-event"] === "string" ? headers["x-github-event"] : "";
  if (!eventName) {
    return { statusCode: 400, body: "Missing x-github-event header." };
  }

  const payload = JSON.parse(payloadRaw) as Record<string, unknown>;
  if (!isObject(payload)) {
    return { statusCode: 400, body: "Invalid GitHub payload." };
  }

  if (eventName === "pull_request_review") {
    const action = typeof payload.action === "string" ? payload.action : "";
    const review = isObject(payload.review) ? payload.review : {};
    const state = typeof review.state === "string" ? review.state.toLowerCase() : "";
    const pullRequest = isObject(payload.pull_request) ? payload.pull_request : {};
    const prNumber = typeof pullRequest.number === "number" ? pullRequest.number : undefined;
    const prUrl = typeof pullRequest.html_url === "string" ? pullRequest.html_url : undefined;
    if (action !== "submitted" || state !== "approved" || !prNumber || !prUrl) {
      return { statusCode: 202, body: "GitHub review event ignored." };
    }
    const parsed = findTaskByPullRequest(root, prNumber, prUrl);
    if (!parsed) {
      return { statusCode: 202, body: `No COOP task linked to PR #${prNumber}.` };
    }
    const reviewUser = isObject(review.user) ? review.user : null;
    const actor =
      reviewUser && typeof reviewUser.login === "string"
        ? reviewUser.login
        : parsed.task.governance?.reviewer ?? "github-review";
    const result = await transitionTaskFromGithub(root, parsed, actor, options);
    return { statusCode: 200, body: result.message };
  }

  if (eventName === "pull_request") {
    const action = typeof payload.action === "string" ? payload.action : "";
    const pullRequest = isObject(payload.pull_request) ? payload.pull_request : {};
    const merged = Boolean(pullRequest.merged);
    const prNumber = typeof pullRequest.number === "number" ? pullRequest.number : undefined;
    const prUrl = typeof pullRequest.html_url === "string" ? pullRequest.html_url : undefined;
    if (action !== "closed" || !merged || !prNumber || !prUrl) {
      return { statusCode: 202, body: "GitHub pull request event ignored." };
    }
    const parsed = findTaskByPullRequest(root, prNumber, prUrl);
    if (!parsed) {
      return { statusCode: 202, body: `No COOP task linked to PR #${prNumber}.` };
    }
    const mergedBy = isObject(pullRequest.merged_by) ? pullRequest.merged_by : {};
    const actor =
      typeof mergedBy.login === "string" ? mergedBy.login : parsed.task.governance?.reviewer ?? "github-merge";
    const result = await transitionTaskFromGithub(root, parsed, actor, options);
    return { statusCode: 200, body: result.message };
  }

  return { statusCode: 202, body: `GitHub event '${eventName}' ignored.` };
}

export function createGitHubWebhookServer(
  root: string,
  options: OctokitOptions & { once?: boolean } = {},
): http.Server {
  const repoRoot = resolveRepoRoot(root);
  const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end("Method not allowed.");
      return;
    }
    if (req.url !== "/github") {
      res.statusCode = 404;
      res.end("Not found.");
      return;
    }

    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", async () => {
      try {
        const result = await processGitHubWebhook(repoRoot, req.headers, body, options);
        res.statusCode = result.statusCode;
        res.setHeader("content-type", "text/plain; charset=utf-8");
        res.end(result.body);
      } catch (error) {
        res.statusCode = 500;
        res.end(error instanceof Error ? error.message : String(error));
      } finally {
        if (options.once) {
          server.close();
        }
      }
    });
  });
  return server;
}

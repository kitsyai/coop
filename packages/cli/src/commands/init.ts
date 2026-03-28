import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { CURRENT_SCHEMA_VERSION, write_schema_version } from "@kitsy/coop-core";
import type { Command } from "commander";

import { installPreCommitHook } from "../hooks/pre-commit";
import { installPostMergeHook } from "../hooks/post-merge-validate";
import {
  DEFAULT_ID_NAMING_TEMPLATE,
  coopWorkspaceDir,
  repoDisplayName,
  repoIdentityId,
  resolveProject,
  resolveRepoRoot,
  writeWorkspaceConfig,
} from "../utils/repo";
import { ask, select } from "../utils/prompt";

type InitOptions = {
  name?: string;
  id?: string;
  aliases?: string;
  naming?: string;
  yes?: boolean;
  interactive?: boolean;
};

type InitProjectIdentity = {
  projectName: string;
  projectId: string;
  projectAliases: string[];
  namingTemplate: string;
};

const NAMING_TEMPLATE_PRESETS = [
  {
    label: "<TYPE>-<TITLE16>-<SEQ>",
    value: "<TYPE>-<TITLE16>-<SEQ>",
    hint: "Balanced semantic default",
  },
  {
    label: "<TYPE>-<TRACK>-<TITLE16>-<SEQ>",
    value: "<TYPE>-<TRACK>-<TITLE16>-<SEQ>",
    hint: "Include track in ids",
  },
  {
    label: "<TYPE>-<USER>-<YYMMDD>-<RAND>",
    value: "<TYPE>-<USER>-<YYMMDD>-<RAND>",
    hint: "Actor/date/random oriented",
  },
  {
    label: "Custom template",
    value: "__custom__",
    hint: "Enter a custom naming template manually",
  },
] as const;

function normalizeProjectId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function parseAliases(value: string | undefined): string[] {
  if (!value) return [];
  return Array.from(
    new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) =>
          entry
            .toLowerCase()
            .replace(/[^a-z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .replace(/-+/g, "-"),
        )
        .filter(Boolean),
    ),
  );
}

function aliasesYaml(aliases: string[]): string {
  if (aliases.length === 0) {
    return " []";
  }
  return `\n${aliases.map((alias) => `    - "${alias}"`).join("\n")}`;
}

function buildProjectConfig(
  projectId: string,
  projectName: string,
  projectAliases: string[],
  namingTemplate: string,
): string {
  return `version: 2
project:
  name: ${JSON.stringify(projectName)}
  id: "${projectId}"
  aliases:${aliasesYaml(projectAliases)}

id_prefixes:
  idea: "IDEA"
  task: "PM"
  delivery: "DEL"
  run: "RUN"

id:
  naming:
    task: ${JSON.stringify(namingTemplate)}
    idea: ${JSON.stringify(namingTemplate)}
    track: "<NAME_SLUG>"
    delivery: "<NAME_SLUG>"
    run: "<TYPE>-<YYMMDD>-<RAND>"
  tokens: {}
  seq_padding: 0

defaults:
  task:
    type: feature
    priority: p2
    complexity: medium
    determinism: medium
  track: unassigned

scheduling:
  algorithm: critical-path
  velocity_window_weeks: 4
  overhead_factor: 1.2

ai:
  provider: mock
  model: mock-local
  default_executor: claude-sonnet
  sandbox: true
  max_concurrent_agents: 4
  token_budget_per_task: 50000

plugins:
  enabled: []

github:
  owner: ""
  repo: ""
  base_branch: main
  token_env: GITHUB_TOKEN
  webhook_secret_env: GITHUB_WEBHOOK_SECRET
  merge_method: squash

api:
  host: 127.0.0.1
  port: 3847
  remotes: {}

hooks:
  on_task_transition: .coop/projects/${projectId}/hooks/on-task-transition.sh
  on_delivery_complete: .coop/projects/${projectId}/hooks/on-delivery-complete.sh

index:
  data: yaml
`;
}

const TASK_TEMPLATE = `---
id: TASK-001
title: "Implement feature"
type: feature
status: todo
created: 2026-03-06
updated: 2026-03-06
aliases: []
priority: p2
track: unassigned
depends_on: []
---

## Context
Why this task exists.

## Technical Notes
Implementation details.

## Open Questions
- Question here
`;

const IDEA_TEMPLATE = `---
id: IDEA-001
title: "New idea"
created: 2026-03-06
aliases: []
author: your-name
status: captured
tags: []
source: manual
linked_tasks: []
---

## Problem
What problem are you solving?

## Hypothesis
What do you believe will happen?
`;

const PLUGIN_CONSOLE_TEMPLATE = `id: console-log
name: "Console Logger"
version: "1.0.0"
triggers:
  - event: task.transitioned
    action:
      type: console
      template: "Task {{ task.id }} moved to {{ event.to }} by {{ event.actor }}"
`;

const PLUGIN_GITHUB_TEMPLATE = `id: github-pr
name: "GitHub PR Sync"
version: "1.0.0"
triggers:
  - event: task.transitioned
    filter:
      to: [in_review]
    action:
      type: github_pr
      operation: create_or_update
  - event: task.transitioned
    filter:
      to: [done]
    action:
      type: github_pr
      operation: merge
`;

const COOP_IGNORE_TEMPLATE = `.index/
logs/
tmp/
*.log
*.tmp
`;

function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeIfMissing(filePath: string, content: string): void {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, content, "utf8");
  }
}

function ensureGitignoreEntry(root: string, entry: string): void {
  const gitignorePath = path.join(root, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, `${entry}\n`, "utf8");
    return;
  }
  const content = fs.readFileSync(gitignorePath, "utf8");
  const lines = content.split(/\r?\n/).map((line) => line.trim());
  if (!lines.includes(entry)) {
    const suffix = content.endsWith("\n") ? "" : "\n";
    fs.writeFileSync(gitignorePath, `${content}${suffix}${entry}\n`, "utf8");
  }
}

function ensureGitattributesEntry(root: string, entry: string): void {
  const attrsPath = path.join(root, ".gitattributes");
  if (!fs.existsSync(attrsPath)) {
    fs.writeFileSync(attrsPath, `${entry}\n`, "utf8");
    return;
  }
  const content = fs.readFileSync(attrsPath, "utf8");
  const lines = content.split(/\r?\n/).map((line) => line.trim());
  if (!lines.includes(entry)) {
    const suffix = content.endsWith("\n") ? "" : "\n";
    fs.writeFileSync(attrsPath, `${content}${suffix}${entry}\n`, "utf8");
  }
}

function setGitConfig(root: string, key: string, value: string): boolean {
  const result = spawnSync("git", ["config", "--local", key, value], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return (result.status ?? 1) === 0;
}

function installMergeDrivers(root: string): string {
  const entries = [
    ".coop/projects/*/tasks/*.md merge=coop-task",
    ".coop/projects/*/deliveries/*.yml merge=coop-delivery",
  ];
  for (const entry of entries) {
    ensureGitattributesEntry(root, entry);
  }

  const configured = [
    setGitConfig(root, "merge.coop-task.name", "COOP task merge driver"),
    setGitConfig(root, "merge.coop-task.driver", "coop merge-driver task %O %A %B"),
    setGitConfig(root, "merge.coop-delivery.name", "COOP delivery merge driver"),
    setGitConfig(root, "merge.coop-delivery.driver", "coop merge-driver delivery %O %A %B"),
  ];

  if (configured.every(Boolean)) {
    return "Registered git merge drivers (coop-task, coop-delivery).";
  }
  return "Updated .gitattributes but could not register merge drivers in git config.";
}

async function promptInitIdentity(root: string, options: InitOptions): Promise<InitProjectIdentity> {
  const defaultName = repoDisplayName(root);
  const initialName = options.name?.trim() || defaultName;
  const projectName = options.name?.trim() || (await ask("Project name", initialName));
  const defaultId = options.id?.trim() || normalizeProjectId(projectName) || repoIdentityId(root);
  const projectIdRaw = options.id?.trim() || (await ask("Project id", defaultId));
  const projectId = normalizeProjectId(projectIdRaw);
  if (!projectId) {
    throw new Error("Invalid project id. Use letters, numbers, and hyphens.");
  }

  const aliasesInput = options.aliases !== undefined ? options.aliases : await ask("Aliases (csv, optional)", "");
  let namingTemplate = options.naming?.trim();
  if (!namingTemplate) {
    const selected = await select("ID naming template", [...NAMING_TEMPLATE_PRESETS], 0);
    namingTemplate =
      selected === "__custom__" ? await ask("Custom ID naming template", DEFAULT_ID_NAMING_TEMPLATE) : selected;
  }

  return {
    projectName,
    projectId,
    projectAliases: parseAliases(aliasesInput),
    namingTemplate,
  };
}

async function resolveInitIdentity(root: string, options: InitOptions): Promise<InitProjectIdentity> {
  const defaultName = repoDisplayName(root);
  const fallbackName = options.name?.trim() || defaultName;
  const fallbackId = normalizeProjectId(options.id?.trim() || fallbackName) || repoIdentityId(root);
  const fallbackAliases = parseAliases(options.aliases);
  const fallbackNaming = options.naming?.trim() || DEFAULT_ID_NAMING_TEMPLATE;
  const interactive = Boolean(options.interactive || (!options.yes && process.stdin.isTTY && process.stdout.isTTY));

  if (interactive) {
    return promptInitIdentity(root, options);
  }

  return {
    projectName: fallbackName,
    projectId: fallbackId,
    projectAliases: fallbackAliases,
    namingTemplate: fallbackNaming,
  };
}

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .description("Initialize .coop/ structure in the current repository")
    .option("--name <name>", "Project display name")
    .option("--id <id>", "Project id")
    .option("--aliases <csv>", "Comma-separated project aliases")
    .option("--naming <template>", "ID naming template (default: <TYPE>-<TITLE16>-<SEQ>)")
    .option("-y, --yes", "Use defaults without prompting")
    .option("--interactive", "Prompt for missing project identity values")
    .action(async (options: InitOptions) => {
      const root = resolveRepoRoot();
      const workspaceDir = coopWorkspaceDir(root);
      const identity = await resolveInitIdentity(root, options);
      const projectId = identity.projectId;
      const projectRoot = path.join(workspaceDir, "projects", projectId);

      const dirs = [
        "ideas",
        "tasks",
        "tracks",
        "deliveries",
        "resources",
        "templates",
        "plugins",
        "hooks",
        "runs",
        "decisions",
        "history/tasks",
        "history/deliveries",
        ".index",
      ];

      ensureDir(path.join(workspaceDir, "projects"));
      for (const dir of dirs) {
        ensureDir(path.join(projectRoot, dir));
      }

      writeIfMissing(
        path.join(projectRoot, "config.yml"),
        buildProjectConfig(projectId, identity.projectName, identity.projectAliases, identity.namingTemplate),
      );
      if (!fs.existsSync(path.join(projectRoot, "schema-version"))) {
        write_schema_version(projectRoot, CURRENT_SCHEMA_VERSION);
      }
      writeIfMissing(path.join(projectRoot, "templates/task.md"), TASK_TEMPLATE);
      writeIfMissing(path.join(projectRoot, "templates/idea.md"), IDEA_TEMPLATE);
      writeIfMissing(path.join(projectRoot, "plugins/console-log.yml"), PLUGIN_CONSOLE_TEMPLATE);
      writeIfMissing(path.join(projectRoot, "plugins/github-pr.yml"), PLUGIN_GITHUB_TEMPLATE);
      writeIfMissing(path.join(workspaceDir, ".ignore"), COOP_IGNORE_TEMPLATE);
      writeIfMissing(path.join(workspaceDir, ".gitignore"), COOP_IGNORE_TEMPLATE);
      writeWorkspaceConfig(root, { version: 2, current_project: projectId });
      ensureGitignoreEntry(root, ".coop/logs/");
      ensureGitignoreEntry(root, ".coop/tmp/");
      const preCommitHook = installPreCommitHook(root);
      const postMergeHook = installPostMergeHook(root);
      const mergeDrivers = installMergeDrivers(root);
      const project = resolveProject(root, projectId);

      console.log("Initialized COOP workspace.");
      console.log(`- Root: ${root}`);
      console.log(`- Workspace: ${path.relative(root, workspaceDir)}`);
      console.log(`- Project: ${project.id} (${path.relative(root, project.root)})`);
      console.log(`- Name: ${identity.projectName}`);
      console.log(`- Aliases: ${identity.projectAliases.length > 0 ? identity.projectAliases.join(", ") : "(none)"}`);
      console.log(`- ID naming: ${identity.namingTemplate}`);
      console.log(`- ${preCommitHook.message}`);
      if (preCommitHook.installed) {
        console.log(`- Hook: ${path.relative(root, preCommitHook.hookPath)}`);
      }
      console.log(`- ${postMergeHook.message}`);
      if (postMergeHook.installed) {
        console.log(`- Hook: ${path.relative(root, postMergeHook.hookPath)}`);
      }
      console.log(`- ${mergeDrivers}`);
      console.log("- Next steps:");
      console.log('  1. coop create idea "Describe the idea"');
      console.log('  2. coop create task "Describe the task"');
      console.log("  3. coop graph validate");
      console.log(`  4. coop help-ai --initial-prompt --strict --repo ${root.replace(/\\/g, "/")} --command coop.cmd`);
      console.log("  5. after you create a delivery, add --delivery <id> to that help-ai prompt for agent handoff");
    });
}

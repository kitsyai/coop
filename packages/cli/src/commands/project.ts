import fs from "node:fs";
import path from "node:path";

import { CURRENT_SCHEMA_VERSION, write_schema_version } from "@kitsy/coop-core";
import type { Command } from "commander";

import {
  DEFAULT_ID_NAMING_TEMPLATE,
  coopWorkspaceDir,
  listProjects,
  readWorkspaceConfig,
  repoDisplayName,
  resolveRepoRoot,
  writeWorkspaceConfig,
} from "../utils/repo";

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
`;

const PROJECT_CONFIG_TEMPLATE = (projectId: string, projectName: string, namingTemplate: string) => `version: 2
project:
  name: "${projectName}"
  id: "${projectId}"
  aliases: []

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

const PROJECT_DIRS = [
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
] as const;

function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeIfMissing(filePath: string, content: string): void {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, content, "utf8");
  }
}

function normalizeProjectId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function createProject(root: string, projectId: string, projectName: string, namingTemplate = DEFAULT_ID_NAMING_TEMPLATE): string {
  const workspaceDir = coopWorkspaceDir(root);
  const projectRoot = path.join(workspaceDir, "projects", projectId);
  ensureDir(path.join(workspaceDir, "projects"));
  for (const dir of PROJECT_DIRS) {
    ensureDir(path.join(projectRoot, dir));
  }
  writeIfMissing(path.join(projectRoot, "config.yml"), PROJECT_CONFIG_TEMPLATE(projectId, projectName, namingTemplate));
  if (!fs.existsSync(path.join(projectRoot, "schema-version"))) {
    write_schema_version(projectRoot, CURRENT_SCHEMA_VERSION);
  }
  writeIfMissing(path.join(projectRoot, "templates/task.md"), TASK_TEMPLATE);
  writeIfMissing(path.join(projectRoot, "templates/idea.md"), IDEA_TEMPLATE);
  return projectRoot;
}

export function registerProjectCommand(program: Command): void {
  const project = program.command("project").description("Manage COOP projects");

  project
    .command("list")
    .description("List COOP projects in the current workspace")
    .action(() => {
      const root = resolveRepoRoot();
      const projects = listProjects(root);
      const workspace = readWorkspaceConfig(root);
      if (projects.length === 0) {
        console.log("No COOP projects found.");
        return;
      }
      for (const item of projects) {
        const current = workspace.current_project === item.id ? " *" : "";
        console.log(`${item.id}${current}  ${item.name}`);
      }
    });

  project
    .command("show")
    .description("Show the active or selected COOP project")
    .argument("[id]", "Optional project id")
    .action((id?: string) => {
      const root = resolveRepoRoot();
      const projects = listProjects(root);
      const workspace = readWorkspaceConfig(root);
      const active =
        (id ? projects.find((item) => item.id === id) : undefined) ??
        projects.find((item) => item.id === workspace.current_project) ??
        projects[0];
      if (!active) {
        throw new Error("No COOP projects found.");
      }
      console.log(`id=${active.id}`);
      console.log(`name=${active.name}`);
      console.log(`path=${path.relative(root, active.root)}`);
      console.log(`layout=${active.layout}`);
    });

  project
    .command("use")
    .description("Set the active COOP project")
    .argument("<id>", "Project id")
    .action((id: string) => {
      const root = resolveRepoRoot();
      const projects = listProjects(root);
      const match = projects.find((item) => item.id === id);
      if (!match) {
        throw new Error(`Project '${id}' not found.`);
      }
      const workspace = readWorkspaceConfig(root);
      writeWorkspaceConfig(root, { ...workspace, version: 2, current_project: match.id });
      console.log(`current_project=${match.id}`);
    });

  project
    .command("create")
    .description("Create a new COOP project in the current workspace")
    .argument("<id>", "Project id")
    .option("--name <name>", "Project display name")
    .option("--naming <template>", "ID naming template (default: <TYPE>-<TITLE16>-<SEQ>)")
    .action((id: string, options: { name?: string; naming?: string }) => {
      const root = resolveRepoRoot();
      const projectId = normalizeProjectId(id);
      if (!projectId) {
        throw new Error("Invalid project id. Use letters, numbers, and hyphens.");
      }
      const existing = listProjects(root).find((item) => item.id === projectId);
      if (existing) {
        throw new Error(`Project '${projectId}' already exists.`);
      }
      const projectName = options.name?.trim() || repoDisplayName(root);
      const projectRoot = createProject(root, projectId, projectName, options.naming?.trim() || DEFAULT_ID_NAMING_TEMPLATE);
      const workspace = readWorkspaceConfig(root);
      writeWorkspaceConfig(root, {
        ...workspace,
        version: 2,
        current_project: workspace.current_project || projectId,
      });
      console.log(`Created project '${projectId}' at ${path.relative(root, projectRoot)}`);
    });
}

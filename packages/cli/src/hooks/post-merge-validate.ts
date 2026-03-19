import fs from "node:fs";
import path from "node:path";

import { list_projects } from "@kitsy/coop-core";
import { load_graph, validate_graph } from "@kitsy/coop-core";

const HOOK_BLOCK_START = "# COOP_POST_MERGE_START";
const HOOK_BLOCK_END = "# COOP_POST_MERGE_END";

export type PostMergeValidateResult = {
  ok: boolean;
  warnings: string[];
};

export function runPostMergeValidate(repoRoot: string): PostMergeValidateResult {
  const workspaceDir = path.join(repoRoot, ".coop");
  if (!fs.existsSync(workspaceDir)) {
    return {
      ok: true,
      warnings: ["[COOP] Skipped post-merge validation (.coop not found)."],
    };
  }

  try {
    const projects = list_projects(repoRoot);
    if (projects.length === 0) {
      return {
        ok: true,
        warnings: ["[COOP] Skipped post-merge validation (no COOP projects found)."],
      };
    }

    const warnings: string[] = [];
    for (const project of projects) {
      const graph = load_graph(project.root);
      const issues = validate_graph(graph);
      for (const issue of issues) {
        warnings.push(`[COOP] post-merge warning [${project.id}] [${issue.invariant}] ${issue.message}`);
      }
    }

    return {
      ok: true,
      warnings,
    };
  } catch (error) {
    return {
      ok: true,
      warnings: [
        `[COOP] post-merge warning: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
}

function postMergeHookBlock(): string {
  return [
    HOOK_BLOCK_START,
    "if command -v coop >/dev/null 2>&1; then",
    '  coop hook post-merge --repo "$PWD" || true',
    "elif [ -x \"./node_modules/.bin/coop\" ]; then",
    '  ./node_modules/.bin/coop hook post-merge --repo "$PWD" || true',
    "elif command -v pnpm >/dev/null 2>&1; then",
    '  pnpm -s exec coop hook post-merge --repo "$PWD" || true',
    "else",
    "  echo \"[COOP] Unable to run post-merge validation: 'coop' command not found.\"",
    "fi",
    HOOK_BLOCK_END,
    "",
  ].join("\n");
}

export function installPostMergeHook(repoRoot: string): {
  installed: boolean;
  hookPath: string;
  message: string;
} {
  const hookPath = path.join(repoRoot, ".git", "hooks", "post-merge");
  const hookDir = path.dirname(hookPath);
  if (!fs.existsSync(hookDir)) {
    return {
      installed: false,
      hookPath,
      message: "Skipped post-merge hook installation (.git/hooks not found).",
    };
  }

  const block = postMergeHookBlock();
  if (!fs.existsSync(hookPath)) {
    fs.writeFileSync(hookPath, ["#!/bin/sh", "", block].join("\n"), "utf8");
  } else {
    const existing = fs.readFileSync(hookPath, "utf8");
    if (!existing.includes(HOOK_BLOCK_START)) {
      const suffix = existing.endsWith("\n") ? "" : "\n";
      fs.writeFileSync(hookPath, `${existing}${suffix}${block}`, "utf8");
    }
  }

  try {
    fs.chmodSync(hookPath, 0o755);
  } catch {
    // Best effort.
  }

  return {
    installed: true,
    hookPath,
    message: "Installed COOP post-merge validation hook.",
  };
}

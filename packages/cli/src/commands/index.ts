import path from "node:path";

import { IndexManager } from "@kitsy/coop-core";
import type { Command } from "commander";

import { coopDir, ensureCoopInitialized, resolveRepoRoot } from "../utils/repo";

type IndexStatusOptions = {
  verbose?: boolean;
};

function runStatus(options: IndexStatusOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);
  const manager = new IndexManager(coopDir(root));
  const status = manager.status();

  const freshness = status.stale ? "stale" : "fresh";
  const existsText = status.exists ? "present" : "missing";
  console.log(`[COOP] index ${existsText}, ${freshness}`);
  console.log(`[COOP] graph: ${path.relative(root, status.graph_path)}`);
  if (status.generated_at) {
    console.log(`[COOP] generated_at: ${status.generated_at}`);
  }
  console.log(`[COOP] source_max_mtime_ms: ${Math.round(status.source_max_mtime_ms)}`);
  if (status.reason) {
    console.log(`[COOP] reason: ${status.reason}`);
  }
  console.log(`[COOP] changed files: ${status.changed_files.length}`);

  if (options.verbose && status.changed_files.length > 0) {
    for (const file of status.changed_files) {
      console.log(`- ${file}`);
    }
  }
}

function runRebuild(): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);
  const manager = new IndexManager(coopDir(root));
  const start = Date.now();
  const graph = manager.build_full_index();
  const elapsed = Date.now() - start;
  console.log(`[COOP] index rebuilt: ${graph.nodes.size} tasks (${elapsed} ms)`);
  console.log(`[COOP] graph: ${path.relative(root, manager.graphPath)}`);
}

export function registerIndexCommand(program: Command): void {
  const index = program.command("index").description("Index management commands");

  index.action(() => {
    runStatus({ verbose: false });
  });

  index
    .command("rebuild")
    .description("Force full index rebuild")
    .action(() => {
      runRebuild();
    });

  index
    .command("status")
    .description("Show index freshness status")
    .option("--verbose", "Show changed files")
    .action((options: IndexStatusOptions) => {
      runStatus(options);
    });
}

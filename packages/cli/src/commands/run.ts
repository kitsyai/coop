import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import { load_graph, parseTaskFile } from "@kitsy/coop-core";
import {
  build_contract,
  create_provider_agent_client,
  execute_task,
  select_agent,
} from "@kitsy/coop-ai";

import { resolveReference } from "../utils/aliases";
import { coopDir, ensureCoopInitialized, readCoopConfig, resolveRepoRoot } from "../utils/repo";

type RunTaskOptions = {
  step?: string;
  dryRun?: boolean;
};

function loadTask(root: string, idOrAlias: string) {
  const target = resolveReference(root, idOrAlias, "task");
  const taskFile = path.join(root, ...target.file.split("/"));
  if (!fs.existsSync(taskFile)) {
    throw new Error(`Task file not found: ${target.file}`);
  }
  return parseTaskFile(taskFile).task;
}

function printContract(contract: unknown): void {
  console.log(JSON.stringify(contract, null, 2));
}

/**
 * Registers runbook execution commands.
 * [SPEC: Architecture v2.0 Â§23, Â§13]
 */
export function registerRunCommand(program: Command): void {
  const run = program.command("run").description("Run task execution workflows");
  run.action(() => {
    console.log("Usage: coop run task <id> [--step <step>] [--dry-run]");
  });

  run
    .command("task")
    .description("Execute a task runbook")
    .argument("<id>", "Task ID or alias")
    .option("--step <step>", "Run a single step by step id")
    .option("--dry-run", "Print contract without executing")
    .action(async (id: string, options: RunTaskOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const graph = load_graph(coopDir(root));
      const task = loadTask(root, id);
      const config = readCoopConfig(root).raw;
      const routedAgent = select_agent(task, config);
      const contract = {
        ...build_contract(task, graph, config),
        executor: routedAgent,
      };

      if (options.dryRun) {
        printContract(contract);
        return;
      }

      const stepLabel = options.step ? ` (step: ${options.step})` : "";
      console.log(`[COOP] running task ${task.id}${stepLabel} with ${contract.executor}`);
      const agentClient = create_provider_agent_client(config, { cwd: root });
      const result = await execute_task(task, contract, graph, {
        repo_root: root,
        coop_dir: coop,
        step: options.step,
        agent_client: agentClient,
        on_progress: (message) => console.log(`[COOP] ${message}`),
      });

      if (result.status === "failed") {
        throw new Error(`Run failed: ${result.run.id}. Log: ${path.relative(root, result.log_path)}`);
      }

      if (result.status === "paused") {
        console.log(`[COOP] run paused: ${result.run.id}`);
        console.log(`[COOP] log: ${path.relative(root, result.log_path)}`);
        return;
      }

      console.log(`[COOP] run completed: ${result.run.id}`);
      console.log(`[COOP] log: ${path.relative(root, result.log_path)}`);
    });
}

import { load_graph } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { coopDir, resolveRepoRoot } from "../utils/repo";

export function registerDepsCommand(program: Command): void {
  program
    .command("deps")
    .description("Show dependencies and reverse dependencies for a task")
    .argument("<id>", "Task id or alias")
    .action((id: string) => {
      const root = resolveRepoRoot();
      const graph = load_graph(coopDir(root));
      const reference = resolveReference(root, id, "task");
      const task = graph.nodes.get(reference.id);
      if (!task) {
        throw new Error(`Task '${reference.id}' not found.`);
      }
      const reverse = Array.from(graph.reverse.get(task.id) ?? []).sort((a, b) => a.localeCompare(b));
      console.log(`Task: ${task.id}`);
      console.log(`Depends On: ${task.depends_on && task.depends_on.length > 0 ? task.depends_on.join(", ") : "-"}`);
      console.log(`Required By: ${reverse.length > 0 ? reverse.join(", ") : "-"}`);
    });
}

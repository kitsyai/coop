import { load_graph } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { coopDir, resolveRepoRoot } from "../utils/repo";

export function registerDepsCommand(program: Command): void {
  program
    .command("deps")
    .description("Show dependencies and reverse dependencies for a task, including status and title")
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
      console.log(`Task: ${task.id} [${task.status}] ${task.title}`);
      console.log("Depends On:");
      if (!task.depends_on || task.depends_on.length === 0) {
        console.log("- none");
      } else {
        for (const depId of task.depends_on) {
          const dep = graph.nodes.get(depId);
          console.log(`- ${depId}${dep ? ` [${dep.status}] ${dep.title}` : " [missing]"}`);
        }
      }
      console.log("Required By:");
      if (reverse.length === 0) {
        console.log("- none");
      } else {
        for (const dependentId of reverse) {
          const dependent = graph.nodes.get(dependentId);
          console.log(`- ${dependentId}${dependent ? ` [${dependent.status}] ${dependent.title}` : " [missing]"}`);
        }
      }
    });
}

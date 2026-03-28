import type { Command } from "commander";

import { addAliases } from "../utils/aliases";
import { resolveOptionalEntityArg } from "../utils/command-args";
import { resolveRepoRoot } from "../utils/repo";

export function registerRenameCommand(program: Command): void {
  program
    .command("rename")
    .description("Add a stable alias without changing the canonical COOP id")
    .argument("<id-or-type>", "Task or idea id/alias, or an explicit entity type")
    .argument("<id-or-alias>", "Entity id when an explicit type is provided, else the new alias")
    .argument("[next-alias]", "New alias when an explicit type is provided")
    .action((first: string, second: string, third?: string) => {
      const resolved = resolveOptionalEntityArg(first, third ? second : undefined, ["task", "idea"], "task");
      const nextAlias = (third ?? second).trim();
      if (!nextAlias) {
        throw new Error("Provide the new alias. Example: coop rename TASK-123 APPS-TRUTH-TABLE");
      }
      const root = resolveRepoRoot();
      const result = addAliases(root, resolved.id, [nextAlias]);
      const alias = result.added[0] ?? nextAlias;
      console.log(`Added alias ${alias} to ${result.target.type} ${result.target.id}. Canonical id unchanged.`);
    });
}

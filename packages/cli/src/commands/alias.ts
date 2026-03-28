import type { Command } from "commander";

import { addAliases, listAliases, rebuildAliasIndex, removeAliases, resolveReference } from "../utils/aliases";
import { resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";

function printAliasRows(rows: ReturnType<typeof listAliases>): void {
  if (rows.length === 0) {
    console.log("No aliases found.");
    return;
  }
  console.log(
    formatTable(
      ["Alias", "ID", "Type", "File"],
      rows.map((row) => [row.alias, row.id, row.type, row.file]),
    ),
  );
  console.log(`\nTotal aliases: ${rows.length}`);
}

export function listAliasRows(pattern?: string): void {
  const root = resolveRepoRoot();
  const rows = listAliases(root, pattern);
  printAliasRows(rows);
}

export function registerAliasCommand(program: Command): void {
  const alias = program.command("alias").description("Manage task/idea aliases");

  alias
    .argument("[idOrAlias]", "Target item id or alias")
    .argument("[aliases...]", "Aliases to add")
    .description("Add aliases (shorthand for `coop alias add`)")
    .action((idOrAlias?: string, aliases?: string[]) => {
      if (!idOrAlias) {
        listAliasRows();
        return;
      }

      const values = aliases ?? [];
      if (values.length === 0) {
        throw new Error("Provide alias values. Example: coop alias PM-123 PAY_UPI");
      }

      const root = resolveRepoRoot();
      const result = addAliases(root, idOrAlias, values);
      const suffix = result.added.length > 0 ? result.added.join(", ") : "no new aliases";
      console.log(`Updated ${result.target.type} ${result.target.id}: ${suffix}`);
    });

  alias
    .command("add")
    .description("Add aliases to an item")
    .argument("<idOrAlias>", "Target item id or alias")
    .argument("<aliases...>", "Aliases to add")
    .action((idOrAlias: string, aliases: string[]) => {
      const root = resolveRepoRoot();
      const result = addAliases(root, idOrAlias, aliases);
      const suffix = result.added.length > 0 ? result.added.join(", ") : "no new aliases";
      console.log(`Updated ${result.target.type} ${result.target.id}: ${suffix}`);
    });

  alias
    .command("rm")
    .alias("remove")
    .description("Remove aliases from an item")
    .argument("<idOrAlias>", "Target item id or alias")
    .argument("<aliases...>", "Aliases to remove")
    .action((idOrAlias: string, aliases: string[]) => {
      const root = resolveRepoRoot();
      const result = removeAliases(root, idOrAlias, aliases);
      const suffix = result.removed.length > 0 ? result.removed.join(", ") : "no aliases removed";
      console.log(`Updated ${result.target.type} ${result.target.id}: ${suffix}`);
    });

  alias
    .command("list")
    .description("List aliases")
    .argument("[pattern]", "Wildcard pattern, e.g. PAY*")
    .action((pattern?: string) => {
      listAliasRows(pattern);
    });

  alias
    .command("show")
    .description("Show alias target")
    .argument("<alias>", "Alias")
    .action((value: string) => {
      const root = resolveRepoRoot();
      const target = resolveReference(root, value);
      console.log(`${value} -> ${target.id} (${target.type})`);
    });

  alias
    .command("rebuild")
    .description("Rebuild alias index")
    .action(() => {
      const root = resolveRepoRoot();
      rebuildAliasIndex(root);
      console.log("Rebuilt alias index.");
    });
}

import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { clearWorkingContext, readWorkingContext, updateWorkingContext } from "../utils/working-context";

function printContext(values: { track?: string; delivery?: string; version?: string }): void {
  console.log(`Track: ${values.track ?? "-"}`);
  console.log(`Delivery: ${values.delivery ?? "-"}`);
  console.log(`Version: ${values.version ?? "-"}`);
}

export function registerUseCommand(program: Command): void {
  const use = program.command("use").description("Manage user-local working defaults for the current COOP project");

  use
    .command("show")
    .description("Show the current working context")
    .action(() => {
      const root = resolveRepoRoot();
      printContext(readWorkingContext(root, resolveCoopHome()));
    });

  use
    .command("track")
    .description("Set the default working track")
    .argument("<id>", "Track id")
    .action((id: string) => {
      const root = resolveRepoRoot();
      printContext(updateWorkingContext(root, resolveCoopHome(), { track: id }));
    });

  use
    .command("delivery")
    .description("Set the default working delivery")
    .argument("<id>", "Delivery id")
    .action((id: string) => {
      const root = resolveRepoRoot();
      printContext(updateWorkingContext(root, resolveCoopHome(), { delivery: id }));
    });

  use
    .command("version")
    .description("Set the default working version")
    .argument("<id>", "Version label")
    .action((id: string) => {
      const root = resolveRepoRoot();
      printContext(updateWorkingContext(root, resolveCoopHome(), { version: id }));
    });

  use
    .command("clear")
    .description("Clear one working-context key or all of them")
    .argument("[scope]", "track|delivery|version|all", "all")
    .action((scope: string) => {
      if (scope !== "track" && scope !== "delivery" && scope !== "version" && scope !== "all") {
        throw new Error(`Invalid scope '${scope}'. Expected track|delivery|version|all.`);
      }
      const root = resolveRepoRoot();
      printContext(clearWorkingContext(root, resolveCoopHome(), scope));
    });
}

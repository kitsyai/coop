import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { resolveExistingDeliveryId, resolveExistingTrackId } from "../utils/work-items";
import { clearWorkingContext, readWorkingContext, updateWorkingContext } from "../utils/working-context";

function printContext(values: { track?: string; delivery?: string; version?: string }): void {
  const track = values.track?.trim() || "unset";
  const delivery = values.delivery?.trim() || "unset";
  const version = values.version?.trim() || "unset";
  console.log("Working Context:");
  console.log(`- Track: ${track}`);
  console.log(`- Delivery: ${delivery}`);
  console.log(`- Version: ${version}`);
  if (track === "unset" && delivery === "unset" && version === "unset") {
    console.log("");
    console.log("Hint: use `coop use track <id>`, `coop use delivery <id>`, or `coop use version <id>`.");
  }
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
      const trackId = resolveExistingTrackId(root, id);
      if (!trackId) {
        throw new Error(`Unknown track '${id}'. Create it first with \`coop create track --id ${id} --name \"${id}\"\` or use \`unassigned\`.`);
      }
      printContext(updateWorkingContext(root, resolveCoopHome(), { track: trackId }));
    });

  use
    .command("delivery")
    .description("Set the default working delivery")
    .argument("<id>", "Delivery id")
    .action((id: string) => {
      const root = resolveRepoRoot();
      const deliveryId = resolveExistingDeliveryId(root, id);
      if (!deliveryId) {
        throw new Error(`Unknown delivery '${id}'. Create it first with \`coop create delivery --id ${id} --name \"${id}\"\`.`);
      }
      printContext(updateWorkingContext(root, resolveCoopHome(), { delivery: deliveryId }));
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

  use
    .command("reset")
    .description("Clear all working-context values")
    .action(() => {
      const root = resolveRepoRoot();
      printContext(clearWorkingContext(root, resolveCoopHome(), "all"));
    });
}

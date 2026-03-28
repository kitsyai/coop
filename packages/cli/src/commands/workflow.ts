import type { Command } from "commander";

import { ensureCoopInitialized, resolveRepoRoot } from "../utils/repo";
import {
  addWorkflowTransitionTarget,
  formatWorkflowTransitions,
  readEffectiveWorkflowTransitions,
  removeWorkflowTransitionTarget,
  resetAllWorkflowTransitions,
  resetWorkflowTransitionStatus,
  setWorkflowTransitionTargets,
} from "../utils/workflow";

export function registerWorkflowCommand(program: Command): void {
  const workflow = program.command("workflow").description("Configure workflow rules and lifecycle behavior");
  const transitions = workflow.command("transitions").description("Inspect or customize task transition rules");

  transitions
    .command("show")
    .description("Show the effective task transition map")
    .argument("[from]", "Optional source status")
    .action((from?: string) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      console.log(formatWorkflowTransitions(readEffectiveWorkflowTransitions(root), from));
    });

  transitions
    .command("set")
    .description("Replace the allowed targets for one source status")
    .argument("<from>", "Source task status")
    .argument("<to_csv>", "Comma-separated target statuses")
    .action((from: string, toCsv: string) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      const targets = setWorkflowTransitionTargets(root, from, toCsv.split(","));
      console.log(`${from.trim().toLowerCase()}: ${targets.join(", ")}`);
    });

  transitions
    .command("add")
    .description("Add one allowed target status for a source status")
    .argument("<from>", "Source task status")
    .argument("<to>", "Target task status")
    .action((from: string, to: string) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      const targets = addWorkflowTransitionTarget(root, from, to);
      console.log(`${from.trim().toLowerCase()}: ${targets.join(", ")}`);
    });

  transitions
    .command("remove")
    .description("Remove one allowed target status for a source status")
    .argument("<from>", "Source task status")
    .argument("<to>", "Target task status")
    .action((from: string, to: string) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      const targets = removeWorkflowTransitionTarget(root, from, to);
      console.log(`${from.trim().toLowerCase()}: ${targets.join(", ") || "(none)"}`);
    });

  transitions
    .command("reset")
    .description("Reset transition overrides for one status or the whole workspace")
    .argument("[from]", "Optional source task status")
    .option("--all", "Reset all task transition overrides")
    .action((from: string | undefined, options: { all?: boolean }) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      if (options.all) {
        resetAllWorkflowTransitions(root);
        console.log("Reset all workflow transition overrides.");
        return;
      }
      if (!from?.trim()) {
        throw new Error("Provide <from> or pass --all.");
      }
      resetWorkflowTransitionStatus(root, from);
      console.log(`Reset workflow transition override for ${from.trim().toLowerCase()}.`);
    });
}

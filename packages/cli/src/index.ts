#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Command } from "commander";

import { registerAliasCommand } from "./commands/alias";
import { registerAssignCommand } from "./commands/assign";
import { registerCommentCommand } from "./commands/comment";
import { registerConfigCommand } from "./commands/config";
import { registerCreateCommand } from "./commands/create";
import { registerCurrentCommand } from "./commands/current";
import { registerDepsCommand } from "./commands/deps";
import { registerGraphCommand } from "./commands/graph";
import { registerHelpAiCommand } from "./commands/help-ai";
import { registerIndexCommand } from "./commands/index";
import { registerInitCommand } from "./commands/init";
import { registerLifecycleCommands } from "./commands/lifecycle";
import { registerListCommand } from "./commands/list";
import { registerLogCommand } from "./commands/log";
import { registerLogTimeCommand } from "./commands/log-time";
import { registerMigrateCommand } from "./commands/migrate";
import { registerNamingCommand } from "./commands/naming";
import { registerPlanCommand } from "./commands/plan";
import { registerPromoteCommand } from "./commands/promote";
import { registerProjectCommand } from "./commands/project";
import { registerPromptCommand } from "./commands/prompt";
import { registerRenameCommand } from "./commands/rename";
import { registerRefineCommand } from "./commands/refine";
import { registerRunCommand } from "./commands/run";
import { registerSearchCommand } from "./commands/search";
import { registerServeCommand } from "./commands/serve";
import { registerShowCommand } from "./commands/show";
import { registerStatusCommand } from "./commands/status";
import { registerTransitionCommand } from "./commands/transition";
import { registerTaskFlowCommands } from "./commands/taskflow";
import { registerUiCommand } from "./commands/ui";
import { registerUpdateCommand } from "./commands/update";
import { registerUseCommand } from "./commands/use";
import { registerViewCommand } from "./commands/view";
import { registerWebhookCommand } from "./commands/webhook";
import { registerWorkflowCommand } from "./commands/workflow";
import { runPostMergeValidate } from "./hooks/post-merge-validate";
import { runPreCommitChecks } from "./hooks/pre-commit";
import { runMergeDriver } from "./merge-driver";
import { renderBasicHelp } from "./utils/basic-help";
import { logCliError } from "./utils/logger";
import { printNotImplemented } from "./utils/not-implemented";

function readVersion(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const packageJsonPath = path.resolve(path.dirname(currentFile), "..", "package.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as { version?: string };
    return parsed.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function registerPhasePlaceholder(program: Command, name: string, phase: number, description: string): void {
  program
    .command(name)
    .description(description)
    .action(() => {
      printNotImplemented(`coop ${name}`, phase);
    });
}

/**
 * Builds the root Commander program and registers implemented command groups.
 * [SPEC: Architecture v2.0 §23]
 */
export function createProgram(): Command {
  const program = new Command();
  program.name("coop");
  program.version(readVersion());
  program.description("COOP CLI for Git-native planning, backlog management, task execution, and delivery workflows.");
  program.option("--verbose", "Print stack traces for command errors");
  program.option("-p, --project <id>", "Select the active COOP project");
  program.addHelpText("after", `\nCommon day-to-day commands:\n  coop basics\n  coop current\n  coop next\n  coop show <id>\n  coop rename <id> <alias>\n  coop naming\n  coop workflow transitions show\n`);

  registerInitCommand(program);
  registerCreateCommand(program);
  registerCurrentCommand(program);
  registerAssignCommand(program);
  registerCommentCommand(program);
  registerAliasCommand(program);
  registerConfigCommand(program);
  registerDepsCommand(program);
  registerListCommand(program);
  registerShowCommand(program);
  registerTransitionCommand(program);
  registerTaskFlowCommands(program);
  registerGraphCommand(program);
  registerHelpAiCommand(program);
  registerIndexCommand(program);
  registerLogCommand(program);
  registerLogTimeCommand(program);
  registerLifecycleCommands(program);
  registerMigrateCommand(program);
  registerNamingCommand(program);
  registerPlanCommand(program);
  registerPromoteCommand(program);
  registerProjectCommand(program);
  registerPromptCommand(program);
  registerRenameCommand(program);
  registerRefineCommand(program);
  registerRunCommand(program);
  registerSearchCommand(program);
  registerServeCommand(program);
  registerStatusCommand(program);
  registerUiCommand(program);
  registerUpdateCommand(program);
  registerUseCommand(program);
  registerViewCommand(program);
  registerWebhookCommand(program);
  registerWorkflowCommand(program);

  registerPhasePlaceholder(program, "ext", 3, "Plugin extension commands");

  program
    .command("basics")
    .alias("help-basic")
    .description("Show the small set of COOP commands that cover most day-to-day work")
    .action(() => {
      console.log(renderBasicHelp());
    });

  const hooks = program.command("hook");
  hooks
    .command("pre-commit")
    .option("--repo <path>", "Repository root", process.cwd())
    .action((options: { repo?: string }) => {
      const repoRoot = options.repo ?? process.cwd();
      const result = runPreCommitChecks(repoRoot);
      if (!result.ok) {
        for (const error of result.errors) {
          console.error(error);
        }
        process.exitCode = 1;
        return;
      }
      if (result.errors.length === 0) {
        console.log("[COOP] pre-commit checks passed.");
      }
    });

  hooks
    .command("post-merge")
    .option("--repo <path>", "Repository root", process.cwd())
    .action((options: { repo?: string }) => {
      const repoRoot = options.repo ?? process.cwd();
      const result = runPostMergeValidate(repoRoot);
      for (const warning of result.warnings) {
        console.warn(warning);
      }
      if (result.warnings.length === 0) {
        console.log("[COOP] post-merge validation passed.");
      }
    });

  program
    .command("merge-driver")
    .description("Internal merge driver command")
    .argument("<kind>", "Entity kind: task|delivery")
    .argument("<ancestor>", "Path to ancestor file")
    .argument("<ours>", "Path to our version")
    .argument("<theirs>", "Path to their version")
    .action((kind: string, ancestor: string, ours: string, theirs: string) => {
      if (kind !== "task" && kind !== "delivery") {
        throw new Error(`Unsupported merge kind '${kind}'. Expected task|delivery.`);
      }
      process.exitCode = runMergeDriver(kind, ancestor, ours, theirs);
    });

  return program;
}

function printErrorAndExit(program: Command, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const opts = program.opts<{ verbose?: boolean }>();
  const showVerbose = Boolean(opts.verbose);
  const logFile = logCliError(error);

  console.error(`[COOP] ${message}`);
  if (showVerbose && error instanceof Error && error.stack) {
    console.error(error.stack);
  } else {
    console.error(`[COOP] stack trace saved: ${logFile}`);
    console.error("[COOP] run `coop log --last --verbose` for full details.");
  }
  process.exitCode = 1;
}

/**
 * Executes CLI parsing and centralized error rendering/logging.
 * [SPEC: Architecture v2.0 §23]
 */
export async function runCli(argv: string[] = process.argv): Promise<void> {
  const program = createProgram();
  await program.parseAsync(argv).catch((error: unknown) => {
    printErrorAndExit(program, error);
  });
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isMainModule()) {
  await runCli(process.argv);
}

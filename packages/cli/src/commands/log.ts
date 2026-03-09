import type { Command } from "commander";

import { readLastCliLog, resolveCliLogFile } from "../utils/logger";

type LogOptions = {
  last?: boolean;
  verbose?: boolean;
};

function runLogCommand(options: LogOptions): void {
  const entry = readLastCliLog();
  const logFile = resolveCliLogFile();
  const showVerbose = Boolean(options.verbose || process.argv.includes("--verbose"));

  if (!entry) {
    console.log(`No CLI logs found at ${logFile}.`);
    return;
  }

  console.log(`[${entry.timestamp}] ${entry.level.toUpperCase()} ${entry.message}`);
  if (entry.command) {
    console.log(`Command: ${entry.command}`);
  }
  console.log(`Log file: ${logFile}`);
  if (showVerbose && entry.stack) {
    console.log("");
    console.log(entry.stack);
  }
}

export function registerLogCommand(program: Command): void {
  program
    .command("log")
    .description("Inspect COOP CLI logs")
    .option("--last", "Show the most recent log entry")
    .option("--verbose", "Include stack trace details")
    .action((options: LogOptions) => {
      runLogCommand(options);
    });
}

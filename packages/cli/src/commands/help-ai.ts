import type { Command } from "commander";

import { renderAiHelp } from "../utils/ai-help";

type HelpAiOptions = {
  format?: "text" | "json" | "markdown";
};

export function registerHelpAiCommand(program: Command): void {
  program
    .command("help-ai")
    .description("Print AI-oriented COOP capability and usage help")
    .option("--format <format>", "Output format: text | json | markdown", "text")
    .action((options: HelpAiOptions) => {
      const format = options.format ?? "text";
      if (format !== "text" && format !== "json" && format !== "markdown") {
        throw new Error(`Unsupported help-ai format '${format}'. Expected text|json|markdown.`);
      }
      console.log(renderAiHelp(format).trimEnd());
    });
}

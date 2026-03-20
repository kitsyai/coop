import type { Command } from "commander";

import { renderAiHelp, renderAiInitialPrompt } from "../utils/ai-help";
import { ensureCoopInitialized, readCoopConfig, resolveRepoRoot } from "../utils/repo";

type HelpAiOptions = {
  format?: "text" | "json" | "markdown";
  initialPrompt?: boolean;
  repo?: string;
  delivery?: string;
  track?: string;
  command?: string;
  rigour?: "strict" | "balanced" | "light";
  strict?: boolean;
  balanced?: boolean;
  light?: boolean;
};

export function registerHelpAiCommand(program: Command): void {
  program
    .command("help-ai")
    .description("Print AI-oriented COOP capability and usage help")
    .option("--format <format>", "Output format: text | json | markdown", "text")
    .option("--initial-prompt", "Print an agent bootstrap prompt instead of the capability catalog")
    .option("--repo <path>", "Repository path to embed in the initial prompt")
    .option("--delivery <delivery>", "Delivery to embed in the initial prompt")
    .option("--track <track>", "Track to embed in the initial prompt")
    .option("--command <name>", "Command name to embed, e.g. coop or coop.cmd", "coop")
    .option("--rigour <level>", "Prompt rigour: strict | balanced | light", "balanced")
    .option("--strict", "Shortcut for --rigour strict")
    .option("--balanced", "Shortcut for --rigour balanced")
    .option("--light", "Shortcut for --rigour light")
    .action((options: HelpAiOptions) => {
      const format = options.format ?? "text";
      if (format !== "text" && format !== "json" && format !== "markdown") {
        throw new Error(`Unsupported help-ai format '${format}'. Expected text|json|markdown.`);
      }
      const rigour =
        options.strict ? "strict" : options.light ? "light" : options.balanced ? "balanced" : (options.rigour ?? "balanced");
      if (rigour !== "strict" && rigour !== "balanced" && rigour !== "light") {
        throw new Error(`Unsupported help-ai rigour '${rigour}'. Expected strict|balanced|light.`);
      }
      let artifactsDir = "docs";
      const repoRoot = options.repo ? resolveRepoRoot(options.repo) : resolveRepoRoot();
      try {
        ensureCoopInitialized(repoRoot);
        artifactsDir = readCoopConfig(repoRoot).artifactsDir;
      } catch {
        artifactsDir = "docs";
      }
      const output = options.initialPrompt
        ? renderAiInitialPrompt({
            repoPath: options.repo,
            delivery: options.delivery,
            track: options.track,
            commandName: options.command,
            rigour,
            artifactsDir,
          })
        : renderAiHelp(format);
      console.log(output.trimEnd());
    });
}

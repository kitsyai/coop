import type { Command } from "commander";

import { renderAiHelp, renderAiHelpTopic, renderAiInitialPrompt } from "../utils/ai-help";
import { ensureCoopInitialized, readCoopConfig, resolveRepoRoot } from "../utils/repo";

type HelpTopic = "state-transitions" | "artifacts" | "post-execution" | "selection" | "naming";

type HelpAiOptions = {
  format?: "text" | "json" | "markdown";
  initialPrompt?: boolean;
  topic?: HelpTopic;
  stateTransitions?: boolean;
  artifacts?: boolean;
  postExecution?: boolean;
  selection?: boolean;
  naming?: boolean;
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
    .option("--topic <topic>", "Focused help topic: state-transitions | artifacts | post-execution | selection | naming")
    .option("--state-transitions", "Focused help for lifecycle and state transition usage")
    .option("--artifacts", "Focused help for artifact placement and policy")
    .option("--post-execution", "Focused help for what to do after finishing the selected task")
    .option("--selection", "Focused help for task selection and workspace resolution")
    .option("--naming", "Focused help for naming IDs and naming templates")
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
      const topic = resolveHelpTopic(options);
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
        : topic
          ? renderAiHelpTopic(format, topic)
          : renderAiHelp(format);
      console.log(output.trimEnd());
    });
}

function resolveHelpTopic(options: HelpAiOptions): HelpTopic | undefined {
  const requestedTopics: HelpTopic[] = [];
  if (options.topic) {
    requestedTopics.push(options.topic);
  }
  if (options.stateTransitions) {
    requestedTopics.push("state-transitions");
  }
  if (options.artifacts) {
    requestedTopics.push("artifacts");
  }
  if (options.postExecution) {
    requestedTopics.push("post-execution");
  }
  if (options.selection) {
    requestedTopics.push("selection");
  }
  if (options.naming) {
    requestedTopics.push("naming");
  }

  const unique = [...new Set(requestedTopics)];
  if (unique.length > 1) {
    throw new Error(`Specify only one focused help-ai topic at a time. Received: ${unique.join(", ")}.`);
  }
  const topic = unique[0];
  if (
    topic !== undefined &&
    topic !== "state-transitions" &&
    topic !== "artifacts" &&
    topic !== "post-execution" &&
    topic !== "selection" &&
    topic !== "naming"
  ) {
    throw new Error(`Unsupported help-ai topic '${topic}'. Expected state-transitions|artifacts|post-execution|selection|naming.`);
  }
  return topic;
}

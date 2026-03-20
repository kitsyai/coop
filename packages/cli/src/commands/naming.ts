import type { Command } from "commander";

import {
  DEFAULT_ID_NAMING_TEMPLATE,
  namingTokenExamples,
  previewNamingTemplate,
  readCoopConfig,
  resolveRepoRoot,
} from "../utils/repo";

function printNamingOverview(): void {
  const root = resolveRepoRoot();
  const config = readCoopConfig(root);
  const sampleTitle = "Natural-language COOP command recommender";
  const sampleTaskTitle = "Implement billing payment contract review";

  console.log("COOP Naming");
  console.log(`Current template: ${config.idNamingTemplate}`);
  console.log(`Default template: ${DEFAULT_ID_NAMING_TEMPLATE}`);
  console.log("Tokens:");
  console.log("  <TYPE>     entity type such as IDEA, TASK, DELIVERY");
  console.log("  <TITLE>    semantic title token (defaults to TITLE16)");
  console.log("  <TITLE16>  semantic title token capped to 16 chars");
  console.log("  <TITLE24>  semantic title token capped to 24 chars");
  console.log("  <TRACK>    task track");
  console.log("  <SEQ>      sequential number within the rendered pattern");
  console.log("  <USER>     actor/user namespace");
  console.log("  <YYMMDD>   short date token");
  console.log("  <RAND>     random uniqueness token");
  console.log("  <PREFIX>   entity prefix override");
  console.log("Examples:");
  const tokenExamples = namingTokenExamples(sampleTitle);
  for (const [token, value] of Object.entries(tokenExamples)) {
    console.log(`  ${token.padEnd(10)} ${value}`);
  }
  console.log(`Preview (${DEFAULT_ID_NAMING_TEMPLATE}): ${previewNamingTemplate(DEFAULT_ID_NAMING_TEMPLATE, {
    entityType: "idea",
    title: sampleTitle,
  }, root)}`);
  console.log(`Preview (${config.idNamingTemplate}): ${previewNamingTemplate(config.idNamingTemplate, {
    entityType: "task",
    title: sampleTaskTitle,
    track: "mvp",
    status: "todo",
    taskType: "spike",
  }, root)}`);
  console.log("Try:");
  console.log(`  coop naming preview "${sampleTitle}"`);
  console.log('  coop config id.naming "<TYPE>-<TITLE24>"');
  console.log('  coop config id.naming "<TRACK>-<SEQ>"');
}

export function registerNamingCommand(program: Command): void {
  const naming = program.command("naming").description("Explain COOP ID naming templates and preview examples");

  naming.action(() => {
    printNamingOverview();
  });

  naming
    .command("preview")
    .description("Preview the current or supplied naming template for a sample title")
    .argument("<title>", "Sample title to render")
    .option("--template <template>", "Override naming template")
    .option("--entity <entity>", "Entity type: idea|task|track|delivery|run", "task")
    .option("--track <track>", "Track token value")
    .option("--status <status>", "Status token value")
    .option("--task-type <taskType>", "Task type token value")
    .action(
      (
        title: string,
        options: { template?: string; entity?: string; track?: string; status?: string; taskType?: string },
      ) => {
        const root = resolveRepoRoot();
        const config = readCoopConfig(root);
        const entity = (options.entity?.trim().toLowerCase() || "task") as "idea" | "task" | "track" | "delivery" | "run";
        const template = options.template?.trim() || config.idNamingTemplate;
        console.log(
          previewNamingTemplate(
            template,
            {
              entityType: entity,
              title,
              track: options.track,
              status: options.status,
              taskType: options.taskType,
            },
            root,
          ),
        );
      },
    );
}

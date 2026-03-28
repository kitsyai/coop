import type { Command } from "commander";

import {
  DEFAULT_ID_NAMING_TEMPLATE,
  DEFAULT_NAMING_TEMPLATES,
  extractDynamicTokenFlags,
  namingTemplatesForRoot,
  namingTokenExamples,
  namingTokensForRoot,
  normalizeNamingTokenName,
  normalizeNamingTokenValue,
  previewNamingTemplate,
  readCoopConfig,
  resolveRepoRoot,
  writeCoopConfig,
  type NamingEntity,
} from "../utils/repo";

const ENTITY_NAMES: NamingEntity[] = ["task", "idea", "track", "delivery", "run"];

function assertNamingEntity(value: string | undefined): NamingEntity {
  const entity = (value?.trim().toLowerCase() || "task") as NamingEntity;
  if (!ENTITY_NAMES.includes(entity)) {
    throw new Error(`Invalid entity '${value}'. Expected ${ENTITY_NAMES.join("|")}.`);
  }
  return entity;
}

function readConfigRecord(root: string): Record<string, unknown> {
  return readCoopConfig(root).raw;
}

function writeNamingConfig(root: string, update: (config: Record<string, unknown>) => Record<string, unknown>): void {
  writeCoopConfig(root, update(readConfigRecord(root)));
}

function printNamingOverview(): void {
  const root = resolveRepoRoot();
  const config = readCoopConfig(root);
  const templates = namingTemplatesForRoot(root);
  const tokens = namingTokensForRoot(root);
  const sampleTitle = "Natural-language COOP command recommender";
  const sampleTaskTitle = "Implement billing payment contract review";

  console.log("COOP Naming");
  console.log(`Legacy task template: ${config.idNamingTemplate}`);
  console.log(`Default task template: ${DEFAULT_ID_NAMING_TEMPLATE}`);
  console.log("Per-entity templates:");
  for (const entity of ENTITY_NAMES) {
    console.log(`- ${entity}: ${templates[entity]}`);
  }
  console.log("Built-in tokens:");
  console.log("  <TYPE>     entity type such as IDEA, TASK, DELIVERY");
  console.log("  <TITLE>    semantic title token (defaults to TITLE16)");
  console.log("  <TITLE##>  semantic title token capped to the numeric suffix, e.g. TITLE18, TITLE8, or TITLE08");
  console.log("  <TRACK>    task track");
  console.log("  <NAME>     entity name/title");
  console.log("  <NAME_SLUG> lower-case slug of the entity name");
  console.log("  <SEQ>      sequential number within the rendered pattern");
  console.log("  <USER>     actor/user namespace");
  console.log("  <YYMMDD>   short date token");
  console.log("  <RAND>     random uniqueness token");
  console.log("  <PREFIX>   entity prefix override");
  console.log("Custom tokens:");
  if (Object.keys(tokens).length === 0) {
    console.log("- none");
  } else {
    for (const [token, definition] of Object.entries(tokens)) {
      console.log(`- <${token.toUpperCase()}>: ${definition.values.length > 0 ? definition.values.join(", ") : "(no values)"}${definition.default ? ` | default=${definition.default}` : ""}`);
    }
  }
  console.log("Examples:");
  const tokenExamples = namingTokenExamples(sampleTitle);
  for (const [token, value] of Object.entries(tokenExamples)) {
    console.log(`  ${token.padEnd(10)} ${value}`);
  }
  console.log(`Preview (${DEFAULT_ID_NAMING_TEMPLATE}): ${previewNamingTemplate(DEFAULT_ID_NAMING_TEMPLATE, {
    entityType: "idea",
    title: sampleTitle,
  }, root)}`);
  console.log(`Preview (${templates.task}): ${previewNamingTemplate(templates.task, {
    entityType: "task",
    title: sampleTaskTitle,
    track: "mvp",
    status: "todo",
    taskType: "spike",
  }, root)}`);
  console.log("Try:");
  console.log(`  coop naming preview "${sampleTitle}"`);
  console.log("  coop naming set task <TYPE>-<TITLE8>-<SEQ>");
  console.log("  coop naming token create proj");
  console.log("  coop naming token value add proj UX");
}

function setEntityNamingTemplate(root: string, entity: NamingEntity, template: string): void {
  const nextTemplate = template.trim();
  if (!nextTemplate) {
    throw new Error("Naming template must be non-empty.");
  }
  writeNamingConfig(root, (config) => {
    const next = { ...config };
    const idRaw =
      typeof next.id === "object" && next.id !== null ? ({ ...(next.id as Record<string, unknown>) } as Record<string, unknown>) : {};
    const namingRaw =
      typeof idRaw.naming === "object" && idRaw.naming !== null
        ? ({ ...(idRaw.naming as Record<string, unknown>) } as Record<string, unknown>)
        : typeof idRaw.naming === "string"
          ? { task: idRaw.naming, idea: idRaw.naming }
          : {};
    namingRaw[entity] = nextTemplate;
    idRaw.naming = namingRaw;
    next.id = idRaw;
    return next;
  });
}

function resetEntityNamingTemplate(root: string, entity: NamingEntity): void {
  writeNamingConfig(root, (config) => {
    const next = { ...config };
    const idRaw =
      typeof next.id === "object" && next.id !== null ? ({ ...(next.id as Record<string, unknown>) } as Record<string, unknown>) : {};
    const namingRaw =
      typeof idRaw.naming === "object" && idRaw.naming !== null
        ? ({ ...(idRaw.naming as Record<string, unknown>) } as Record<string, unknown>)
        : typeof idRaw.naming === "string"
          ? { task: idRaw.naming, idea: idRaw.naming }
          : {};
    namingRaw[entity] = DEFAULT_NAMING_TEMPLATES[entity];
    idRaw.naming = namingRaw;
    next.id = idRaw;
    return next;
  });
}

function ensureTokenRecord(config: Record<string, unknown>): { next: Record<string, unknown>; tokens: Record<string, unknown> } {
  const next = { ...config };
  const idRaw =
    typeof next.id === "object" && next.id !== null ? ({ ...(next.id as Record<string, unknown>) } as Record<string, unknown>) : {};
  const tokensRaw =
    typeof idRaw.tokens === "object" && idRaw.tokens !== null ? ({ ...(idRaw.tokens as Record<string, unknown>) } as Record<string, unknown>) : {};
  idRaw.tokens = tokensRaw;
  next.id = idRaw;
  return { next, tokens: tokensRaw };
}

function listTokens(): void {
  const root = resolveRepoRoot();
  const tokens = namingTokensForRoot(root);
  if (Object.keys(tokens).length === 0) {
    console.log("No naming tokens defined.");
    return;
  }
  for (const [token, definition] of Object.entries(tokens)) {
    console.log(`${token}: ${definition.values.length > 0 ? definition.values.join(", ") : "(no values)"}${definition.default ? ` | default=${definition.default}` : ""}`);
  }
}

export function registerNamingCommand(program: Command): void {
  const naming = program.command("naming").description("Manage COOP naming templates, tokens, and previews");

  naming.action(() => {
    printNamingOverview();
  });

  naming
    .command("preview")
    .description("Preview the effective or supplied naming template for a sample title")
    .allowUnknownOption()
    .allowExcessArguments()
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
        const entity = assertNamingEntity(options.entity);
        const templates = namingTemplatesForRoot(root);
        const dynamicFields = extractDynamicTokenFlags(
          ["naming", "preview"],
          ["template", "entity", "track", "status", "task-type"],
        );
        const tokens = namingTokensForRoot(root);
        for (const key of Object.keys(dynamicFields)) {
          if (!tokens[key]) {
            throw new Error(`Unknown naming token '${key}'. Define it first with \`coop naming token create ${key}\`.`);
          }
        }
        console.log(
          previewNamingTemplate(
            options.template?.trim() || templates[entity],
            {
              entityType: entity,
              title,
              name: title,
              track: options.track,
              status: options.status,
              taskType: options.taskType,
              fields: dynamicFields,
            },
            root,
          ),
        );
      },
    );

  naming
    .command("set")
    .description("Set the naming template for one entity type")
    .argument("<entity>", "Entity: task|idea|track|delivery|run")
    .argument("<template>", "Naming template")
    .action((entity: string, template: string) => {
      const root = resolveRepoRoot();
      setEntityNamingTemplate(root, assertNamingEntity(entity), template);
      console.log(`${assertNamingEntity(entity)}=${namingTemplatesForRoot(root)[assertNamingEntity(entity)]}`);
    });

  naming
    .command("reset")
    .description("Reset the naming template for one entity type to the default")
    .argument("<entity>", "Entity: task|idea|track|delivery|run")
    .action((entity: string) => {
      const root = resolveRepoRoot();
      const resolved = assertNamingEntity(entity);
      resetEntityNamingTemplate(root, resolved);
      console.log(`${resolved}=${namingTemplatesForRoot(root)[resolved]}`);
    });

  const token = naming.command("token").description("Manage custom naming tokens");

  token.command("list").description("List naming tokens").action(() => {
    listTokens();
  });

  token
    .command("create")
    .description("Create a custom naming token")
    .argument("<token>", "Token name")
    .action((tokenName: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      writeNamingConfig(root, (config) => {
        const { next, tokens } = ensureTokenRecord(config);
        if (tokens[normalizedToken]) {
          throw new Error(`Naming token '${normalizedToken}' already exists.`);
        }
        tokens[normalizedToken] = { values: [] };
        return next;
      });
      console.log(`Created naming token: ${normalizedToken}`);
    });

  token
    .command("rename")
    .description("Rename a custom naming token")
    .argument("<token>", "Existing token name")
    .argument("<next>", "New token name")
    .action((tokenName: string, nextToken: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const normalizedNext = normalizeNamingTokenName(nextToken);
      const tokens = namingTokensForRoot(root);
      if (!tokens[normalizedToken]) {
        throw new Error(`Naming token '${normalizedToken}' does not exist.`);
      }
      if (tokens[normalizedNext]) {
        throw new Error(`Naming token '${normalizedNext}' already exists.`);
      }
      writeNamingConfig(root, (config) => {
        const { next, tokens: tokensRaw } = ensureTokenRecord(config);
        tokensRaw[normalizedNext] = tokensRaw[normalizedToken];
        delete tokensRaw[normalizedToken];
        return next;
      });
      console.log(`Renamed naming token: ${normalizedToken} -> ${normalizedNext}`);
    });

  token
    .command("delete")
    .alias("remove")
    .alias("rm")
    .description("Delete a custom naming token")
    .argument("<token>", "Token name")
    .action((tokenName: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      writeNamingConfig(root, (config) => {
        const { next, tokens } = ensureTokenRecord(config);
        delete tokens[normalizedToken];
        return next;
      });
      console.log(`Deleted naming token: ${normalizedToken}`);
    });

  const tokenValue = token.command("value").description("Manage allowed values for a naming token");
  const tokenDefault = token.command("default").description("Manage default values for a naming token");

  tokenDefault
    .command("show")
    .description("Show the default value for a naming token")
    .argument("<token>", "Token name")
    .action((tokenName: string) => {
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const tokens = namingTokensForRoot(resolveRepoRoot());
      const tokenConfig = tokens[normalizedToken];
      if (!tokenConfig) {
        throw new Error(`Naming token '${normalizedToken}' does not exist.`);
      }
      console.log(tokenConfig.default ?? "(unset)");
    });

  tokenDefault
    .command("set")
    .description("Set a default value for a naming token")
    .argument("<token>", "Token name")
    .argument("<value>", "Default token value")
    .action((tokenName: string, value: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const normalizedValue = normalizeNamingTokenValue(value);
      const tokens = namingTokensForRoot(root);
      const tokenConfig = tokens[normalizedToken];
      if (!tokenConfig) {
        throw new Error(`Naming token '${normalizedToken}' does not exist.`);
      }
      if (tokenConfig.values.length > 0 && !tokenConfig.values.includes(normalizedValue)) {
        throw new Error(`Invalid value '${value}' for naming token '${normalizedToken}'. Allowed values: ${tokenConfig.values.join(", ")}.`);
      }
      writeNamingConfig(root, (config) => {
        const { next, tokens: tokensRaw } = ensureTokenRecord(config);
        const current =
          typeof tokensRaw[normalizedToken] === "object" && tokensRaw[normalizedToken] !== null
            ? ({ ...(tokensRaw[normalizedToken] as Record<string, unknown>) } as Record<string, unknown>)
            : { values: [] };
        current.default = normalizedValue;
        tokensRaw[normalizedToken] = current;
        return next;
      });
      console.log(`Default naming token value: ${normalizedToken}=${normalizedValue}`);
    });

  tokenDefault
    .command("clear")
    .description("Clear the default value for a naming token")
    .argument("<token>", "Token name")
    .action((tokenName: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const tokens = namingTokensForRoot(root);
      if (!tokens[normalizedToken]) {
        throw new Error(`Naming token '${normalizedToken}' does not exist.`);
      }
      writeNamingConfig(root, (config) => {
        const { next, tokens: tokensRaw } = ensureTokenRecord(config);
        const current =
          typeof tokensRaw[normalizedToken] === "object" && tokensRaw[normalizedToken] !== null
            ? ({ ...(tokensRaw[normalizedToken] as Record<string, unknown>) } as Record<string, unknown>)
            : { values: [] };
        delete current.default;
        tokensRaw[normalizedToken] = current;
        return next;
      });
      console.log(`Cleared naming token default: ${normalizedToken}`);
    });

  tokenValue
    .command("list")
    .description("List allowed values for a naming token")
    .argument("<token>", "Token name")
    .action((tokenName: string) => {
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const tokens = namingTokensForRoot(resolveRepoRoot());
      const values = tokens[normalizedToken]?.values;
      if (!values) {
        throw new Error(`Naming token '${normalizedToken}' does not exist.`);
      }
      if (values.length === 0) {
        console.log("(no values)");
        return;
      }
      for (const value of values) {
        console.log(value);
      }
    });

  tokenValue
    .command("add")
    .description("Add an allowed value for a naming token")
    .argument("<token>", "Token name")
    .argument("<value>", "Token value")
    .action((tokenName: string, value: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const normalizedValue = normalizeNamingTokenValue(value);
      writeNamingConfig(root, (config) => {
        const { next, tokens } = ensureTokenRecord(config);
        const tokenRecord =
          typeof tokens[normalizedToken] === "object" && tokens[normalizedToken] !== null
            ? ({ ...(tokens[normalizedToken] as Record<string, unknown>) } as Record<string, unknown>)
            : null;
        if (!tokenRecord) {
          throw new Error(`Naming token '${normalizedToken}' does not exist.`);
        }
        const values = Array.isArray(tokenRecord.values)
          ? Array.from(
              new Set(
                tokenRecord.values
                  .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
                  .map((entry) => normalizeNamingTokenValue(entry)),
              ),
            )
          : [];
        values.push(normalizedValue);
        tokenRecord.values = Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
        tokens[normalizedToken] = tokenRecord;
        return next;
      });
      console.log(`Added naming token value: ${normalizedToken}=${normalizedValue}`);
    });

  tokenValue
    .command("remove")
    .description("Remove an allowed value for a naming token")
    .argument("<token>", "Token name")
    .argument("<value>", "Token value")
    .action((tokenName: string, value: string) => {
      const root = resolveRepoRoot();
      const normalizedToken = normalizeNamingTokenName(tokenName);
      const normalizedValue = normalizeNamingTokenValue(value);
      writeNamingConfig(root, (config) => {
        const { next, tokens } = ensureTokenRecord(config);
        const tokenRecord =
          typeof tokens[normalizedToken] === "object" && tokens[normalizedToken] !== null
            ? ({ ...(tokens[normalizedToken] as Record<string, unknown>) } as Record<string, unknown>)
            : null;
        if (!tokenRecord) {
          throw new Error(`Naming token '${normalizedToken}' does not exist.`);
        }
        const values = Array.isArray(tokenRecord.values)
          ? tokenRecord.values
              .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
              .map((entry) => normalizeNamingTokenValue(entry))
              .filter((entry) => entry !== normalizedValue)
          : [];
        tokenRecord.values = Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
        if (tokenRecord.default === normalizedValue) {
          delete tokenRecord.default;
        }
        tokens[normalizedToken] = tokenRecord;
        return next;
      });
      console.log(`Removed naming token value: ${normalizedToken}=${normalizedValue}`);
    });
}

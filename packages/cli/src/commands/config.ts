import { TaskStatus } from "@kitsy/coop-core";
import type { Command } from "commander";

import { rebuildAliasIndex } from "../utils/aliases";
import { ensureCoopInitialized, readCoopConfig, resolveRepoRoot, writeCoopConfig } from "../utils/repo";

const INDEX_DATA_KEY = "index.data";
const ID_NAMING_KEY = "id.naming";
const AI_PROVIDER_KEY = "ai.provider";
const AI_MODEL_KEY = "ai.model";
const ARTIFACTS_DIR_KEY = "artifacts.dir";
const PROJECT_NAME_KEY = "project.name";
const PROJECT_ID_KEY = "project.id";
const PROJECT_ALIASES_KEY = "project.aliases";
const WORKFLOW_TASK_TRANSITIONS_KEY = "workflow.task-transitions";
const SUPPORTED_KEYS = [
  INDEX_DATA_KEY,
  ID_NAMING_KEY,
  AI_PROVIDER_KEY,
  AI_MODEL_KEY,
  ARTIFACTS_DIR_KEY,
  PROJECT_NAME_KEY,
  PROJECT_ID_KEY,
  PROJECT_ALIASES_KEY,
  WORKFLOW_TASK_TRANSITIONS_KEY,
];

function isWorkflowTaskTransitionsKey(keyPath: string): boolean {
  return keyPath === WORKFLOW_TASK_TRANSITIONS_KEY || keyPath.startsWith(`${WORKFLOW_TASK_TRANSITIONS_KEY}.`);
}

function normalizeTaskStatusesCsv(value: string): string[] {
  const entries = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const unique = Array.from(new Set(entries));
  for (const entry of unique) {
    if (!Object.values(TaskStatus).includes(entry as (typeof TaskStatus)[keyof typeof TaskStatus])) {
      throw new Error(`Invalid task status '${entry}'. Expected one of ${Object.values(TaskStatus).join(", ")}.`);
    }
  }
  return unique;
}

function readIndexDataValue(root: string): string {
  const { indexDataFormat } = readCoopConfig(root);
  return indexDataFormat;
}

function readIdNamingValue(root: string): string {
  const { idNamingTemplate } = readCoopConfig(root);
  return idNamingTemplate;
}

function readAiProviderValue(root: string): string {
  const config = readCoopConfig(root).raw;
  const ai =
    typeof config.ai === "object" && config.ai !== null ? (config.ai as Record<string, unknown>) : {};
  const provider = typeof ai.provider === "string" ? ai.provider.trim().toLowerCase() : "mock";
  return provider || "mock";
}

function readAiModelValue(root: string): string {
  const config = readCoopConfig(root).raw;
  const ai =
    typeof config.ai === "object" && config.ai !== null ? (config.ai as Record<string, unknown>) : {};
  const model = typeof ai.model === "string" ? ai.model.trim() : "";
  return model || "(unset)";
}

function readProjectNameValue(root: string): string {
  return readCoopConfig(root).projectName;
}

function readArtifactsDirValue(root: string): string {
  return readCoopConfig(root).artifactsDir;
}

function readProjectIdValue(root: string): string {
  return readCoopConfig(root).projectId;
}

function readProjectAliasesValue(root: string): string {
  const aliases = readCoopConfig(root).projectAliases;
  return aliases.length > 0 ? aliases.join(",") : "(unset)";
}

function readWorkflowTaskTransitionsValue(root: string, keyPath: string): string {
  const config = readCoopConfig(root).raw as Record<string, unknown>;
  const workflow =
    typeof config.workflow === "object" && config.workflow !== null ? (config.workflow as Record<string, unknown>) : {};
  const transitions =
    typeof workflow.task_transitions === "object" && workflow.task_transitions !== null
      ? (workflow.task_transitions as Record<string, unknown>)
      : {};
  if (keyPath === WORKFLOW_TASK_TRANSITIONS_KEY) {
    return JSON.stringify(transitions, null, 2);
  }
  const fromStatus = keyPath.slice(`${WORKFLOW_TASK_TRANSITIONS_KEY}.`.length);
  const allowed = Array.isArray(transitions[fromStatus]) ? (transitions[fromStatus] as unknown[]) : [];
  return allowed.filter((entry): entry is string => typeof entry === "string").join(",");
}

function writeIndexDataValue(root: string, value: string): void {
  const nextValue = value.trim().toLowerCase();
  if (nextValue !== "yaml" && nextValue !== "json") {
    throw new Error("Invalid value for index.data. Expected 'yaml' or 'json'.");
  }

  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const indexRaw =
    typeof next.index === "object" && next.index !== null ? ({ ...(next.index as Record<string, unknown>) } as Record<string, unknown>) : {};
  indexRaw.data = nextValue;
  next.index = indexRaw;
  writeCoopConfig(root, next);
  rebuildAliasIndex(root);
}

function writeIdNamingValue(root: string, value: string): void {
  const nextValue = value.trim();
  if (!nextValue) {
    throw new Error("Invalid value for id.naming. Provide a non-empty template.");
  }

  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const idRaw =
    typeof next.id === "object" && next.id !== null
      ? ({ ...(next.id as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const namingRaw =
    typeof idRaw.naming === "object" && idRaw.naming !== null
      ? ({ ...(idRaw.naming as Record<string, unknown>) } as Record<string, unknown>)
      : typeof idRaw.naming === "string"
        ? { task: idRaw.naming, idea: idRaw.naming }
        : {};
  namingRaw.task = nextValue;
  idRaw.naming = namingRaw;
  next.id = idRaw;
  writeCoopConfig(root, next);
}

function writeAiProviderValue(root: string, value: string): void {
  const nextValue = value.trim().toLowerCase();
  if (!["mock", "openai", "anthropic", "gemini", "ollama", "codex_cli", "claude_cli", "gemini_cli"].includes(nextValue)) {
    throw new Error("Invalid value for ai.provider. Expected one of: mock, openai, anthropic, gemini, ollama, codex_cli, claude_cli, gemini_cli.");
  }

  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const aiRaw =
    typeof next.ai === "object" && next.ai !== null
      ? ({ ...(next.ai as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  aiRaw.provider = nextValue;
  next.ai = aiRaw;
  writeCoopConfig(root, next);
}

function writeAiModelValue(root: string, value: string): void {
  const nextValue = value.trim();
  if (!nextValue) {
    throw new Error("Invalid value for ai.model. Provide a non-empty model name.");
  }

  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const aiRaw =
    typeof next.ai === "object" && next.ai !== null
      ? ({ ...(next.ai as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  aiRaw.model = nextValue;
  next.ai = aiRaw;
  writeCoopConfig(root, next);
}

function writeProjectNameValue(root: string, value: string): void {
  const nextValue = value.trim();
  if (!nextValue) {
    throw new Error("Invalid value for project.name. Provide a non-empty name.");
  }
  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const projectRaw =
    typeof next.project === "object" && next.project !== null
      ? ({ ...(next.project as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  projectRaw.name = nextValue;
  next.project = projectRaw;
  writeCoopConfig(root, next);
}

function writeArtifactsDirValue(root: string, value: string): void {
  const nextValue = value.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
  if (!nextValue) {
    throw new Error("Invalid value for artifacts.dir. Provide a non-empty relative path.");
  }
  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const artifactsRaw =
    typeof next.artifacts === "object" && next.artifacts !== null
      ? ({ ...(next.artifacts as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  artifactsRaw.dir = nextValue;
  next.artifacts = artifactsRaw;
  writeCoopConfig(root, next);
}

function writeProjectIdValue(root: string, value: string): void {
  const nextValue = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  if (!nextValue) {
    throw new Error("Invalid value for project.id. Use letters, numbers, and hyphens.");
  }
  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const projectRaw =
    typeof next.project === "object" && next.project !== null
      ? ({ ...(next.project as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  projectRaw.id = nextValue;
  next.project = projectRaw;
  writeCoopConfig(root, next);
}

function writeProjectAliasesValue(root: string, value: string): void {
  const aliases = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const normalized = Array.from(
    new Set(
      aliases.map((entry) =>
        entry
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .replace(/-+/g, "-"),
      ),
    ),
  ).filter(Boolean);
  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const projectRaw =
    typeof next.project === "object" && next.project !== null
      ? ({ ...(next.project as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  projectRaw.aliases = normalized;
  next.project = projectRaw;
  writeCoopConfig(root, next);
}

function writeWorkflowTaskTransitionsValue(root: string, keyPath: string, value: string): void {
  const fromStatus = keyPath.slice(`${WORKFLOW_TASK_TRANSITIONS_KEY}.`.length).trim().toLowerCase();
  if (!Object.values(TaskStatus).includes(fromStatus as (typeof TaskStatus)[keyof typeof TaskStatus])) {
    throw new Error(`Invalid workflow.task-transitions status '${fromStatus}'. Expected one of ${Object.values(TaskStatus).join(", ")}.`);
  }
  const transitions = normalizeTaskStatusesCsv(value);
  const config = readCoopConfig(root).raw;
  const next = { ...config };
  const workflowRaw =
    typeof next.workflow === "object" && next.workflow !== null
      ? ({ ...(next.workflow as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const transitionsRaw =
    typeof workflowRaw.task_transitions === "object" && workflowRaw.task_transitions !== null
      ? ({ ...(workflowRaw.task_transitions as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  transitionsRaw[fromStatus] = transitions;
  workflowRaw.task_transitions = transitionsRaw;
  next.workflow = workflowRaw;
  writeCoopConfig(root, next);
}

export function registerConfigCommand(program: Command): void {
  program
    .command("config")
    .description("Read or update COOP config values")
    .argument("<key>", "Config key path")
    .argument("[value]", "Optional value to set")
    .action((key: string, value?: string) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      const keyPath = key.trim();
      if (!SUPPORTED_KEYS.includes(keyPath) && !isWorkflowTaskTransitionsKey(keyPath)) {
        throw new Error(`Unsupported config key '${keyPath}'. Supported keys: ${SUPPORTED_KEYS.join(", ")}`);
      }

      if (value === undefined) {
        if (keyPath === INDEX_DATA_KEY) {
          console.log(`${INDEX_DATA_KEY}=${readIndexDataValue(root)}`);
          return;
        }
        if (keyPath === ID_NAMING_KEY) {
          console.log(`${ID_NAMING_KEY}=${readIdNamingValue(root)}`);
          return;
        }
        if (keyPath === AI_PROVIDER_KEY) {
          console.log(`${AI_PROVIDER_KEY}=${readAiProviderValue(root)}`);
          return;
        }
        if (keyPath === ARTIFACTS_DIR_KEY) {
          console.log(`${ARTIFACTS_DIR_KEY}=${readArtifactsDirValue(root)}`);
          return;
        }
        if (keyPath === PROJECT_NAME_KEY) {
          console.log(`${PROJECT_NAME_KEY}=${readProjectNameValue(root)}`);
          return;
        }
        if (keyPath === PROJECT_ID_KEY) {
          console.log(`${PROJECT_ID_KEY}=${readProjectIdValue(root)}`);
          return;
        }
        if (keyPath === PROJECT_ALIASES_KEY) {
          console.log(`${PROJECT_ALIASES_KEY}=${readProjectAliasesValue(root)}`);
          return;
        }
        if (isWorkflowTaskTransitionsKey(keyPath)) {
          console.log(`${keyPath}=${readWorkflowTaskTransitionsValue(root, keyPath)}`);
          return;
        }
        console.log(`${AI_MODEL_KEY}=${readAiModelValue(root)}`);
        return;
      }

      if (keyPath === INDEX_DATA_KEY) {
        writeIndexDataValue(root, value);
        console.log(`${INDEX_DATA_KEY}=${readIndexDataValue(root)}`);
        return;
      }
      if (keyPath === ID_NAMING_KEY) {
        writeIdNamingValue(root, value);
        console.log(`${ID_NAMING_KEY}=${readIdNamingValue(root)}`);
        return;
      }
      if (keyPath === AI_PROVIDER_KEY) {
        writeAiProviderValue(root, value);
        console.log(`${AI_PROVIDER_KEY}=${readAiProviderValue(root)}`);
        return;
      }
      if (keyPath === ARTIFACTS_DIR_KEY) {
        writeArtifactsDirValue(root, value);
        console.log(`${ARTIFACTS_DIR_KEY}=${readArtifactsDirValue(root)}`);
        return;
      }
      if (keyPath === PROJECT_NAME_KEY) {
        writeProjectNameValue(root, value);
        console.log(`${PROJECT_NAME_KEY}=${readProjectNameValue(root)}`);
        return;
      }
      if (keyPath === PROJECT_ID_KEY) {
        writeProjectIdValue(root, value);
        console.log(`${PROJECT_ID_KEY}=${readProjectIdValue(root)}`);
        return;
      }
      if (keyPath === PROJECT_ALIASES_KEY) {
        writeProjectAliasesValue(root, value);
        console.log(`${PROJECT_ALIASES_KEY}=${readProjectAliasesValue(root)}`);
        return;
      }
      if (isWorkflowTaskTransitionsKey(keyPath)) {
        writeWorkflowTaskTransitionsValue(root, keyPath, value);
        console.log(`${keyPath}=${readWorkflowTaskTransitionsValue(root, keyPath)}`);
        return;
      }

      writeAiModelValue(root, value);
      console.log(`${AI_MODEL_KEY}=${readAiModelValue(root)}`);
    });
}

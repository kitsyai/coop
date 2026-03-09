import type { Command } from "commander";

import { rebuildAliasIndex } from "../utils/aliases";
import { ensureCoopInitialized, readCoopConfig, resolveRepoRoot, writeCoopConfig } from "../utils/repo";

const INDEX_DATA_KEY = "index.data";
const ID_NAMING_KEY = "id.naming";
const SUPPORTED_KEYS = [INDEX_DATA_KEY, ID_NAMING_KEY];

function readIndexDataValue(root: string): string {
  const { indexDataFormat } = readCoopConfig(root);
  return indexDataFormat;
}

function readIdNamingValue(root: string): string {
  const { idNamingTemplate } = readCoopConfig(root);
  return idNamingTemplate;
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
  idRaw.naming = nextValue;
  next.id = idRaw;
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
      if (!SUPPORTED_KEYS.includes(keyPath)) {
        throw new Error(`Unsupported config key '${keyPath}'. Supported keys: ${SUPPORTED_KEYS.join(", ")}`);
      }

      if (value === undefined) {
        if (keyPath === INDEX_DATA_KEY) {
          console.log(`${INDEX_DATA_KEY}=${readIndexDataValue(root)}`);
          return;
        }
        console.log(`${ID_NAMING_KEY}=${readIdNamingValue(root)}`);
        return;
      }

      if (keyPath === INDEX_DATA_KEY) {
        writeIndexDataValue(root, value);
        console.log(`${INDEX_DATA_KEY}=${readIndexDataValue(root)}`);
        return;
      }

      writeIdNamingValue(root, value);
      console.log(`${ID_NAMING_KEY}=${readIdNamingValue(root)}`);
    });
}

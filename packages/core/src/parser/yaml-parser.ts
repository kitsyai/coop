import fs from "node:fs";
import YAML from "yaml";

export function parseYamlContent<T extends Record<string, unknown> = Record<string, unknown>>(
  content: string,
  source = "<content>",
): T {
  let parsed: unknown;
  try {
    parsed = YAML.parse(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${source}: invalid YAML: ${message}`);
  }

  if (parsed == null) {
    return {} as T;
  }

  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${source}: YAML content must parse to a mapping object.`);
  }

  return parsed as T;
}

export function parseYamlFile<T extends Record<string, unknown> = Record<string, unknown>>(filePath: string): T {
  const content = fs.readFileSync(filePath, "utf8");
  return parseYamlContent<T>(content, filePath);
}

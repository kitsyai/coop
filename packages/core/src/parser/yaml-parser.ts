import fs from "node:fs";
import YAML from "yaml";

export function parseYamlContent<T extends object = Record<string, unknown>>(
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

export function parseYamlFile<T extends object = Record<string, unknown>>(filePath: string): T {
  const content = fs.readFileSync(filePath, "utf8");
  return parseYamlContent<T>(content, filePath);
}

export function stringifyYamlContent(content: Record<string, unknown>): string {
  return YAML.stringify(content);
}

export function writeYamlFile(filePath: string, content: Record<string, unknown>): void {
  fs.writeFileSync(filePath, stringifyYamlContent(content), "utf8");
}

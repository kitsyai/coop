import fs from "node:fs";
import YAML from "yaml";

export interface FrontmatterParseResult {
  frontmatter: Record<string, unknown>;
  body: string;
}

function normalizeInput(content: string): string {
  return content.startsWith("\uFEFF") ? content.slice(1) : content;
}

function splitFrontmatter(content: string, source: string): { yamlBlock: string; body: string } {
  const normalized = normalizeInput(content);
  const lines = normalized.split(/\r?\n/);

  if (lines[0] !== "---") {
    throw new Error(`${source}: missing frontmatter opening delimiter '---'.`);
  }

  let closingIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === "---") {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    throw new Error(`${source}: missing frontmatter closing delimiter '---'.`);
  }

  const yamlBlock = lines.slice(1, closingIndex).join("\n");
  const body = lines.slice(closingIndex + 1).join("\n");
  return { yamlBlock, body };
}

function parseYamlObject(yamlBlock: string, source: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = YAML.parse(yamlBlock);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${source}: invalid YAML frontmatter: ${message}`);
  }

  if (parsed == null) {
    return {};
  }

  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${source}: frontmatter must parse to a YAML mapping object.`);
  }

  return parsed as Record<string, unknown>;
}

export function parseFrontmatterContent(content: string, source = "<content>"): FrontmatterParseResult {
  const { yamlBlock, body } = splitFrontmatter(content, source);
  const frontmatter = parseYamlObject(yamlBlock, source);
  return { frontmatter, body };
}

export function parseFrontmatterFile(filePath: string): FrontmatterParseResult {
  const content = fs.readFileSync(filePath, "utf8");
  return parseFrontmatterContent(content, filePath);
}

export function stringifyFrontmatter(frontmatter: Record<string, unknown>, body = ""): string {
  const yamlText = YAML.stringify(frontmatter).trimEnd();
  if (body.length > 0) {
    return `---\n${yamlText}\n---\n${body}`;
  }
  return `---\n${yamlText}\n---\n`;
}

import fs from "node:fs";

import { IdeaStatus } from "../models/enums";
import type { Idea } from "../models/idea";
import { parseFrontmatterContent } from "./frontmatter";

export interface ParsedIdea {
  idea: Idea;
  body: string;
  raw: Record<string, unknown>;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((entry) => String(entry));
}

function parseIdeaFromRaw(raw: Record<string, unknown>, source: string): Idea {
  const id = raw.id;
  const title = raw.title;
  const created = raw.created;
  const author = raw.author;
  const status = raw.status;
  const sourceField = raw.source;

  if (typeof id !== "string" || !id.trim()) throw new Error(`${source}: missing or invalid required field 'id'.`);
  if (typeof title !== "string" || !title.trim()) throw new Error(`${source}: missing or invalid required field 'title'.`);
  if (typeof created !== "string" || !created.trim()) {
    throw new Error(`${source}: missing or invalid required field 'created'.`);
  }
  if (typeof author !== "string" || !author.trim()) {
    throw new Error(`${source}: missing or invalid required field 'author'.`);
  }
  if (typeof sourceField !== "string" || !sourceField.trim()) {
    throw new Error(`${source}: missing or invalid required field 'source'.`);
  }
  if (typeof status !== "string" || !Object.values(IdeaStatus).includes(status as Idea["status"])) {
    throw new Error(`${source}: invalid idea status '${String(status)}'.`);
  }

  return {
    id,
    short_id: typeof raw.short_id === "string" && raw.short_id.trim() ? raw.short_id.trim() : undefined,
    title,
    created,
    aliases: asStringArray(raw.aliases),
    author,
    status: status as Idea["status"],
    tags: asStringArray(raw.tags),
    source: sourceField,
    linked_tasks: asStringArray(raw.linked_tasks),
  };
}

export function parseIdeaContent(content: string, source = "<content>"): ParsedIdea {
  const { frontmatter, body } = parseFrontmatterContent(content, source);
  return {
    idea: parseIdeaFromRaw(frontmatter, source),
    body,
    raw: frontmatter,
  };
}

export function parseIdeaFile(filePath: string): ParsedIdea {
  const content = fs.readFileSync(filePath, "utf8");
  return parseIdeaContent(content, filePath);
}

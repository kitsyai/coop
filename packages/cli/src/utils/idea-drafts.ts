import fs from "node:fs";
import path from "node:path";

import {
  IdeaStatus,
  parseFrontmatterContent,
  parseYamlContent,
  stringifyFrontmatter,
  type Idea,
} from "@kitsy/coop-core";

import { defaultCoopAuthor, generateConfiguredId, listIdeaFiles, todayIsoDate } from "./repo";

type IdeaDraft = {
  id?: string;
  title: string;
  author?: string;
  source?: string;
  status?: Idea["status"];
  tags?: string[];
  aliases?: string[];
  linked_tasks?: string[];
  body?: string;
};

type DraftParseResult<T> = {
  value: T;
  warnings: string[];
};

function asUniqueStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
  return entries.length > 0 ? entries : undefined;
}

function formatIgnoredFieldWarning(source: string, context: string, keys: string[]): string {
  if (keys.length === 0) {
    return "";
  }
  return `${source}: ignored unknown ${context} field(s): ${keys.sort((a, b) => a.localeCompare(b)).join(", ")}`;
}

function parseIdeaDraftObject(record: Record<string, unknown>, source: string): DraftParseResult<IdeaDraft> {
  const title = typeof record.title === "string" ? record.title.trim() : "";
  if (!title) {
    throw new Error(`${source}: idea draft title is required.`);
  }

  const status = typeof record.status === "string" ? record.status.trim().toLowerCase() : "";
  if (status && !Object.values(IdeaStatus).includes(status as Idea["status"])) {
    throw new Error(`${source}: invalid idea status '${status}'.`);
  }

  const allowedKeys = new Set(["id", "title", "author", "source", "status", "tags", "aliases", "linked_tasks", "body"]);
  const ignoredKeys = Object.keys(record).filter((key) => !allowedKeys.has(key));

  return {
    value: {
      id: typeof record.id === "string" && record.id.trim() ? record.id.trim().toUpperCase() : undefined,
      title,
      author: typeof record.author === "string" && record.author.trim() ? record.author.trim() : undefined,
      source: typeof record.source === "string" && record.source.trim() ? record.source.trim() : undefined,
      status: status ? (status as Idea["status"]) : undefined,
      tags: asUniqueStrings(record.tags),
      aliases: asUniqueStrings(record.aliases),
      linked_tasks: asUniqueStrings(record.linked_tasks),
      body: typeof record.body === "string" ? record.body : undefined,
    },
    warnings: ignoredKeys.length > 0 ? [formatIgnoredFieldWarning(source, "idea draft", ignoredKeys)] : [],
  };
}

export function parseIdeaDraftInputWithWarnings(content: string, source: string): DraftParseResult<IdeaDraft> {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("---")) {
    const { frontmatter, body } = parseFrontmatterContent(content, source);
    const parsed = parseIdeaDraftObject(frontmatter, source);
    return {
      value: {
        ...parsed.value,
        body: body || (typeof frontmatter.body === "string" ? frontmatter.body : undefined),
      },
      warnings: parsed.warnings,
    };
  }

  return parseIdeaDraftObject(parseYamlContent<Record<string, unknown>>(content, source), source);
}

export function parseIdeaDraftInput(content: string, source: string): IdeaDraft {
  return parseIdeaDraftInputWithWarnings(content, source).value;
}

export function writeIdeaFromDraft(root: string, projectDir: string, draft: IdeaDraft): string {
  const existingIds = listIdeaFiles(root).map((filePath) => path.basename(filePath, ".md"));
  const id =
    draft.id?.trim()?.toUpperCase() ||
    generateConfiguredId(root, existingIds, {
      entityType: "idea",
      title: draft.title,
      status: draft.status ?? "captured",
      fields: {
        source: draft.source ?? "manual",
        author: draft.author ?? defaultCoopAuthor(root),
      },
    });

  const frontmatter = {
    id,
    title: draft.title,
    created: todayIsoDate(),
    aliases: draft.aliases ?? [],
    author: draft.author ?? defaultCoopAuthor(root),
    status: draft.status ?? IdeaStatus.captured,
    tags: draft.tags ?? [],
    source: draft.source ?? "manual",
    linked_tasks: draft.linked_tasks ?? [],
  };

  const filePath = path.join(projectDir, "ideas", `${id}.md`);
  if (fs.existsSync(filePath)) {
    throw new Error(`Idea '${id}' already exists.`);
  }
  fs.writeFileSync(filePath, stringifyFrontmatter(frontmatter, draft.body ?? ""), "utf8");
  return filePath;
}

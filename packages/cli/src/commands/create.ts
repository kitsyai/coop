import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import {
  IdeaStatus,
  TaskStatus,
  TaskType,
  stringifyFrontmatter,
  validateStructural,
  writeTask,
  type Task,
} from "@kitsy/coop-core";

import { ask } from "../utils/prompt";
import { printNotImplemented } from "../utils/not-implemented";
import {
  ensureCoopInitialized,
  defaultCoopAuthor,
  listIdeaFiles,
  listTaskFiles,
  generateConfiguredId,
  resolveRepoRoot,
  todayIsoDate,
} from "../utils/repo";

type CreateTaskOptions = {
  id?: string;
  title?: string;
  type?: string;
  status?: string;
  track?: string;
  priority?: string;
  body?: string;
  interactive?: boolean;
};

type CreateIdeaOptions = {
  id?: string;
  title?: string;
  author?: string;
  source?: string;
  status?: string;
  tags?: string;
  body?: string;
  interactive?: boolean;
};

function parseCsv(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function registerCreateCommand(program: Command): void {
  const create = program.command("create").description("Create COOP entities");

  create
    .command("task")
    .description("Create a task")
    .argument("[title]", "Task title")
    .option("--id <id>", "Task id")
    .option("--title <title>", "Task title")
    .option("--type <type>", `Task type (${Object.values(TaskType).join(", ")})`)
    .option("--status <status>", `Task status (${Object.values(TaskStatus).join(", ")})`)
    .option("--track <track>", "Track id", "unassigned")
    .option("--priority <priority>", "Task priority", "p2")
    .option("--body <body>", "Markdown body")
    .option("--interactive", "Prompt for optional fields")
    .action(async (titleArg: string | undefined, options: CreateTaskOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);

      const title = options.title?.trim() || titleArg?.trim() || (await ask("Task title"));
      if (!title) throw new Error("Task title is required.");

      const typeInput = (
        options.type?.trim() || (interactive ? await ask("Task type", "feature") : "feature")
      ).toLowerCase();
      const statusInput = (
        options.status?.trim() || (interactive ? await ask("Task status", "todo") : "todo")
      ).toLowerCase();
      const track = options.track?.trim() || (interactive ? await ask("Track", "unassigned") : "unassigned");
      const priority = options.priority?.trim() || (interactive ? await ask("Priority", "p2") : "p2");
      const body = options.body ?? (interactive ? await ask("Task body (optional)", "") : "");
      const date = todayIsoDate();
      const existingIds = listTaskFiles(root).map((filePath) => path.basename(filePath, ".md"));
      const id =
        options.id?.trim()?.toUpperCase() ||
        generateConfiguredId(root, existingIds, {
          entityType: "task",
          title,
          taskType: typeInput,
          track,
          status: statusInput,
          fields: {
            track,
            type: typeInput,
            feature: track || typeInput,
          },
        });

      const task: Task = {
        id,
        title,
        type: typeInput as Task["type"],
        status: statusInput as Task["status"],
        created: date,
        updated: date,
        aliases: [],
        track,
        priority: priority as Task["priority"],
      };

      const filePath = path.join(coop, "tasks", `${id}.md`);
      const structuralIssues = validateStructural(task, { filePath });
      if (structuralIssues.length > 0) {
        const message = structuralIssues.map((issue) => `- ${issue.message}`).join("\n");
        throw new Error(`Task failed structural validation:\n${message}`);
      }

      writeTask(task, {
        body,
        filePath,
      });

      console.log(`Created task: ${path.relative(root, filePath)}`);
    });

  create
    .command("idea")
    .description("Create an idea")
    .argument("[title]", "Idea title")
    .option("--id <id>", "Idea id")
    .option("--title <title>", "Idea title")
    .option("--author <author>", "Idea author")
    .option("--source <source>", "Idea source", "manual")
    .option("--status <status>", `Idea status (${Object.values(IdeaStatus).join(", ")})`)
    .option("--tags <tags>", "Comma-separated tags")
    .option("--body <body>", "Markdown body")
    .option("--interactive", "Prompt for optional fields")
    .action(async (titleArg: string | undefined, options: CreateIdeaOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);

      const title = options.title?.trim() || titleArg?.trim() || (await ask("Idea title"));
      if (!title) throw new Error("Idea title is required.");
      const author =
        options.author?.trim() || (interactive ? await ask("Author", defaultCoopAuthor(root)) : defaultCoopAuthor(root));
      const source = options.source?.trim() || (interactive ? await ask("Source", "manual") : "manual");
      const status = (options.status?.trim() || (interactive ? await ask("Idea status", "captured") : "captured")).toLowerCase();
      const tags = options.tags
        ? parseCsv(options.tags)
        : interactive
          ? parseCsv(await ask("Tags (comma-separated)", ""))
          : [];
      const body = options.body ?? (interactive ? await ask("Idea body (optional)", "") : "");
      const existingIds = listIdeaFiles(root).map((filePath) => path.basename(filePath, ".md"));
      const id =
        options.id?.trim()?.toUpperCase() ||
        generateConfiguredId(root, existingIds, {
          entityType: "idea",
          title,
          status,
          fields: {
            source,
            author,
          },
        });

      const frontmatter = {
        id,
        title,
        created: todayIsoDate(),
        aliases: [],
        author,
        status,
        tags,
        source,
        linked_tasks: [],
      };

      if (!Object.values(IdeaStatus).includes(status as (typeof IdeaStatus)[keyof typeof IdeaStatus])) {
        throw new Error(`Invalid idea status '${status}'.`);
      }

      const filePath = path.join(coop, "ideas", `${id}.md`);
      fs.writeFileSync(filePath, stringifyFrontmatter(frontmatter, body), "utf8");
      console.log(`Created idea: ${path.relative(root, filePath)}`);
    });

  create
    .command("track")
    .description("Create a track (Phase 2)")
    .action(() => {
      printNotImplemented("coop create track", 2);
    });

  create
    .command("delivery")
    .description("Create a delivery (Phase 2)")
    .action(() => {
      printNotImplemented("coop create delivery", 2);
    });
}

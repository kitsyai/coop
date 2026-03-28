import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import {
  DeliveryStatus,
  IdeaStatus,
  parseIdeaFile,
  TaskStatus,
  TaskType,
  check_permission,
  load_auth_config,
  parseDeliveryFile,
  parseTaskFile,
  parseYamlFile,
  writeYamlFile,
  stringifyFrontmatter,
  writeTask,
  type Delivery,
  type Idea,
  type Task,
  type Track,
} from "@kitsy/coop-core";
import { create_provider_idea_decomposer, decompose_idea_to_tasks } from "@kitsy/coop-ai";

import { ask, select } from "../utils/prompt";
import { resolveReference } from "../utils/aliases";
import { parseIdeaDraftInputWithWarnings, writeIdeaFromDraft } from "../utils/idea-drafts";
import {
  applyRefinementDraft,
  assignCreateProposalIds,
  ensureValidCreateOnlyDraft,
  parseTaskDraftOrRefinementWithWarnings,
  readDraftContent,
} from "../utils/refinement-drafts";
import {
  ensureCoopInitialized,
  defaultCoopAuthor,
  extractDynamicTokenFlags,
  generateStableShortId,
  listDeliveryFiles,
  listIdeaFiles,
  listTaskFiles,
  listTrackFiles,
  generateConfiguredId,
  namingTokensForRoot,
  requiredCustomNamingTokens,
  normalizeEntityId,
  readCoopConfig,
  resolveRepoRoot,
  todayIsoDate,
} from "../utils/repo";
import { validateTaskForWrite } from "../utils/work-items";

type CreateTaskOptions = {
  id?: string;
  from?: string;
  ai?: boolean;
  title?: string;
  type?: string;
  status?: string;
  track?: string;
  delivery?: string;
  priority?: string;
  body?: string;
  acceptance?: string[];
  testsRequired?: string[];
  authorityRef?: string[];
  derivedRef?: string[];
  fromFile?: string;
  stdin?: boolean;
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
  fromFile?: string;
  stdin?: boolean;
  interactive?: boolean;
};

type CreateTrackOptions = {
  id?: string;
  name?: string;
  profiles?: string;
  maxWip?: string;
  allowedTypes?: string;
  interactive?: boolean;
};

type CreateDeliveryOptions = {
  id?: string;
  name?: string;
  status?: string;
  commit?: boolean;
  targetDate?: string;
  budgetHours?: string;
  budgetCost?: string;
  profiles?: string;
  scope?: string;
  exclude?: string;
  user?: string;
  force?: boolean;
  interactive?: boolean;
};

function parseCsv(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function collectMultiValue(value: string, previous: string[] = []): string[] {
  return [...previous, ...parseCsv(value)];
}

function collectRepeatedValue(value: string, previous: string[] = []): string[] {
  const next = value.trim();
  if (!next) {
    return previous;
  }
  return [...previous, next];
}

function toNumber(value: string | undefined, field: string): number | undefined {
  if (value == null || value.trim().length === 0) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric value for ${field}: '${value}'.`);
  }
  return parsed;
}

function plusDaysIso(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function printDraftWarnings(warnings: string[]): void {
  for (const warning of warnings) {
    console.warn(`[COOP][warn] ${warning}`);
  }
}

function assertNoCaseInsensitiveNameConflict<T extends { id: string; name: string }>(
  kind: "track" | "delivery",
  entries: T[],
  candidateId: string,
  candidateName: string,
): void {
  const normalizedName = candidateName.trim().toLowerCase();
  if (!normalizedName) {
    return;
  }
  const conflict = entries.find(
    (entry) => entry.id.trim().toLowerCase() !== candidateId.trim().toLowerCase() && entry.name.trim().toLowerCase() === normalizedName,
  );
  if (!conflict) {
    return;
  }
  throw new Error(
    `${kind === "track" ? "Track" : "Delivery"} name '${candidateName}' conflicts with existing ${kind} '${conflict.id}' (${conflict.name}). Names are matched case-insensitively.`,
  );
}

function taskShortIds(root: string): string[] {
  return listTaskFiles(root)
    .map((filePath) => parseTaskFile(filePath).task.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
}

function ideaShortIds(root: string): string[] {
  return listIdeaFiles(root)
    .map((filePath) => parseIdeaFile(filePath).idea.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
}

function trackShortIds(root: string): string[] {
  return listTrackFiles(root)
    .map((filePath) => parseYamlFile<Track>(filePath).short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
}

function deliveryShortIds(root: string): string[] {
  return listDeliveryFiles(root)
    .map((filePath) => parseDeliveryFile(filePath).delivery.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
}

function assertKnownDynamicFields(root: string, fields: Record<string, string>): void {
  const tokens = namingTokensForRoot(root);
  for (const key of Object.keys(fields)) {
    if (!tokens[key]) {
      throw new Error(`Unknown naming token '${key}'. Define it first with \`coop naming token create ${key}\`.`);
    }
  }
}

async function collectRequiredNamingFields(
  root: string,
  entityType: "task" | "idea" | "track" | "delivery",
  fields: Record<string, string>,
): Promise<Record<string, string>> {
  const next = { ...fields };
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return next;
  }
  const tokens = namingTokensForRoot(root);
  for (const token of requiredCustomNamingTokens(root, entityType)) {
    const existing = next[token]?.trim();
    if (existing) {
      continue;
    }
    const definition = tokens[token];
    if (definition && definition.values.length > 0) {
      const choice = await select(
        `Naming token ${token}`,
        definition.values.map((value) => ({ label: value, value })),
      );
      next[token] = choice;
      continue;
    }
    next[token] = await ask(`Naming token ${token}`);
  }
  return next;
}

type TaskDraft = {
  title: string;
  type: Task["type"];
  status: Task["status"];
  track: string;
  priority: NonNullable<Task["priority"]>;
  body: string;
  acceptance: string[];
  testsRequired: string[];
  authorityRefs: string[];
  derivedRefs: string[];
};

function resolveIdeaFile(root: string, idOrAlias: string): string {
  const target = resolveReference(root, idOrAlias, "idea");
  return path.join(root, ...target.file.split("/"));
}

function updateIdeaLinkedTasks(filePath: string, idea: Idea, raw: Record<string, unknown>, body: string, linked: string[]): void {
  const next = unique([...(idea.linked_tasks ?? []), ...linked]).sort((a, b) => a.localeCompare(b));
  const nextRaw = {
    ...raw,
    linked_tasks: next,
  };
  fs.writeFileSync(filePath, stringifyFrontmatter(nextRaw, body), "utf8");
}

function makeTaskDraft(input: {
  title: string;
  type: string;
  status: string;
  track: string;
  priority: string;
  body: string;
  acceptance?: string[];
  testsRequired?: string[];
  authorityRefs?: string[];
  derivedRefs?: string[];
}): TaskDraft {
  return {
    title: input.title,
    type: input.type as Task["type"],
    status: input.status as Task["status"],
    track: input.track,
    priority: input.priority as NonNullable<Task["priority"]>,
    body: input.body,
    acceptance: unique(input.acceptance ?? []),
    testsRequired: unique(input.testsRequired ?? []),
    authorityRefs: unique(input.authorityRefs ?? []),
    derivedRefs: unique(input.derivedRefs ?? []),
  };
}

export function registerCreateCommand(program: Command): void {
  const create = program.command("create").description("Create COOP entities");

  create
    .command("task")
    .description("Create a task")
    .allowUnknownOption()
    .allowExcessArguments()
    .argument("[title]", "Task title")
    .option("--id <id>", "Task id")
    .option("--from <idea>", "Create task(s) from an idea id/alias")
    .option("--ai", "Use AI-assisted decomposition for --from")
    .option("--title <title>", "Task title")
    .option("--type <type>", `Task type (${Object.values(TaskType).join(", ")})`)
    .option("--status <status>", `Task status (${Object.values(TaskStatus).join(", ")})`)
    .option("--track <track>", "Home/origin track id")
    .option("--delivery <delivery>", "Primary delivery id")
    .option("--priority <priority>", "Task priority")
    .option("--body <body>", "Markdown body")
    .option("--acceptance <text>", "Acceptance criterion; repeat the flag to add multiple entries", collectRepeatedValue, [])
    .option("--tests-required <text>", "Required test; repeat the flag to add multiple entries", collectRepeatedValue, [])
    .option("--authority-ref <ref>", "Authority document reference; repeat the flag to add multiple entries", collectRepeatedValue, [])
    .option("--derived-ref <ref>", "Derived planning document reference; repeat the flag to add multiple entries", collectRepeatedValue, [])
    .option("--from-file <path>", "Create task(s) from task draft/refinement draft file")
    .option("--stdin", "Read task draft/refinement draft from stdin")
    .option("--interactive", "Prompt for optional fields")
    .action(async (titleArg: string | undefined, options: CreateTaskOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);
      let dynamicFields = extractDynamicTokenFlags(
        ["create", "task"],
        [
          "id",
          "from",
          "title",
          "type",
          "status",
          "track",
          "delivery",
          "priority",
          "body",
          "acceptance",
          "tests-required",
          "authority-ref",
          "derived-ref",
          "from-file",
          "stdin",
          "interactive",
          "ai",
        ],
      );
      assertKnownDynamicFields(root, dynamicFields);
      dynamicFields = await collectRequiredNamingFields(root, "task", dynamicFields);

      if (options.fromFile?.trim() || options.stdin) {
        if (
          options.id ||
          options.from ||
          options.ai ||
          options.title ||
          titleArg ||
          options.type ||
          options.status ||
          options.track ||
          options.delivery ||
          options.priority ||
          options.body ||
          (options.acceptance?.length ?? 0) > 0 ||
          (options.testsRequired?.length ?? 0) > 0 ||
          (options.authorityRef?.length ?? 0) > 0 ||
          (options.derivedRef?.length ?? 0) > 0
        ) {
          throw new Error("Cannot combine --from-file/--stdin with direct task field flags. Use one input mode.");
        }

        const draftInput = await readDraftContent(root, {
          fromFile: options.fromFile,
          stdin: options.stdin,
        });
        const parsedDraftResult = parseTaskDraftOrRefinementWithWarnings(draftInput.content, draftInput.source);
        printDraftWarnings(parsedDraftResult.warnings);
        const parsedDraft = ensureValidCreateOnlyDraft(
          assignCreateProposalIds(root, parsedDraftResult.value),
          draftInput.source,
        );
        const written = applyRefinementDraft(root, coop, parsedDraft);
        console.log(`[COOP] created ${written.length} task file(s) from ${draftInput.source}`);
        for (const filePath of written) {
          console.log(`Created task: ${path.relative(root, filePath)}`);
        }
        return;
      }

      const typeInput = (
        options.type?.trim() || (interactive ? await ask("Task type", "feature") : "feature")
      ).toLowerCase();
      const statusInput = (
        options.status?.trim() || (interactive ? await ask("Task status", "todo") : "todo")
      ).toLowerCase();
      const track = options.track?.trim() || (interactive ? await ask("Track", "unassigned") : "unassigned");
      const priority = options.priority?.trim() || (interactive ? await ask("Priority", "p2") : "p2");
      const delivery = options.delivery?.trim() || (interactive ? await ask("Delivery (optional)", "") : "");
      const body = options.body ?? (interactive ? await ask("Task body (optional)", "") : "");
      const acceptance =
        options.acceptance && options.acceptance.length > 0
          ? unique(options.acceptance)
          : interactive
            ? parseCsv(await ask("Acceptance criteria (comma-separated, optional)", ""))
            : [];
      const testsRequired =
        options.testsRequired && options.testsRequired.length > 0
          ? unique(options.testsRequired)
          : interactive
            ? parseCsv(await ask("Tests required (comma-separated, optional)", ""))
            : [];
      const authorityRefs =
        options.authorityRef && options.authorityRef.length > 0
          ? unique(options.authorityRef)
          : interactive
            ? parseCsv(await ask("Authority refs (comma-separated, optional)", ""))
            : [];
      const derivedRefs =
        options.derivedRef && options.derivedRef.length > 0
          ? unique(options.derivedRef)
          : interactive
            ? parseCsv(await ask("Derived refs (comma-separated, optional)", ""))
            : [];
      const date = todayIsoDate();

      const drafts: TaskDraft[] = [];
      let sourceIdeaPath: string | null = null;
      let sourceIdeaParsed: ReturnType<typeof parseIdeaFile> | null = null;

      if (options.from?.trim()) {
        sourceIdeaPath = resolveIdeaFile(root, options.from.trim());
        sourceIdeaParsed = parseIdeaFile(sourceIdeaPath);
        if (options.ai) {
          const providerDecomposer = create_provider_idea_decomposer(readCoopConfig(root).raw);
          const aiDrafts = await decompose_idea_to_tasks({
            idea_id: sourceIdeaParsed.idea.id,
            title: sourceIdeaParsed.idea.title,
            body: sourceIdeaParsed.body,
          }, providerDecomposer);
          for (const draft of aiDrafts) {
            const draftTitle = draft.title.trim();
            if (!draftTitle) continue;
            const draftType = Object.values(TaskType).includes((draft.type ?? typeInput) as Task["type"])
              ? (draft.type ?? typeInput)
              : typeInput;
            const draftPriority = /^(p0|p1|p2|p3)$/i.test(draft.priority ?? "")
              ? (draft.priority ?? priority).toLowerCase()
              : priority;
            drafts.push(
              makeTaskDraft({
                title: draftTitle,
                type: draftType,
                status: statusInput,
                track: draft.track?.trim() || track,
                priority: draftPriority,
                body:
                  draft.body?.trim() ||
                  `Derived from idea ${sourceIdeaParsed.idea.id}: ${sourceIdeaParsed.idea.title}`,
                acceptance: draft.acceptance_criteria ?? acceptance,
                testsRequired: draft.tests_required ?? testsRequired,
                authorityRefs:
                  authorityRefs.length > 0 ? authorityRefs : [`ideas/${sourceIdeaParsed.idea.id}.md`],
                derivedRefs,
              }),
            );
          }
          if (drafts.length === 0) {
            throw new Error(`AI decomposition produced no task drafts for idea '${sourceIdeaParsed.idea.id}'.`);
          }
        } else {
          const derivedTitle =
            options.title?.trim() || titleArg?.trim() || `Implement ${sourceIdeaParsed.idea.title}`;
          if (!derivedTitle) {
            throw new Error("Task title is required.");
          }
          drafts.push(
            makeTaskDraft({
              title: derivedTitle,
              type: typeInput,
              status: statusInput,
              track,
              priority,
              body: body || `Derived from idea ${sourceIdeaParsed.idea.id}: ${sourceIdeaParsed.idea.title}`,
              acceptance,
              testsRequired,
              authorityRefs:
                authorityRefs.length > 0 ? authorityRefs : [`ideas/${sourceIdeaParsed.idea.id}.md`],
              derivedRefs,
            }),
          );
        }
      } else {
        const title = options.title?.trim() || titleArg?.trim() || (await ask("Task title"));
        if (!title) throw new Error("Task title is required.");
        drafts.push(
          makeTaskDraft({
            title,
            type: typeInput,
            status: statusInput,
            track,
            priority,
            body,
            acceptance,
            testsRequired,
            authorityRefs,
            derivedRefs,
          }),
        );
      }

      if (options.id && drafts.length > 1) {
        throw new Error("Cannot combine --id with multi-task creation. Remove --id or disable --ai decomposition.");
      }

      const existingIds = listTaskFiles(root).map((filePath) => path.basename(filePath, ".md"));
      const createdIds: string[] = [];
      const existingShortIds = taskShortIds(root);
      const createdShortIds: string[] = [];

      for (let index = 0; index < drafts.length; index += 1) {
        const draft = drafts[index];
        if (!draft) continue;

        const id =
          (options.id?.trim() ? normalizeEntityId("task", options.id) : undefined) ||
          generateConfiguredId(root, [...existingIds, ...createdIds], {
            entityType: "task",
            title: draft.title,
            taskType: draft.type,
            track: draft.track,
            status: draft.status,
            name: draft.title,
            fields: {
              track: draft.track,
              type: draft.type,
              feature: draft.track || draft.type,
              ...dynamicFields,
            },
          });

        const task: Task = {
          id,
          short_id: generateStableShortId(root, "task", id, [...existingShortIds, ...createdShortIds]),
          title: draft.title,
          type: draft.type,
          status: draft.status,
          created: date,
          updated: date,
          aliases: [],
          track: draft.track,
          priority: draft.priority,
          delivery: delivery || undefined,
          acceptance: draft.acceptance,
          tests_required: draft.testsRequired,
          origin:
            draft.authorityRefs.length > 0 || draft.derivedRefs.length > 0 || options.from?.trim()
              ? {
                  authority_refs: draft.authorityRefs,
                  derived_refs: draft.derivedRefs,
                  promoted_from: options.from?.trim() ? [sourceIdeaParsed?.idea.id ?? options.from.trim()] : undefined,
                }
              : undefined,
        };

        const filePath = path.join(coop, "tasks", `${id}.md`);
        const normalizedTask = validateTaskForWrite(root, task, filePath);
        writeTask(normalizedTask, {
          body: draft.body,
          filePath,
        });

        createdIds.push(id);
        if (normalizedTask.short_id) {
          createdShortIds.push(normalizedTask.short_id);
        }
        console.log(`Created task: ${path.relative(root, filePath)}`);
      }

      if (sourceIdeaPath && sourceIdeaParsed && createdIds.length > 0) {
        updateIdeaLinkedTasks(
          sourceIdeaPath,
          sourceIdeaParsed.idea,
          sourceIdeaParsed.raw,
          sourceIdeaParsed.body,
          createdIds,
        );
        console.log(`Linked ${createdIds.length} task(s) to idea: ${sourceIdeaParsed.idea.id}`);
      }
    });

  create
    .command("idea")
    .description("Create an idea")
    .allowUnknownOption()
    .allowExcessArguments()
    .argument("[title]", "Idea title")
    .option("--id <id>", "Idea id")
    .option("--title <title>", "Idea title")
    .option("--author <author>", "Idea author")
    .option("--source <source>", "Idea source")
    .option("--status <status>", `Idea status (${Object.values(IdeaStatus).join(", ")})`)
    .option("--tags <tags>", "Comma-separated tags")
    .option("--body <body>", "Markdown body")
    .option("--from-file <path>", "Create an idea from an idea draft file")
    .option("--stdin", "Read idea draft from stdin")
    .option("--interactive", "Prompt for optional fields")
    .action(async (titleArg: string | undefined, options: CreateIdeaOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);
      let dynamicFields = extractDynamicTokenFlags(
        ["create", "idea"],
        ["id", "title", "author", "source", "status", "tags", "body", "from-file", "stdin", "interactive"],
      );
      assertKnownDynamicFields(root, dynamicFields);
      dynamicFields = await collectRequiredNamingFields(root, "idea", dynamicFields);

      if (options.fromFile?.trim() || options.stdin) {
        if (
          options.id ||
          options.title ||
          titleArg ||
          options.author ||
          options.source ||
          options.status ||
          options.tags ||
          options.body
        ) {
          throw new Error("Cannot combine --from-file/--stdin with direct idea field flags. Use one input mode.");
        }

        const draftInput = await readDraftContent(root, {
          fromFile: options.fromFile,
          stdin: options.stdin,
        });
        const parsedIdeaDraft = parseIdeaDraftInputWithWarnings(draftInput.content, draftInput.source);
        printDraftWarnings(parsedIdeaDraft.warnings);
        const written = writeIdeaFromDraft(root, coop, parsedIdeaDraft.value);
        console.log(`[COOP] created 1 idea file from ${draftInput.source}`);
        console.log(`Created idea: ${path.relative(root, written)}`);
        return;
      }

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
        (options.id?.trim() ? normalizeEntityId("idea", options.id) : undefined) ||
        generateConfiguredId(root, existingIds, {
          entityType: "idea",
          title,
          name: title,
          status,
          fields: {
            source,
            author,
            ...dynamicFields,
          },
        });
      const shortId = generateStableShortId(root, "idea", id, ideaShortIds(root));

      const frontmatter = {
        id,
        short_id: shortId,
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
    .description("Create a track")
    .allowUnknownOption()
    .allowExcessArguments()
    .argument("[name]", "Track name")
    .option("--id <id>", "Track id")
    .option("--name <name>", "Track name")
    .option("--profiles <profiles>", "Comma-separated capacity profile ids")
    .option("--max-wip <number>", "Max concurrent tasks")
    .option("--allowed-types <types>", "Comma-separated allowed task types")
    .option("--interactive", "Prompt for optional fields")
    .action(async (nameArg: string | undefined, options: CreateTrackOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);
      let dynamicFields = extractDynamicTokenFlags(
        ["create", "track"],
        ["id", "name", "profiles", "max-wip", "allowed-types", "interactive"],
      );
      assertKnownDynamicFields(root, dynamicFields);
      dynamicFields = await collectRequiredNamingFields(root, "track", dynamicFields);

      const name = options.name?.trim() || nameArg?.trim() || (await ask("Track name"));
      if (!name) throw new Error("Track name is required.");

      const capacityProfiles = unique(
        options.profiles
          ? parseCsv(options.profiles)
          : interactive
            ? parseCsv(await ask("Capacity profiles (comma-separated)", "backend_team"))
            : ["backend_team"],
      );

      const maxWipInput =
        options.maxWip?.trim() || (interactive ? await ask("Max concurrent tasks", "6") : "6");
      const maxWip = toNumber(maxWipInput, "max-wip");
      if (typeof maxWip !== "number" || maxWip <= 0 || !Number.isInteger(maxWip)) {
        throw new Error("max-wip must be a positive integer.");
      }

      const allowed = unique(
        options.allowedTypes
          ? parseCsv(options.allowedTypes).map((entry) => entry.toLowerCase())
          : interactive
            ? parseCsv(await ask("Allowed types (comma-separated)", "feature,bug,chore,spike")).map((entry) =>
                entry.toLowerCase(),
              )
            : ["feature", "bug", "chore", "spike"],
      );
      for (const type of allowed) {
        if (!Object.values(TaskType).includes(type as Task["type"])) {
          throw new Error(`Invalid task type in allowed-types: '${type}'.`);
        }
      }

      const existingIds = listTrackFiles(root).map((filePath) => path.basename(filePath).replace(/\.(yml|yaml)$/i, ""));
      const id =
        (options.id?.trim() ? normalizeEntityId("track", options.id) : undefined) ||
        generateConfiguredId(root, existingIds, {
          entityType: "track",
          title: name,
          name,
          fields: {
            name,
            ...dynamicFields,
          },
        });
      const existingTracks = listTrackFiles(root).map((filePath) => parseYamlFile<Track>(filePath));
      assertNoCaseInsensitiveNameConflict("track", existingTracks, id, name);
      const shortId = generateStableShortId(root, "track", id, trackShortIds(root));

      const payload: Track = {
        id,
        short_id: shortId,
        name,
        capacity_profiles: capacityProfiles,
        constraints: {
          max_concurrent_tasks: maxWip,
          allowed_types: allowed as NonNullable<NonNullable<Track["constraints"]>["allowed_types"]>,
        },
      };

      const filePath = path.join(coop, "tracks", `${id}.yml`);
      writeYamlFile(filePath, payload as unknown as Record<string, unknown>);
      console.log(`Created track: ${path.relative(root, filePath)}`);
    });

  create
    .command("delivery")
    .description("Create a delivery")
    .allowUnknownOption()
    .allowExcessArguments()
    .argument("[name]", "Delivery name")
    .option("--id <id>", "Delivery id")
    .option("--name <name>", "Delivery name")
    .option("--status <status>", `Delivery status (${Object.values(DeliveryStatus).join(", ")})`)
    .option("--commit", "Create delivery directly in committed state")
    .option("--target-date <date>", "Target date (YYYY-MM-DD)")
    .option("--budget-hours <hours>", "Engineering budget hours")
    .option("--budget-cost <usd>", "Cost budget in USD")
    .option("--profiles <profiles>", "Comma-separated capacity profile ids")
    .option("--scope <ids>", "Comma-separated task ids to include in scope")
    .option("--exclude <ids>", "Comma-separated task ids to exclude from scope")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .option("--interactive", "Prompt for optional fields")
    .action(async (nameArg: string | undefined, options: CreateDeliveryOptions) => {
      const root = resolveRepoRoot();
      const coop = ensureCoopInitialized(root);
      const interactive = Boolean(options.interactive);
      let dynamicFields = extractDynamicTokenFlags(
        ["create", "delivery"],
        [
          "id",
          "name",
          "status",
          "commit",
          "target-date",
          "budget-hours",
          "budget-cost",
          "profiles",
          "scope",
          "exclude",
          "user",
          "force",
          "interactive",
        ],
      );
      assertKnownDynamicFields(root, dynamicFields);
      dynamicFields = await collectRequiredNamingFields(root, "delivery", dynamicFields);
      const user = options.user?.trim() || defaultCoopAuthor(root);
      const config = readCoopConfig(root);
      const auth = load_auth_config(config.raw);

      const name = options.name?.trim() || nameArg?.trim() || (await ask("Delivery name"));
      if (!name) throw new Error("Delivery name is required.");

      const requestedStatus = (
        options.status?.trim() || (interactive ? await ask("Delivery status", "planning") : "planning")
      ).toLowerCase();
      if (options.commit && options.status && requestedStatus !== DeliveryStatus.committed) {
        throw new Error("Cannot combine --commit with --status that is not 'committed'.");
      }
      const status = options.commit ? DeliveryStatus.committed : requestedStatus;
      if (!Object.values(DeliveryStatus).includes(status as Delivery["status"])) {
        throw new Error(`Invalid delivery status '${status}'.`);
      }
      const canCreateDelivery = check_permission(user, "create_delivery", { config: auth });
      if (!canCreateDelivery) {
        if (!options.force) {
          throw new Error(`User '${user}' is not permitted to create deliveries. Re-run with --force to override.`);
        }
        console.warn(`[COOP][auth] override: user '${user}' forced create_delivery for '${name}'.`);
      }
      if (status === DeliveryStatus.committed) {
        const canCommitDelivery = check_permission(user, "commit_delivery", { config: auth });
        if (!canCommitDelivery) {
          if (!options.force) {
            throw new Error(
              `User '${user}' is not permitted to commit deliveries. Re-run with --force to override.`,
            );
          }
          console.warn(`[COOP][auth] override: user '${user}' forced commit_delivery for '${name}'.`);
        }
      }

      const targetDate =
        options.targetDate?.trim() || (interactive ? await ask("Target date (YYYY-MM-DD)", plusDaysIso(56)) : plusDaysIso(56));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        throw new Error("target-date must be in YYYY-MM-DD format.");
      }

      const budgetHours = toNumber(
        options.budgetHours?.trim() || (interactive ? await ask("Budget engineering hours (optional)", "") : undefined),
        "budget-hours",
      );
      const budgetCost = toNumber(
        options.budgetCost?.trim() || (interactive ? await ask("Budget cost USD (optional)", "") : undefined),
        "budget-cost",
      );

      const capacityProfiles = unique(
        options.profiles
          ? parseCsv(options.profiles)
          : interactive
            ? parseCsv(await ask("Capacity profiles (comma-separated)", "backend_team"))
            : ["backend_team"],
      );

      const tasks = listTaskFiles(root).map((filePath) => {
        const parsed = parseTaskFile(filePath).task;
        return { id: parsed.id, title: parsed.title };
      });

      if (interactive && tasks.length > 0) {
        console.log("Available tasks for scope:");
        for (const task of tasks) {
          console.log(`- ${task.id}: ${task.title}`);
        }
      }

      const scopeInclude = unique(
        options.scope
          ? parseCsv(options.scope).map((value) => value.toUpperCase())
          : interactive
            ? parseCsv(await ask("Scope include task IDs (comma-separated)", tasks.map((task) => task.id).join(","))).map((value) =>
                value.toUpperCase(),
              )
            : [],
      );

      const scopeExclude = unique(
        options.exclude
          ? parseCsv(options.exclude).map((value) => value.toUpperCase())
          : interactive
            ? parseCsv(await ask("Scope exclude task IDs (comma-separated)", "")).map((value) => value.toUpperCase())
            : [],
      );

      const knownTaskIds = new Set(tasks.map((task) => task.id));
      for (const id of scopeInclude) {
        if (!knownTaskIds.has(id)) {
          throw new Error(`Scope include task '${id}' does not exist.`);
        }
      }
      for (const id of scopeExclude) {
        if (!knownTaskIds.has(id)) {
          throw new Error(`Scope exclude task '${id}' does not exist.`);
        }
      }

      const existingIds = listDeliveryFiles(root).map((filePath) => path.basename(filePath).replace(/\.(yml|yaml|md)$/i, ""));
      const id =
        (options.id?.trim() ? normalizeEntityId("delivery", options.id) : undefined) ||
        generateConfiguredId(root, existingIds, {
          entityType: "delivery",
          title: name,
          name,
          fields: {
            status,
            ...dynamicFields,
          },
        });
      const existingDeliveries = listDeliveryFiles(root).map((filePath) => parseDeliveryFile(filePath).delivery);
      assertNoCaseInsensitiveNameConflict("delivery", existingDeliveries, id, name);
      const shortId = generateStableShortId(root, "delivery", id, deliveryShortIds(root));

      const payload: Delivery = {
        id,
        short_id: shortId,
        name,
        status: status as Delivery["status"],
        target_date: targetDate,
        started_date: null,
        delivered_date: null,
        budget: {
          engineering_hours: budgetHours,
          cost_usd: budgetCost,
        },
        capacity_profiles: capacityProfiles,
        scope: {
          include: scopeInclude,
          exclude: scopeExclude,
        },
      };

      const filePath = path.join(coop, "deliveries", `${id}.yml`);
      writeYamlFile(filePath, payload as unknown as Record<string, unknown>);
      console.log(`Created delivery: ${path.relative(root, filePath)}`);
    });
}

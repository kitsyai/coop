import fs from "node:fs";
import path from "node:path";

import {
  IndexManager,
  TaskPriority,
  TaskStatus,
  TaskType,
  parseFrontmatterContent,
  parseTaskFile,
  parseYamlContent,
  stringifyYamlContent,
  validateStructural,
  writeTask,
  type Task,
} from "@kitsy/coop-core";
import type { RefinementDraft, RefinementTaskProposal } from "@kitsy/coop-ai";

import { findTaskFileById, generateConfiguredId, listTaskFiles } from "./repo";
import { readStdinText } from "./stdin";

type DraftParseResult<T> = {
  value: T;
  warnings: string[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
  return entries.length > 0 ? entries : undefined;
}

function formatIgnoredFieldWarning(source: string, context: string, keys: string[]): string {
  if (keys.length === 0) {
    return "";
  }
  return `${source}: ignored unknown ${context} field(s): ${keys.sort((a, b) => a.localeCompare(b)).join(", ")}`;
}

function refinementDir(projectDir: string): string {
  const dir = path.join(projectDir, "tmp", "refinements");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function draftPath(projectDir: string, mode: "idea" | "task", sourceId: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(refinementDir(projectDir), `${mode}-${sourceId}-${stamp}.yml`);
}

export function assignCreateProposalIds(root: string, draft: RefinementDraft): RefinementDraft {
  const existingIds = listTaskFiles(root).map((filePath) => path.basename(filePath, ".md"));
  const createdIds: string[] = [];
  const proposals = draft.proposals.map((proposal) => {
    if (proposal.action !== "create") {
      return proposal;
    }
    const id =
      proposal.id?.trim()?.toUpperCase() ||
      generateConfiguredId(root, [...existingIds, ...createdIds], {
        entityType: "task",
        title: proposal.title,
        taskType: proposal.type,
        track: proposal.track,
        status: proposal.status,
        fields: {
          track: proposal.track,
          type: proposal.type,
        },
      });
    createdIds.push(id);
    return {
      ...proposal,
      id,
    };
  });

  return {
    ...draft,
    proposals,
  };
}

export function writeDraftFile(root: string, projectDir: string, draft: RefinementDraft, outputFile?: string): string {
  const filePath = outputFile?.trim() ? path.resolve(root, outputFile.trim()) : draftPath(projectDir, draft.mode, draft.source.id);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, stringifyYamlContent(draft as unknown as Record<string, unknown>), "utf8");
  return filePath;
}

export function printDraftSummary(root: string, draft: RefinementDraft, filePath: string): void {
  console.log(`[COOP] refinement draft created: ${path.relative(root, filePath)}`);
  console.log(`[COOP] source: ${draft.source.entity_type} ${draft.source.id}`);
  console.log(`[COOP] summary: ${draft.summary}`);
  for (const proposal of draft.proposals) {
    const target = proposal.action === "update" ? proposal.target_id : proposal.id;
    console.log(
      `- ${proposal.action.toUpperCase()} ${target ?? "(pending-id)"} | ${proposal.title} | ${proposal.type ?? "feature"} | ${proposal.priority ?? "p2"}`,
    );
  }
  console.log(`[COOP] apply with: coop apply draft --from-file ${path.relative(root, filePath)}`);
}

export function parseRefinementDraftInputWithWarnings(content: string, source: string): DraftParseResult<RefinementDraft> {
  const parsed = parseYamlContent<Record<string, unknown>>(content, source);
  if (parsed.kind !== "refinement_draft" || parsed.version !== 1) {
    throw new Error(`${source}: not a supported COOP refinement draft.`);
  }
  if (parsed.mode !== "idea" && parsed.mode !== "task") {
    throw new Error(`${source}: refinement draft mode must be 'idea' or 'task'.`);
  }
  const sourceRecord = isObject(parsed.source) ? parsed.source : {};
  const sourceId = typeof sourceRecord.id === "string" ? sourceRecord.id : "";
  const sourceTitle = typeof sourceRecord.title === "string" ? sourceRecord.title : sourceId;
  const proposalsRaw = Array.isArray(parsed.proposals) ? parsed.proposals : [];
  const warnings: string[] = [];
  const draftAllowedKeys = new Set(["kind", "version", "mode", "source", "summary", "generated_at", "proposals"]);
  const ignoredDraftKeys = Object.keys(parsed).filter((key) => !draftAllowedKeys.has(key));
  if (ignoredDraftKeys.length > 0) {
    warnings.push(formatIgnoredFieldWarning(source, "refinement draft", ignoredDraftKeys));
  }
  const sourceAllowedKeys = new Set(["id", "title"]);
  const ignoredSourceKeys = Object.keys(sourceRecord).filter((key) => !sourceAllowedKeys.has(key));
  if (ignoredSourceKeys.length > 0) {
    warnings.push(formatIgnoredFieldWarning(source, "refinement draft source", ignoredSourceKeys));
  }
  const proposalAllowedKeys = new Set([
    "action",
    "id",
    "target_id",
    "title",
    "type",
    "status",
    "track",
    "priority",
    "depends_on",
    "acceptance",
    "tests_required",
    "authority_refs",
    "derived_refs",
    "body",
  ]);
  const proposals = proposalsRaw.map((entry, index) => {
    if (!isObject(entry)) {
      throw new Error(`${source}: refinement draft proposal must be an object.`);
    }
    const action = entry.action === "update" ? "update" : entry.action === "create" ? "create" : null;
    if (!action) {
      throw new Error(`${source}: refinement draft proposal action must be create|update.`);
    }
    const title = typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : "";
    if (!title) {
      throw new Error(`${source}: refinement draft proposal title is required.`);
    }
    const ignoredProposalKeys = Object.keys(entry).filter((key) => !proposalAllowedKeys.has(key));
    if (ignoredProposalKeys.length > 0) {
      warnings.push(formatIgnoredFieldWarning(source, `refinement draft proposal ${index + 1}`, ignoredProposalKeys));
    }
    return {
      action,
      id: typeof entry.id === "string" ? entry.id.trim() || undefined : undefined,
      target_id: typeof entry.target_id === "string" ? entry.target_id.trim() || undefined : undefined,
      title,
      type:
        entry.type === "feature" || entry.type === "bug" || entry.type === "chore" || entry.type === "spike" || entry.type === "epic"
          ? entry.type
          : undefined,
      status:
        entry.status === "todo" ||
        entry.status === "blocked" ||
        entry.status === "in_progress" ||
        entry.status === "in_review" ||
        entry.status === "done" ||
        entry.status === "canceled"
          ? entry.status
          : undefined,
      track: typeof entry.track === "string" ? entry.track.trim() || undefined : undefined,
      priority:
        entry.priority === "p0" || entry.priority === "p1" || entry.priority === "p2" || entry.priority === "p3"
          ? entry.priority
          : undefined,
      depends_on: nonEmptyStrings(entry.depends_on),
      acceptance: nonEmptyStrings(entry.acceptance),
      tests_required: nonEmptyStrings(entry.tests_required),
      authority_refs: nonEmptyStrings(entry.authority_refs),
      derived_refs: nonEmptyStrings(entry.derived_refs),
      body: typeof entry.body === "string" ? entry.body : undefined,
    } satisfies RefinementTaskProposal;
  });

  if (proposals.length === 0) {
    throw new Error(`${source}: refinement draft has no proposals.`);
  }

  return {
    value: {
      kind: "refinement_draft",
      version: 1,
      mode: parsed.mode,
      source: {
        entity_type: parsed.mode,
        id: sourceId,
        title: sourceTitle,
      },
      summary: typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : `Refinement draft for ${sourceId}`,
      generated_at:
        typeof parsed.generated_at === "string" && parsed.generated_at.trim() ? parsed.generated_at.trim() : new Date().toISOString(),
      proposals,
    },
    warnings,
  };
}

export function parseRefinementDraftInput(content: string, source: string): RefinementDraft {
  return parseRefinementDraftInputWithWarnings(content, source).value;
}

function taskFromProposal(proposal: RefinementTaskProposal, fallbackDate: string): Task {
  return {
    id: proposal.id ?? proposal.target_id ?? "",
    title: proposal.title,
    type: proposal.type ?? "feature",
    status: proposal.status ?? "todo",
    created: fallbackDate,
    updated: fallbackDate,
    track: proposal.track ?? "unassigned",
    priority: proposal.priority ?? "p2",
    depends_on: proposal.depends_on ?? [],
    acceptance: proposal.acceptance ?? [],
    tests_required: proposal.tests_required ?? [],
    origin:
      proposal.authority_refs || proposal.derived_refs
        ? {
            authority_refs: proposal.authority_refs,
            derived_refs: proposal.derived_refs,
          }
        : undefined,
  };
}

function applyCreateProposal(projectDir: string, proposal: RefinementTaskProposal): string {
  const id = proposal.id?.trim()?.toUpperCase();
  if (!id) {
    throw new Error(`Create proposal '${proposal.title}' is missing id.`);
  }
  const filePath = path.join(projectDir, "tasks", `${id}.md`);
  if (fs.existsSync(filePath)) {
    throw new Error(`Task '${id}' already exists.`);
  }
  const task = taskFromProposal({ ...proposal, id }, new Date().toISOString().slice(0, 10));
  const issues = validateStructural(task, { filePath });
  if (issues.length > 0) {
    throw new Error(issues.map((issue) => issue.message).join(" | "));
  }
  writeTask(task, { body: proposal.body ?? "", filePath });
  return filePath;
}

function applyUpdateProposal(root: string, proposal: RefinementTaskProposal): string {
  const targetId = proposal.target_id?.trim();
  if (!targetId) {
    throw new Error(`Update proposal '${proposal.title}' is missing target_id.`);
  }
  const filePath = findTaskFileById(root, targetId);
  const parsed = parseTaskFile(filePath);
  const nextTask: Task = {
    ...parsed.task,
    title: proposal.title || parsed.task.title,
    type: proposal.type ?? parsed.task.type,
    status: proposal.status ?? parsed.task.status,
    updated: new Date().toISOString().slice(0, 10),
    track: proposal.track ?? parsed.task.track,
    priority: proposal.priority ?? parsed.task.priority,
    depends_on: proposal.depends_on ?? parsed.task.depends_on,
    acceptance: proposal.acceptance ?? parsed.task.acceptance,
    tests_required: proposal.tests_required ?? parsed.task.tests_required,
    origin:
      proposal.authority_refs || proposal.derived_refs
        ? {
            ...(parsed.task.origin ?? {}),
            authority_refs: proposal.authority_refs ?? parsed.task.origin?.authority_refs,
            derived_refs: proposal.derived_refs ?? parsed.task.origin?.derived_refs,
          }
        : parsed.task.origin,
  };
  const issues = validateStructural(nextTask, { filePath });
  if (issues.length > 0) {
    throw new Error(issues.map((issue) => issue.message).join(" | "));
  }
  writeTask(nextTask, {
    body: proposal.body ?? parsed.body,
    raw: parsed.raw,
    filePath,
  });
  return filePath;
}

export function applyRefinementDraft(root: string, projectDir: string, draft: RefinementDraft): string[] {
  const written: string[] = [];
  for (const proposal of draft.proposals) {
    if (proposal.action === "create") {
      written.push(applyCreateProposal(projectDir, proposal));
      continue;
    }
    written.push(applyUpdateProposal(root, proposal));
  }
  const manager = new IndexManager(projectDir);
  manager.build_full_index();
  return written;
}

export async function readDraftContent(root: string, options: { fromFile?: string; stdin?: boolean }): Promise<{ content: string; source: string }> {
  if (options.fromFile?.trim()) {
    const filePath = path.resolve(root, options.fromFile.trim());
    return { content: fs.readFileSync(filePath, "utf8"), source: filePath };
  }
  if (options.stdin) {
    return { content: await readStdinText(), source: "<stdin>" };
  }
  throw new Error("Provide --from-file <path> or --stdin.");
}

function parseTaskDraftObject(record: Record<string, unknown>, source: string): DraftParseResult<RefinementDraft> {
  const title = typeof record.title === "string" ? record.title.trim() : "";
  if (!title) {
    throw new Error(`${source}: task draft title is required.`);
  }
  const id = typeof record.id === "string" && record.id.trim() ? record.id.trim().toUpperCase() : undefined;
  const type =
    record.type === "feature" || record.type === "bug" || record.type === "chore" || record.type === "spike" || record.type === "epic"
      ? record.type
      : undefined;
  const status =
    record.status === "todo" ||
    record.status === "blocked" ||
    record.status === "in_progress" ||
    record.status === "in_review" ||
    record.status === "done" ||
    record.status === "canceled"
      ? record.status
      : undefined;
  const priority =
    record.priority === "p0" || record.priority === "p1" || record.priority === "p2" || record.priority === "p3"
      ? record.priority
      : undefined;
  const origin = isObject(record.origin) ? record.origin : {};
  const taskAllowedKeys = new Set([
    "id",
    "title",
    "type",
    "status",
    "track",
    "priority",
    "depends_on",
    "acceptance",
    "tests_required",
    "authority_refs",
    "derived_refs",
    "origin",
    "body",
  ]);
  const originAllowedKeys = new Set(["authority_refs", "derived_refs"]);
  const ignoredTaskKeys = Object.keys(record).filter((key) => !taskAllowedKeys.has(key));
  const ignoredOriginKeys = Object.keys(origin).filter((key) => !originAllowedKeys.has(key));
  const warnings: string[] = [];
  if (ignoredTaskKeys.length > 0) {
    warnings.push(formatIgnoredFieldWarning(source, "task draft", ignoredTaskKeys));
  }
  if (ignoredOriginKeys.length > 0) {
    warnings.push(formatIgnoredFieldWarning(source, "task draft origin", ignoredOriginKeys));
  }
  return {
    value: {
      kind: "refinement_draft",
      version: 1,
      mode: "task",
      source: {
        entity_type: "task",
        id: id ?? "draft-task",
        title,
      },
      summary: `Imported task draft for ${title}`,
      generated_at: new Date().toISOString(),
      proposals: [
        {
          action: "create",
          id,
          title,
          type,
          status,
          track: typeof record.track === "string" ? record.track.trim() || undefined : undefined,
          priority,
          depends_on: nonEmptyStrings(record.depends_on),
          acceptance: nonEmptyStrings(record.acceptance),
          tests_required: nonEmptyStrings(record.tests_required),
          authority_refs: nonEmptyStrings(record.authority_refs) ?? nonEmptyStrings(origin.authority_refs),
          derived_refs: nonEmptyStrings(record.derived_refs) ?? nonEmptyStrings(origin.derived_refs),
          body: typeof record.body === "string" ? record.body : undefined,
        },
      ],
    },
    warnings,
  };
}

export function parseTaskDraftOrRefinementWithWarnings(content: string, source: string): DraftParseResult<RefinementDraft> {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("---")) {
    const { frontmatter, body } = parseFrontmatterContent(content, source);
    const parsed = parseTaskDraftObject(frontmatter, source);
    parsed.value.proposals[0] = {
      ...parsed.value.proposals[0]!,
      body: body || parsed.value.proposals[0]?.body,
    };
    return parsed;
  }

  const parsed = parseYamlContent<Record<string, unknown>>(content, source);
  if (parsed.kind === "refinement_draft") {
    return parseRefinementDraftInputWithWarnings(content, source);
  }
  return parseTaskDraftObject(parsed, source);
}

export function parseTaskDraftOrRefinement(content: string, source: string): RefinementDraft {
  return parseTaskDraftOrRefinementWithWarnings(content, source).value;
}

export function ensureValidCreateOnlyDraft(draft: RefinementDraft, source: string): RefinementDraft {
  if (draft.proposals.some((proposal) => proposal.action !== "create")) {
    throw new Error(`${source}: create task ingestion only accepts create proposals. Use 'coop apply draft' for update drafts.`);
  }
  return draft;
}

import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import {
  IndexManager,
  parseIdeaFile,
  parseTaskFile,
  parseYamlContent,
  stringifyYamlContent,
  validateStructural,
  writeTask,
  type Task,
} from "@kitsy/coop-core";
import {
  create_provider_refinement_client,
  refine_idea_to_draft,
  refine_task_to_draft,
  type RefinementDraft,
  type RefinementTaskProposal,
} from "@kitsy/coop-ai";

import { resolveReference } from "../utils/aliases";
import { generateConfiguredId, listTaskFiles, readCoopConfig, resolveRepoRoot, ensureCoopInitialized } from "../utils/repo";
import { readStdinText } from "../utils/stdin";

type RefineOptions = {
  apply?: boolean;
  outputFile?: string;
  inputFile?: string;
  stdin?: boolean;
};

type ApplyDraftOptions = {
  fromFile?: string;
  stdin?: boolean;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resolveTaskFile(root: string, idOrAlias: string): string {
  const target = resolveReference(root, idOrAlias, "task");
  return path.join(root, ...target.file.split("/"));
}

function resolveIdeaFile(root: string, idOrAlias: string): string {
  const target = resolveReference(root, idOrAlias, "idea");
  return path.join(root, ...target.file.split("/"));
}

async function readSupplementalInput(root: string, options: RefineOptions): Promise<string> {
  if (options.inputFile?.trim()) {
    return fs.readFileSync(path.resolve(root, options.inputFile.trim()), "utf8");
  }
  if (options.stdin) {
    return readStdinText();
  }
  return "";
}

function extractRefFile(ref: string): string | null {
  const trimmed = ref.trim();
  if (!trimmed) return null;
  const [filePart] = trimmed.split("#", 1);
  return filePart?.trim() || null;
}

function loadAuthorityContext(root: string, refs: string[] | undefined): Array<{ ref: string; content: string }> {
  const out: Array<{ ref: string; content: string }> = [];
  for (const ref of refs ?? []) {
    const filePart = extractRefFile(ref);
    if (!filePart) continue;
    const fullPath = path.resolve(root, filePart);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;
    out.push({
      ref,
      content: fs.readFileSync(fullPath, "utf8"),
    });
  }
  return out;
}

function refinementDir(root: string): string {
  const dir = path.join(ensureCoopInitialized(root), "tmp", "refinements");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function draftPath(root: string, mode: "idea" | "task", sourceId: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(refinementDir(root), `${mode}-${sourceId}-${stamp}.yml`);
}

function assignIdeaProposalIds(root: string, draft: RefinementDraft): RefinementDraft {
  if (draft.mode !== "idea") {
    return draft;
  }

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

function writeDraftFile(root: string, draft: RefinementDraft, outputFile?: string): string {
  const filePath = outputFile?.trim() ? path.resolve(root, outputFile.trim()) : draftPath(root, draft.mode, draft.source.id);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, stringifyYamlContent(draft as unknown as Record<string, unknown>), "utf8");
  return filePath;
}

function printDraftSummary(root: string, draft: RefinementDraft, filePath: string): void {
  console.log(`[COOP] refinement draft created: ${path.relative(root, filePath)}`);
  console.log(`[COOP] source: ${draft.source.entity_type} ${draft.source.id}`);
  console.log(`[COOP] summary: ${draft.summary}`);
  for (const proposal of draft.proposals) {
    const target = proposal.action === "update" ? proposal.target_id : proposal.id;
    console.log(
      `- ${proposal.action.toUpperCase()} ${target ?? "(pending-id)"} | ${proposal.title} | ${proposal.type ?? "feature"} | ${proposal.priority ?? "p2"}`,
    );
  }
  console.log("[COOP] apply with: coop apply draft --from-file " + path.relative(root, filePath));
}

function parseRefinementDraftInput(content: string, source: string): RefinementDraft {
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
  const proposals = proposalsRaw.map((entry) => {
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
      priority: entry.priority === "p0" || entry.priority === "p1" || entry.priority === "p2" || entry.priority === "p3" ? entry.priority : undefined,
      depends_on: Array.isArray(entry.depends_on) ? entry.depends_on.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : undefined,
      acceptance: Array.isArray(entry.acceptance) ? entry.acceptance.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : undefined,
      tests_required: Array.isArray(entry.tests_required) ? entry.tests_required.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : undefined,
      authority_refs: Array.isArray(entry.authority_refs) ? entry.authority_refs.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : undefined,
      derived_refs: Array.isArray(entry.derived_refs) ? entry.derived_refs.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : undefined,
      body: typeof entry.body === "string" ? entry.body : undefined,
    } satisfies RefinementTaskProposal;
  });

  if (proposals.length === 0) {
    throw new Error(`${source}: refinement draft has no proposals.`);
  }

  return {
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
  };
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

function applyCreateProposal(root: string, proposal: RefinementTaskProposal): string {
  const projectDir = ensureCoopInitialized(root);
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
  const filePath = resolveTaskFile(root, targetId);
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

export function applyRefinementDraft(root: string, draft: RefinementDraft): string[] {
  const written: string[] = [];
  for (const proposal of draft.proposals) {
    if (proposal.action === "create") {
      written.push(applyCreateProposal(root, proposal));
      continue;
    }
    written.push(applyUpdateProposal(root, proposal));
  }
  const manager = new IndexManager(ensureCoopInitialized(root));
  manager.build_full_index();
  return written;
}

async function readDraftContent(root: string, options: ApplyDraftOptions): Promise<{ content: string; source: string }> {
  if (options.fromFile?.trim()) {
    const filePath = path.resolve(root, options.fromFile.trim());
    return { content: fs.readFileSync(filePath, "utf8"), source: filePath };
  }
  if (options.stdin) {
    return { content: await readStdinText(), source: "<stdin>" };
  }
  throw new Error("Provide --from-file <path> or --stdin.");
}

export function registerRefineCommand(program: Command): void {
  const refine = program.command("refine").description("Refine ideas and tasks into COOP drafts");

  refine
    .command("idea")
    .description("Refine an idea into proposed tasks")
    .argument("<id>", "Idea ID or alias")
    .option("--apply", "Apply the generated draft immediately")
    .option("--output-file <path>", "Write the draft to a specific file")
    .option("--input-file <path>", "Supplemental planning brief")
    .option("--stdin", "Read supplemental planning brief from stdin")
    .action(async (id: string, options: RefineOptions) => {
      const root = resolveRepoRoot();
      const ideaFile = resolveIdeaFile(root, id);
      const parsed = parseIdeaFile(ideaFile);
      const supplemental = await readSupplementalInput(root, options);
      const client = create_provider_refinement_client(readCoopConfig(root).raw);
      const refined = await refine_idea_to_draft(
        {
          idea_id: parsed.idea.id,
          title: parsed.idea.title,
          body: parsed.body,
          supplemental_context: supplemental,
        },
        client,
      );
      const draft = assignIdeaProposalIds(root, refined);
      const filePath = writeDraftFile(root, draft, options.outputFile);
      printDraftSummary(root, draft, filePath);
      if (options.apply) {
        const written = applyRefinementDraft(root, draft);
        console.log(`[COOP] applied refinement draft: ${written.length} task file(s) updated`);
      }
    });

  refine
    .command("task")
    .description("Refine a task into an execution-ready update draft")
    .argument("<id>", "Task ID or alias")
    .option("--apply", "Apply the generated draft immediately")
    .option("--output-file <path>", "Write the draft to a specific file")
    .option("--input-file <path>", "Supplemental planning brief")
    .option("--stdin", "Read supplemental planning brief from stdin")
    .action(async (id: string, options: RefineOptions) => {
      const root = resolveRepoRoot();
      const taskFile = resolveTaskFile(root, id);
      const parsed = parseTaskFile(taskFile);
      const supplemental = await readSupplementalInput(root, options);
      const client = create_provider_refinement_client(readCoopConfig(root).raw);
      const draft = await refine_task_to_draft(
        {
          task: parsed.task,
          body: parsed.body,
          supplemental_context: supplemental,
          authority_context: loadAuthorityContext(root, parsed.task.origin?.authority_refs),
        },
        client,
      );
      const filePath = writeDraftFile(root, draft, options.outputFile);
      printDraftSummary(root, draft, filePath);
      if (options.apply) {
        const written = applyRefinementDraft(root, draft);
        console.log(`[COOP] applied refinement draft: ${written.length} task file(s) updated`);
      }
    });

  const apply = program.command("apply").description("Apply COOP draft artifacts");
  apply
    .command("draft")
    .description("Apply a refinement draft from file or stdin")
    .option("--from-file <path>", "Read draft YAML/JSON from file")
    .option("--stdin", "Read draft YAML/JSON from stdin")
    .action(async (options: ApplyDraftOptions) => {
      const root = resolveRepoRoot();
      const draftInput = await readDraftContent(root, options);
      const draft = parseRefinementDraftInput(draftInput.content, draftInput.source);
      const written = applyRefinementDraft(root, draft);
      console.log(`[COOP] applied draft from ${draftInput.source}: ${written.length} task file(s) updated`);
      for (const filePath of written) {
        console.log(`- ${path.relative(root, filePath)}`);
      }
    });
}

import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import { parseIdeaFile, parseTaskFile } from "@kitsy/coop-core";
import { create_provider_refinement_client, refine_idea_to_draft, refine_task_to_draft } from "@kitsy/coop-ai";

import { resolveReference } from "../utils/aliases";
import { ensureCoopInitialized, readCoopConfig, resolveRepoRoot } from "../utils/repo";
import {
  applyRefinementDraft,
  assignCreateProposalIds,
  parseRefinementDraftInputWithWarnings,
  printDraftSummary,
  readDraftContent,
  writeDraftFile,
} from "../utils/refinement-drafts";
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
      const projectDir = ensureCoopInitialized(root);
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
      const draft = assignCreateProposalIds(root, refined);
      const filePath = writeDraftFile(root, projectDir, draft, options.outputFile);
      printDraftSummary(root, draft, filePath);
      if (options.apply) {
        const written = applyRefinementDraft(root, projectDir, draft);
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
      const projectDir = ensureCoopInitialized(root);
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
      const filePath = writeDraftFile(root, projectDir, draft, options.outputFile);
      printDraftSummary(root, draft, filePath);
      if (options.apply) {
        const written = applyRefinementDraft(root, projectDir, draft);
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
      const projectDir = ensureCoopInitialized(root);
      const draftInput = await readDraftContent(root, options);
      const parsedDraft = parseRefinementDraftInputWithWarnings(draftInput.content, draftInput.source);
      for (const warning of parsedDraft.warnings) {
        console.warn(`[COOP][warn] ${warning}`);
      }
      const draft = parsedDraft.value;
      const written = applyRefinementDraft(root, projectDir, draft);
      console.log(`[COOP] applied draft from ${draftInput.source}: ${written.length} task file(s) updated`);
      for (const filePath of written) {
        console.log(`- ${path.relative(root, filePath)}`);
      }
    });
}

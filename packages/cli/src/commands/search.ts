import type { Command } from "commander";

import { load_graph, parseDeliveryFile, parseIdeaFile, parseTaskFile, type Delivery, type Idea, type Task } from "@kitsy/coop-core";

import { coopDir, listDeliveryFiles, listIdeaFiles, listTaskFiles, resolveRepoRoot } from "../utils/repo";

type SearchKind = "task" | "idea" | "delivery" | "all";

type SearchOptions = {
  kind?: SearchKind;
  track?: string;
  delivery?: string;
  version?: string;
  status?: string;
  limit?: string;
  open?: boolean;
};

type SearchRow = {
  kind: "task" | "idea" | "delivery";
  id: string;
  title: string;
  status: string;
  extra?: string;
};

function haystackForTask(task: Task): string {
  return [
    task.id,
    task.title,
    ...(task.aliases ?? []),
    ...(task.tags ?? []),
    ...(task.acceptance ?? []),
    ...(task.tests_required ?? []),
    ...(task.fix_versions ?? []),
    ...(task.released_in ?? []),
    ...(task.delivery_tracks ?? []),
    ...(task.origin?.authority_refs ?? []),
    ...(task.origin?.derived_refs ?? []),
    ...(task.comments?.map((entry) => entry.body) ?? []),
  ]
    .join("\n")
    .toLowerCase();
}

function haystackForIdea(idea: Idea, body: string): string {
  return [idea.id, idea.title, ...(idea.aliases ?? []), ...idea.tags, ...idea.linked_tasks, body].join("\n").toLowerCase();
}

function haystackForDelivery(delivery: Delivery, body: string): string {
  return [
    delivery.id,
    delivery.name,
    delivery.status,
    ...(delivery.scope.include ?? []),
    ...(delivery.scope.exclude ?? []),
    ...(delivery.capacity_profiles ?? []),
    body,
  ]
    .join("\n")
    .toLowerCase();
}

function includesQuery(haystack: string, query: string): boolean {
  return haystack.includes(query.toLowerCase());
}

export function registerSearchCommand(program: Command): void {
  program
    .command("search")
    .description("Deterministic text search across tasks, ideas, and deliveries")
    .argument("<query>", "Search text")
    .option("--kind <kind>", "task|idea|delivery|all", "all")
    .option("--track <id>", "Filter tasks by home/contributing track")
    .option("--delivery <id>", "Filter tasks by delivery")
    .option("--version <id>", "Filter tasks by fix/released version")
    .option("--status <status>", "Filter by item status")
    .option("--limit <n>", "Maximum result count", "20")
    .option("--open", "Require exactly one match and print only that resolved summary row")
    .action((query: string, options: SearchOptions) => {
      const root = resolveRepoRoot();
      const graph = load_graph(coopDir(root));
      const deliveryScope = options.delivery
        ? new Set(graph.deliveries.get(options.delivery)?.scope.include ?? [])
        : null;
      const limit = Number(options.limit ?? "20");
      const rows: SearchRow[] = [];

      if (options.kind === "all" || options.kind === "task" || !options.kind) {
        for (const filePath of listTaskFiles(root)) {
          const parsed = parseTaskFile(filePath);
          const task = parsed.task;
          if (options.status && task.status !== options.status) continue;
          if (
            options.track &&
            task.track !== options.track &&
            !(task.delivery_tracks ?? []).includes(options.track)
          ) {
            continue;
          }
          if (options.delivery && task.delivery !== options.delivery && !deliveryScope?.has(task.id)) continue;
          if (
            options.version &&
            !(task.fix_versions ?? []).includes(options.version) &&
            !(task.released_in ?? []).includes(options.version)
          ) {
            continue;
          }
          if (!includesQuery(`${haystackForTask(task)}\n${parsed.body}`, query)) continue;
          rows.push({
            kind: "task",
            id: task.id,
            title: task.title,
            status: task.status,
            extra: task.track ?? "-",
          });
        }
      }

      if (options.kind === "all" || options.kind === "idea") {
        for (const filePath of listIdeaFiles(root)) {
          const parsed = parseIdeaFile(filePath);
          if (options.status && parsed.idea.status !== options.status) continue;
          if (!includesQuery(haystackForIdea(parsed.idea, parsed.body), query)) continue;
          rows.push({
            kind: "idea",
            id: parsed.idea.id,
            title: parsed.idea.title,
            status: parsed.idea.status,
          });
        }
      }

      if (options.kind === "all" || options.kind === "delivery") {
        for (const filePath of listDeliveryFiles(root)) {
          const parsed = parseDeliveryFile(filePath);
          if (options.status && parsed.delivery.status !== options.status) continue;
          if (!includesQuery(haystackForDelivery(parsed.delivery, parsed.body), query)) continue;
          rows.push({
            kind: "delivery",
            id: parsed.delivery.id,
            title: parsed.delivery.name,
            status: parsed.delivery.status,
            extra: parsed.delivery.target_date ?? "-",
          });
        }
      }

      rows.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
      if (options.open) {
        if (rows.length === 0) {
          console.log("No matches found.");
          return;
        }
        if (rows.length !== 1) {
          throw new Error(`--open requires exactly one match, found ${rows.length}. Narrow the query or add filters.`);
        }
      }
      for (const row of rows.slice(0, Number.isFinite(limit) && limit > 0 ? limit : 20)) {
        const suffix = row.extra ? ` | ${row.extra}` : "";
        console.log(`${row.kind}\t${row.id}\t${row.status}\t${row.title}${suffix}`);
        if (options.open) {
          break;
        }
      }
      if (rows.length === 0) {
        console.log("No matches found.");
      }
    });
}

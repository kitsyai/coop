import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import {
  createItem,
  deleteItem,
  ensureCoopLayout,
  findRepoRoot,
  completeItem,
  getItemById,
  loadState,
  queryItems,
  renderAgentPrompt,
  updateItem,
  validateRepo,
  ITEM_STATUSES,
  ITEM_TYPES,
  type BacklogItem,
  type ItemStatus,
  type ItemType,
} from "@kitsy/coop";

type LegacyFormat = "text" | "json" | "md";

type ListOptions = {
  status?: string;
  owner?: string;
  label?: string;
  type?: string;
  search?: string;
  includeSubtasks?: boolean;
  json?: boolean;
  md?: boolean;
};

type BacklogAddOptions = {
  type?: string;
  title?: string;
  status?: string;
  owner?: string;
  priority?: string;
  labels?: string;
  points?: number;
  body?: string;
  id?: string;
  parentId?: string;
};

type BacklogUpdateOptions = {
  status?: string;
  owner?: string;
  priority?: string;
  labels?: string;
  points?: number;
  title?: string;
  body?: string;
};

type CompletionSummary = {
  doneUnits: number;
  totalUnits: number;
  percentage: number;
};

type RenderRow = {
  item: BacklogItem;
  depth: number;
  completion: CompletionSummary;
};

type LegacyAction = "report" | "list" | "view" | "complete" | "subtask" | "prompt";
type LegacySubtaskAction = "add" | "mark" | "unmark" | "remove";

type LegacyArgs = {
  action: LegacyAction;
  format: LegacyFormat;
  pattern?: string;
  id?: string;
  includeSubtasks?: boolean;
  status?: string;
  owner?: string;
  label?: string;
  type?: string;
  search?: string;
  subtask?: {
    action: LegacySubtaskAction;
    id?: string;
    parentId?: string;
    title?: string;
    explicitId?: string;
  };
};

const DEFAULT_PRIORITY = "p2";

function parseCsv(value = ""): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function idKey(value: string): string {
  return value.trim().toUpperCase();
}

function sortPriorityValue(priority?: string): number {
  const value = (priority || DEFAULT_PRIORITY).toLowerCase();
  if (value === "p0") return 0;
  if (value === "p1") return 1;
  if (value === "p2") return 2;
  if (value === "p3") return 3;
  if (value === "p4") return 4;
  return 99;
}

function compareItems(a: BacklogItem, b: BacklogItem): number {
  const priority = sortPriorityValue(a.priority) - sortPriorityValue(b.priority);
  if (priority !== 0) return priority;
  if (a.type !== b.type) return a.type.localeCompare(b.type);
  return a.id.localeCompare(b.id);
}

function resolveRoot(requireLayout = true): string {
  const root = findRepoRoot();
  if (!root) throw new Error("coop must be run inside a heypkv repository.");
  const hasCoop = fs.existsSync(path.join(root, ".coop", "config.yml"));
  if (requireLayout && !hasCoop) {
    throw new Error("Missing .coop/config.yml. Run: coop init");
  }
  return root;
}

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toPattern(pattern?: string): RegExp {
  const raw = (pattern || "*").trim();
  const wildcard = raw.includes("*") ? raw : `*${raw}*`;
  const regex = wildcard.split("*").map(escapeForRegex).join(".*");
  return new RegExp(`^${regex}$`, "i");
}

function formatTable(headers: string[], rows: string[][]): string {
  const table = [headers, ...rows];
  const widths: number[] = [];
  for (let col = 0; col < headers.length; col += 1) {
    let width = headers[col].length;
    for (const row of table) {
      const value = row[col] ?? "";
      if (value.length > width) width = value.length;
    }
    widths.push(width + 2);
  }

  const line = (cells: string[]): string => {
    const out: string[] = [];
    for (let i = 0; i < cells.length; i += 1) {
      out.push((cells[i] ?? "").padEnd(widths[i]));
    }
    return out.join("").trimEnd();
  };

  return table.map(line).join("\n");
}

function outputText(text: string, format: "text" | "json" | "md"): string {
  if (format === "md") return ["```text", text, "```"].join("\n");
  return text;
}

function getFormat(options: ListOptions): "text" | "json" | "md" {
  if (options.md) return "md";
  if (options.json) return "json";
  return "text";
}

function buildChildrenIndex(items: BacklogItem[]): Map<string, BacklogItem[]> {
  const children = new Map<string, BacklogItem[]>();
  for (const item of items) {
    const parent = item.parent_id ? idKey(item.parent_id) : "";
    if (!parent) continue;
    const next = children.get(parent) ?? [];
    next.push(item);
    children.set(parent, next);
  }
  for (const [, values] of children.entries()) {
    values.sort((a, b) => a.id.localeCompare(b.id));
  }
  return children;
}

function completionById(
  itemId: string,
  itemsById: Map<string, BacklogItem>,
  children: Map<string, BacklogItem[]>,
  memo: Map<string, CompletionSummary>,
  stack: Set<string>,
): CompletionSummary {
  const existing = memo.get(itemId);
  if (existing) return existing;
  if (stack.has(itemId)) {
    return { doneUnits: 0, totalUnits: 1, percentage: 0 };
  }

  const item = itemsById.get(itemId);
  if (!item) {
    return { doneUnits: 0, totalUnits: 1, percentage: 0 };
  }

  const directChildren = children.get(itemId) ?? [];
  if (!directChildren.length) {
    const summary = {
      doneUnits: item.status === "done" ? 1 : 0,
      totalUnits: 1,
      percentage: item.status === "done" ? 100 : 0,
    };
    memo.set(itemId, summary);
    return summary;
  }

  stack.add(itemId);
  let doneUnits = 0;
  let totalUnits = 0;
  for (const child of directChildren) {
    const childSummary = completionById(child.id, itemsById, children, memo, stack);
    doneUnits += childSummary.doneUnits;
    totalUnits += childSummary.totalUnits;
  }
  stack.delete(itemId);

  if (totalUnits === 0) totalUnits = 1;
  const summary = {
    doneUnits,
    totalUnits,
    percentage: Math.round((doneUnits / totalUnits) * 100),
  };
  memo.set(itemId, summary);
  return summary;
}

function buildRenderableRows(
  filtered: BacklogItem[],
  allItems: BacklogItem[],
  options: {
    includeSubtasks: boolean;
    onlyTopLevel: boolean;
  },
): RenderRow[] {
  const children = buildChildrenIndex(allItems);
  const byId = new Map<string, BacklogItem>(allItems.map((item) => [idKey(item.id), item]));
  const selected = new Set<string>(filtered.map((item) => idKey(item.id)));
  const memo = new Map<string, CompletionSummary>();
  const completionStack = new Set<string>();
  const result: RenderRow[] = [];
  const visited = new Set<string>();

  const pushItem = (item: BacklogItem, depth: number) => {
    const key = idKey(item.id);
    if (visited.has(key)) return;
    if (!selected.has(key)) return;
    const completion = completionById(key, byId, children, memo, completionStack);
    visited.add(key);
    result.push({ item, depth, completion });

    if (!options.includeSubtasks) return;
    const childItems = children.get(key) ?? [];
    for (const child of childItems) {
      pushItem(child, depth + 1);
    }
  };

  const roots = options.onlyTopLevel
    ? filtered.filter((item) => !item.parent_id)
    : filtered;

  if (roots.length) {
    const sortedRoots = [...roots].sort(compareItems);
    for (const root of sortedRoots) pushItem(root, 0);
  }

  if (!result.length) {
    const allSorted = [...filtered].sort(compareItems);
    for (const item of allSorted) pushItem(item, 0);
  }

  return result;
}

function runList(rootDir: string, options: ListOptions, onlyTopLevel = false): void {
  const outputFormat = getFormat(options);
  const state = loadState(rootDir);
  const items = queryItems(state, {
    status: options.status,
    owner: options.owner,
    label: options.label,
    type: options.type?.toLowerCase(),
    search: options.search,
  });
  const rows = buildRenderableRows(items, state.items, {
    includeSubtasks: Boolean(options.includeSubtasks),
    onlyTopLevel,
  });

  const sorted = [...rows].sort((a, b) => {
    const p = a.depth - b.depth;
    if (p !== 0) return p;
    return compareItems(a.item, b.item);
  });

  if (outputFormat === "json") {
    const payload = sorted.map((entry) => ({
      id: entry.item.id,
      type: entry.item.type,
      status: entry.item.status,
      title: entry.item.title,
      priority: entry.item.priority || DEFAULT_PRIORITY,
      owner: entry.item.owner || null,
      labels: entry.item.labels || [],
      progress: entry.completion.percentage,
      doneUnits: entry.completion.doneUnits,
      totalUnits: entry.completion.totalUnits,
      depth: entry.depth,
      parentId: entry.item.parent_id || null,
    }));
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (!sorted.length) {
    console.log("No items found.");
    return;
  }

  const data = sorted.map((entry) => {
    const depth = entry.depth;
    const prefix = depth > 0 ? `${"  ".repeat(depth)}? ` : "";
    return [
      entry.item.id,
      entry.item.type,
      entry.item.status,
      entry.item.priority || DEFAULT_PRIORITY,
      `${entry.completion.percentage}% (${entry.completion.doneUnits}/${entry.completion.totalUnits})`,
      entry.item.owner || "-",
      (entry.item.labels || []).join(", "),
      `${prefix}${entry.item.title}`,
    ];
  });

  const output = formatTable(["ID", "Type", "Status", "Priority", "Progress", "Owner", "Labels", "Title"], data);
  console.log(outputText(`${output}\n\nTotal: ${sorted.length}`, outputFormat));
}

function runReport(rootDir: string, options: ListOptions): void {
  const outputFormat = getFormat(options);
  const state = loadState(rootDir);
  const stateItems = queryItems(state, {
    status: options.status,
    owner: options.owner,
    label: options.label,
    type: options.type?.toLowerCase(),
    search: options.search,
  });
  const rows = buildRenderableRows(stateItems, state.items, {
    includeSubtasks: Boolean(options.includeSubtasks),
    onlyTopLevel: true,
  });

  const grouped = new Map<string, RenderRow[]>();
  const orderedPriorities = ["p0", "p1", "p2", "p3", "p4", "p5", "p9"];
  for (const row of rows) {
    const priority = (row.item.priority || DEFAULT_PRIORITY).toLowerCase();
    const bucket = grouped.get(priority) ?? [];
    bucket.push(row);
    grouped.set(priority, bucket);
  }

  const payload: Array<{
    priority: string;
    rows: RenderRow[];
    open: number;
    done: number;
    totalProgress: number;
  }> = [];

  for (const priority of orderedPriorities) {
    const bucket = grouped.get(priority) || [];
    if (!bucket.length) continue;
    bucket.sort((a, b) => {
      const t = a.depth - b.depth;
      if (t !== 0) return t;
      return compareItems(a.item, b.item);
    });
    let open = 0;
    let done = 0;
    let doneUnits = 0;
    let totalUnits = 0;
    for (const row of bucket) {
      if (row.item.status === "done") done += 1;
      else open += 1;
      doneUnits += row.completion.doneUnits;
      totalUnits += row.completion.totalUnits;
    }
    const totalProgress = totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0;
    payload.push({ priority, rows: bucket, open, done, totalProgress });
  }

  if (outputFormat === "json") {
    const output = payload.map((group) => ({
      priority: group.priority,
      open: group.open,
      done: group.done,
      totalProgress: group.totalProgress,
      items: group.rows.map((row) => ({
        id: row.item.id,
        type: row.item.type,
        status: row.item.status,
        title: row.item.title,
        owner: row.item.owner || null,
        priority: row.item.priority || DEFAULT_PRIORITY,
        progress: row.completion.percentage,
        doneUnits: row.completion.doneUnits,
        totalUnits: row.completion.totalUnits,
        depth: row.depth,
        parentId: row.item.parent_id || null,
      })),
    }));
    console.log(JSON.stringify(output, null, 2));
    return;
  }

  if (!payload.length) {
    console.log("No items found.");
    return;
  }

  for (const group of payload) {
    let groupDoneUnits = 0;
    let groupTotalUnits = 0;
    for (const row of group.rows) {
      groupDoneUnits += row.completion.doneUnits;
      groupTotalUnits += row.completion.totalUnits;
    }
    const progress = groupTotalUnits ? Math.round((groupDoneUnits / groupTotalUnits) * 100) : 0;
    const header = `${group.priority.toUpperCase()} — items=${group.rows.length}, open=${group.open}, done=${group.done}, progress=${progress}%`;
    const tableRows = group.rows.map((row) => [
      row.item.id,
      row.item.type,
      row.item.status,
      `${row.completion.percentage}%`,
      row.item.owner || "-",
      `${"  ".repeat(row.depth)}${row.item.title}`,
    ]);
    console.log(header);
    console.log(outputText(formatTable(["ID", "Type", "Status", "Progress", "Owner", "Title"], tableRows), outputFormat));
    console.log("");
  }
}

function runView(rootDir: string, idOrQuery: string, includeSubtasks: boolean): void {
  const state = loadState(rootDir);
  const item = getItemById(state, idOrQuery);
  if (!item) throw new Error(`Item not found: ${idOrQuery}`);

  const match: BacklogItem[] = [item];
  if (includeSubtasks) {
    const queue = [idKey(item.id)];
    while (queue.length > 0) {
      const id = queue.shift();
      if (!id) continue;
      const children = state.items.filter((entry) => entry.parent_id && idKey(entry.parent_id) === id);
      for (const child of children) {
        if (match.some((entry) => idKey(entry.id) === idKey(child.id))) continue;
        match.push(child);
        queue.push(idKey(child.id));
      }
    }
  }

  const rows = buildRenderableRows(match, state.items, {
    includeSubtasks: false,
    onlyTopLevel: false,
  });
  const completion = rows.find((entry) => idKey(entry.item.id) === idKey(item.id))?.completion ?? {
    doneUnits: item.status === "done" ? 1 : 0,
    totalUnits: 1,
    percentage: item.status === "done" ? 100 : 0,
  };

  const children = rows.filter((entry) => entry.item.parent_id && idKey(entry.item.parent_id) === idKey(item.id));

  const lines = [
    `ID: ${item.id}`,
    `Type: ${item.type}`,
    `Status: ${item.status}`,
    `Priority: ${item.priority || DEFAULT_PRIORITY}`,
    `Owner: ${item.owner || "-"}`,
    `Progress: ${completion.percentage}% (${completion.doneUnits}/${completion.totalUnits})`,
    `Labels: ${(item.labels || []).join(", ") || "-"}`,
    `Updated: ${item.updated}`,
    "",
    "Body:",
    item.body.trim() || "-",
  ];
  if (includeSubtasks && children.length > 0) {
    lines.push("");
    lines.push("Subtasks:");
    for (const child of children) {
      lines.push(
        `- ${child.item.id} (${child.item.status}) ${child.item.title} · ${child.completion.percentage}%`,
      );
    }
  }
  console.log(lines.filter(Boolean).join("\n"));
}

function runSubtaskRoot(rootDir: string, args: LegacyArgs): void {
  const state = loadState(rootDir);
  const subtask = args.subtask;
  const action = subtask?.action;
  if (!action) throw new Error("Subtask action missing.");

  if (action === "add") {
    const parentId = subtask.parentId?.trim();
    if (!parentId) throw new Error("Subtask add requires a parent id.");
    const title = subtask.title?.trim();
    if (!title) throw new Error("Subtask add requires a title.");
    const parent = getItemById(state, parentId);
    if (!parent) throw new Error(`Parent not found: ${parentId}`);

    const parentKey = idKey(parentId);
    const childItems = state.items.filter((item) => item.parent_id && idKey(item.parent_id) === parentKey);
    let explicitId = subtask.explicitId?.trim();
    if (!explicitId) {
      let max = 0;
      for (const child of childItems) {
        const match = new RegExp(`^${escapeForRegex(parentId)}\\.(\\d+)$`).exec(child.id);
        if (!match) continue;
        const next = Number(match[1]);
        if (Number.isInteger(next) && next > max) max = next;
      }
      explicitId = `${parentId}.${max + 1}`;
    }

    const created = createItem(rootDir, {
      id: explicitId,
      type: parent.type,
      title,
      status: "todo",
      priority: parent.priority,
      owner: parent.owner,
      labels: parent.labels,
      body: `Parent: ${parent.id}\n`,
      parent_id: parentId,
    });
    console.log(`Created subtask: ${created.id}`);
    return;
  }

    const targetId = subtask.id?.trim();
    if (!targetId) throw new Error(`Subtask ${action} requires an item id.`);
  const target = getItemById(state, targetId);
  if (!target) throw new Error(`Subtask not found: ${targetId}`);
  if (!target.parent_id) {
    throw new Error(`${target.id} is not a subtask. Subtask operations require parent_id.`);
  }

  if (action === "remove") {
    const item = deleteItem(rootDir, targetId);
    console.log(`Removed: ${item.id}`);
    return;
  }

  const status: ItemStatus = action === "mark" ? "done" : "todo";
  const updated = updateItem(rootDir, targetId, { status });
  console.log(`Updated: ${updated.id} -> ${updated.status}`);
}

function nextSubtaskId(items: BacklogItem[], parentId: string): string {
  let max = 0;
  for (const item of items) {
    const match = new RegExp(`^${escapeForRegex(parentId)}\\.(\\d+)$`).exec(item.id);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isInteger(value) && value > max) max = value;
  }
  return `${parentId}.${max + 1}`;
}

function parseLegacyArgs(argv: string[]): LegacyArgs {
  const args: LegacyArgs = {
    action: "report",
    format: "text",
    includeSubtasks: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.action = "report";
    } else if (token === "--report") {
      args.action = "report";
    } else if (token === "--list") {
      args.action = "list";
      args.pattern = argv[i + 1] ? argv[++i] : "*";
    } else if (token === "--view") {
      args.action = "view";
      args.id = argv[i + 1] ? String(argv[++i]) : "";
    } else if (token === "--complete") {
      args.action = "complete";
      args.id = argv[i + 1] ? String(argv[++i]) : "";
    } else if (token === "--status" && argv[i + 1]) {
      args.status = String(argv[++i]);
    } else if (token === "--owner" && argv[i + 1]) {
      args.owner = String(argv[++i]);
    } else if (token === "--label" && argv[i + 1]) {
      args.label = String(argv[++i]);
    } else if (token === "--type" && argv[i + 1]) {
      args.type = String(argv[++i]);
    } else if (token === "--search" && argv[i + 1]) {
      args.search = String(argv[++i]);
    } else if (token === "--subtask") {
      args.action = "subtask";
      const action = (argv[i + 1] || "").toLowerCase() as LegacySubtaskAction;
      if (!action) throw new Error("Missing subtask action.");
      const entry = { action, id: "", parentId: "", title: "", explicitId: "" };
      if (!["add", "mark", "unmark", "remove"].includes(action)) {
        throw new Error(`Unknown subtask action "${action}"`);
      }
      if (action === "add") {
        entry.parentId = String(argv[i + 2] ?? "").trim();
        entry.title = String(argv[i + 3] ?? "").trim();
        i += 3;
        if (argv[i + 1] === "--id") {
          entry.explicitId = String(argv[i + 2] ?? "").trim();
          i += 2;
        }
      } else {
        entry.id = String(argv[i + 2] ?? "").trim();
        i += 2;
        if (argv[i + 1] === "--id") {
          entry.id = String(argv[i + 2] ?? "").trim();
          i += 2;
        }
      }
      args.subtask = entry;
    } else if (token === "--include-subtasks") {
      args.includeSubtasks = true;
    } else if (token === "--json") {
      args.format = "json";
    } else if (token === "--md") {
      args.format = "md";
    } else if (token === "--prompt") {
      args.action = "prompt";
      const mode = (argv[i + 1] || "").toLowerCase();
      if (mode === "render") {
        args.id = argv[i + 2] ? String(argv[i + 2]) : "";
        i += 2;
      } else {
        args.id = argv[i + 1] ? String(argv[i + 1]) : "";
        if (args.id) i += 1;
      }
    } else if (token.startsWith("--")) {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  return args;
}

function runLegacy(argv: string[]): void {
  const args = parseLegacyArgs(argv);

  const root = resolveRoot();
  const state = loadState(root);
  const filtered = queryItems(state, {
    status: args.status,
    owner: args.owner,
    label: args.label,
    type: args.type,
    search: args.search || args.pattern || args.id,
  });

  switch (args.action) {
    case "report": {
      if (args.format === "json") {
        const payload = filtered.map((item) => {
          const rows = buildRenderableRows([item], state.items, { includeSubtasks: false, onlyTopLevel: true });
          const row = rows[0];
          return {
            id: item.id,
            type: item.type,
            status: item.status,
            title: item.title,
            priority: item.priority || DEFAULT_PRIORITY,
            owner: item.owner || null,
            progress: row?.completion.percentage ?? 0,
            progressUnits: row
              ? `${row.completion.doneUnits}/${row.completion.totalUnits}`
              : `${item.status === "done" ? 1 : 0}/1`,
          };
        });
        console.log(JSON.stringify(payload, null, 2));
        return;
      }
      const output = (() => {
        const listRows = buildRenderableRows(filtered, state.items, {
          includeSubtasks: Boolean(args.includeSubtasks),
          onlyTopLevel: false,
        });
        if (!listRows.length) return "No items found.";
        const formatted = listRows.map((row) => [
          row.item.id,
          row.item.type,
          row.item.status,
          `${row.item.priority || DEFAULT_PRIORITY}`,
          `${row.completion.percentage}%`,
          `${"  ".repeat(row.depth)}${row.item.title}`,
        ]);
        return `${formatTable(["ID", "Type", "Status", "Priority", "Progress", "Title"], formatted)}\n\nTotal: ${listRows.length}`;
      })();
      console.log(outputText(output, args.format));
      return;
    }
    case "list": {
      if (!args.pattern) args.pattern = "*";
      if (args.pattern.includes("*")) {
        const pattern = toPattern(args.pattern);
        const matched = filtered.filter(
          (item) =>
            pattern.test(item.id) ||
            pattern.test(item.title) ||
            pattern.test(item.owner || "") ||
            pattern.test((item.labels || []).join(" ")),
        );
        const rows = buildRenderableRows(matched, state.items, {
          includeSubtasks: Boolean(args.includeSubtasks),
          onlyTopLevel: false,
        });
        if (args.format === "json") console.log(JSON.stringify(rows, null, 2));
        else if (!rows.length) console.log("No items found.");
        else {
          const output = formatTable(
            ["ID", "Type", "Status", "Priority", "Progress", "Title"],
            rows.map((row) => [
              row.item.id,
              row.item.type,
              row.item.status,
              row.item.priority || DEFAULT_PRIORITY,
              `${row.completion.percentage}%`,
              `${"  ".repeat(row.depth)}${row.item.title}`,
            ]),
          );
          console.log(outputText(output, args.format));
        }
        return;
      }
      const rows = buildRenderableRows(filtered, state.items, {
        includeSubtasks: Boolean(args.includeSubtasks),
        onlyTopLevel: false,
      });
      if (args.format === "json") console.log(JSON.stringify(rows, null, 2));
      else if (!rows.length) console.log("No items found.");
      else {
        const output = formatTable(
          ["ID", "Type", "Status", "Priority", "Progress", "Title"],
          rows.map((row) => [
            row.item.id,
            row.item.type,
            row.item.status,
            row.item.priority || DEFAULT_PRIORITY,
            `${row.completion.percentage}%`,
            `${"  ".repeat(row.depth)}${row.item.title}`,
          ]),
        );
        console.log(outputText(output, args.format));
      }
      return;
    }
    case "view":
      if (!args.id) throw new Error("--view requires an id");
      runView(root, args.id, Boolean(args.includeSubtasks));
      return;
    case "complete":
      if (!args.id) throw new Error("--complete requires an id");
      {
        const result = completeItem(root, args.id);
        if (result.alreadyComplete) {
          console.log(`Already complete: ${result.item.id}`);
          return;
        }
        console.log(`Updated: ${result.item.id} -> done`);
        if (result.releaseFile) {
          console.log(`Release: ${result.releaseFile}`);
        }
      }
      return;
    case "subtask":
      if (!args.subtask) throw new Error("--subtask requires an action");
      runSubtaskRoot(root, args);
      return;
    case "prompt":
      if (!args.id) throw new Error("--prompt requires an id");
      {
        const item = getItemById(state, args.id);
        if (!item) throw new Error(`Item not found: ${args.id}`);
        console.log(renderAgentPrompt(item));
      }
      return;
    default:
      throw new Error(`Unknown command: ${args.action}`);
  }
}

function addFilters(cmd: Command, includeType = false): void {
  cmd
    .option("--status <status>", `Filter by status (${ITEM_STATUSES.join(", ")})`)
    .option("--owner <owner>", "Filter by owner")
    .option("--label <label>", "Filter by label")
    .option("--search <text>", "Search id, title, body and labels");
  if (includeType) {
    cmd.option("--type <type>", `Filter by type(s), comma-separated (${ITEM_TYPES.join(", ")})`);
  }
}

const argv = process.argv.slice(2);
const legacyTokens = new Set([
  "--report",
  "--list",
  "--view",
  "--complete",
  "--subtask",
  "--include-subtasks",
  "--prompt",
  "--json",
  "--md",
  "--status",
  "--owner",
  "--label",
  "--type",
  "--search",
]);
const modernStartTokens = new Set(["backlog", "init", "prompt", "doctor"]);
if (
  !modernStartTokens.has(argv[0] ?? "") &&
  argv.some((entry) => legacyTokens.has(entry))
) {
  runLegacy(argv);
  process.exit(0);
}

const program = new Command("coop");
program.description("COOP - Git-native product management toolkit");
addFilters(program, false);
program.action((options: ListOptions) => runReport(resolveRoot(), options));

program
  .command("init")
  .description("Initialize .coop workspace layout")
  .action(() => {
    const root = resolveRoot(false);
    ensureCoopLayout(root);
    console.log("COOP layout initialized.");
  });

const backlog = program.command("backlog").description("Backlog operations");
addFilters(backlog, false);
backlog.action((options: ListOptions) => runList(resolveRoot(), options, false));

const report = backlog.command("report").description("Generate backlog report");
addFilters(report, true);
report.option("--include-subtasks", "Show subtasks in report");
report.option("--json", "Print JSON");
report.action((options: ListOptions) => runReport(resolveRoot(), options));

const list = backlog.command("list").description("List backlog items");
addFilters(list, true);
list.option("--include-subtasks", "Show subtasks in list");
list.option("--top-level", "Only show top-level items");
list.option("--json", "Print JSON");
list.action((options: ListOptions & { topLevel?: boolean }) => {
  runList(resolveRoot(), options, Boolean(options.topLevel));
});

const show = backlog.command("show").description("Show backlog item");
show.argument("<id>");
show.option("--include-subtasks", "Include subtasks in output");
show.option("--json", "Print JSON");
show.action((id: string, options: { includeSubtasks?: boolean; json?: boolean }) => {
  const root = resolveRoot();
  const item = getItemById(loadState(root), id);
  if (!item) throw new Error(`Item not found: ${id}`);
  if (options.json) {
    const state = loadState(root);
    const subtasks = state.items.filter((entry) => entry.parent_id && idKey(entry.parent_id) === idKey(item.id));
    console.log(
      JSON.stringify(
        {
          item,
          subtasks: options.includeSubtasks ? subtasks : [],
        },
        null,
        2,
      ),
    );
    return;
  }
  runView(root, id, Boolean(options.includeSubtasks));
});

const add = backlog.command("add").description("Create new backlog item");
add.requiredOption("--type <type>", `Item type (${ITEM_TYPES.join(", ")})`);
add.requiredOption("--title <title>", "Item title");
add.option("--status <status>", `Initial status (${ITEM_STATUSES.join(", ")})`, "todo");
add.option("--owner <owner>", "Owner");
add.option("--priority <priority>", "Priority", DEFAULT_PRIORITY);
add.option("--labels <labels>", "Comma separated labels");
add.option("--points <points>", "Story points", Number);
add.option("--body <text>", "Item body");
add.option("--id <id>", "Explicit item id");
add.option("--parent-id <id>", "Parent id");
add.action((options: BacklogAddOptions) => {
  const root = resolveRoot();
  const type = (options.type || "task").toLowerCase() as ItemType;
  const item = createItem(root, {
    type,
    id: options.id?.trim(),
    title: options.title || "",
    status: (options.status || "todo") as ItemStatus,
    owner: options.owner,
    priority: options.priority,
    labels: parseCsv(options.labels),
    points: options.points,
    body: options.body || "",
    parent_id: options.parentId?.trim(),
  });
  console.log(`Created: ${item.id}`);
});

const update = backlog.command("update").description("Update backlog item");
update.argument("<id>");
update.option("--status <status>", `Status (${ITEM_STATUSES.join(", ")})`);
update.option("--owner <owner>", "Owner");
update.option("--priority <priority>", "Priority");
update.option("--labels <labels>", "Comma separated labels");
update.option("--points <points>", "Story points", Number);
update.option("--title <title>", "Item title");
update.option("--body <text>", "Replace body");
update.action((id: string, options: BacklogUpdateOptions) => {
  const root = resolveRoot();
  const item = updateItem(root, id, {
    status: options.status as ItemStatus,
    owner: options.owner,
    priority: options.priority,
    labels: parseCsv(options.labels),
    points: options.points,
    title: options.title,
    body: options.body,
  });
  console.log(`Updated: ${item.id}`);
});

const complete = backlog.command("complete").description("Mark item as done");
complete.argument("<id>");
complete.action((id: string) => {
  const root = resolveRoot();
  const result = completeItem(root, id);
  if (result.alreadyComplete) {
    console.log(`Already complete: ${result.item.id}`);
    return;
  }
  console.log(`Updated: ${result.item.id} -> done`);
  if (result.releaseFile) console.log(`Release: ${result.releaseFile}`);
});

const reopen = backlog.command("reopen").description("Mark item as todo");
reopen.argument("<id>");
reopen.action((id: string) => {
  const root = resolveRoot();
  const item = updateItem(root, id, { status: "todo" });
  console.log(`Updated: ${item.id} -> todo`);
});

const subtask = backlog.command("subtask").description("Subtask operations");
subtask.command("add").description("Add subtask").requiredOption("--parent-id <parentId>").requiredOption("--title <title>").option("--id <id>").action(
  (options: { parentId?: string; title?: string; id?: string }) => {
    const root = resolveRoot();
    const state = loadState(root);
    const parent = getItemById(state, options.parentId || "");
    if (!parent) throw new Error(`Parent not found: ${options.parentId}`);

    const parentId = parent.id;
    const existingChildren = state.items.filter((item) => item.parent_id && idKey(item.parent_id) === idKey(parentId));
    const nextId = (options.id || nextSubtaskId(existingChildren, parentId)).trim();

    const created = createItem(root, {
      id: nextId,
      type: parent.type,
      title: options.title || "",
      status: "todo",
      priority: parent.priority,
      owner: parent.owner,
      labels: parent.labels,
      body: `Parent: ${parent.id}\n`,
      parent_id: parentId,
    });
    console.log(`Created subtask: ${created.id}`);
  },
);

subtask
  .command("mark")
  .description("Mark subtask complete")
  .argument("<id>")
  .action((id: string) => {
    const root = resolveRoot();
    const state = loadState(root);
    const target = getItemById(state, id);
    if (!target) throw new Error(`Subtask not found: ${id}`);
    if (!target.parent_id) throw new Error(`${target.id} is not a subtask`);
    const updated = updateItem(root, id, { status: "done" });
    console.log(`Updated: ${updated.id} -> done`);
  });
subtask
  .command("unmark")
  .description("Mark subtask incomplete")
  .argument("<id>")
  .action((id: string) => {
    const root = resolveRoot();
    const state = loadState(root);
    const target = getItemById(state, id);
    if (!target) throw new Error(`Subtask not found: ${id}`);
    if (!target.parent_id) throw new Error(`${target.id} is not a subtask`);
    const updated = updateItem(root, id, { status: "todo" });
    console.log(`Updated: ${updated.id} -> todo`);
  });

subtask
  .command("remove")
  .description("Remove subtask")
  .argument("<id>")
  .action((id: string) => {
    const root = resolveRoot();
    const state = loadState(root);
    const target = getItemById(state, id);
    if (!target) throw new Error(`Subtask not found: ${id}`);
    if (!target.parent_id) throw new Error(`${target.id} is not a subtask`);
    deleteItem(root, id);
    console.log(`Removed: ${target.id}`);
  });

const prompt = program.command("prompt").description("Prompt utilities");
const render = prompt.command("render").description("Render agent-ready coding prompt");
render.argument("<id>");
render.action((id: string) => {
  const root = resolveRoot();
  const state = loadState(root);
  const item = getItemById(state, id);
  if (!item) throw new Error(`Item not found: ${id}`);
  console.log(renderAgentPrompt(item));
});

program
  .command("doctor")
  .description("Validate COOP layout and backlog content")
  .option("--json", "Output JSON")
  .action((options: { json?: boolean }) => {
    const root = resolveRoot();
    const result = validateRepo(root);
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (result.valid) {
      console.log("COOP state is valid.");
    } else {
      console.log(`COOP validation failed: ${result.errors.length} errors`);
      for (const error of result.errors) {
        console.log(`- ${error}`);
      }
    }
    for (const warning of result.warnings) {
      console.log(`warning: ${warning}`);
    }
    if (!result.valid) process.exit(1);
  });

program.parse(process.argv);




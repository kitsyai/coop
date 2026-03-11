import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  completeItem,
  createItem,
  deleteItem,
  ensureCoopLayout,
  findRepoRoot,
  getItemById,
  loadState,
  queryItems,
  renderAgentPrompt,
  updateItem,
  validateRepo,
} from "../index";

function makeWorkspace(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "fixture" }, null, 2), "utf8");
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n", "utf8");
  fs.mkdirSync(path.join(root, "packages", "app"), { recursive: true });
  fs.mkdirSync(path.join(root, ".git"), { recursive: true });
  return root;
}

function writeConfig(root: string, raw: string): void {
  fs.writeFileSync(path.join(root, ".coop", "config.yml"), raw, "utf8");
}

const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("core API", () => {
  it("supports layout, CRUD, completion and release notes", () => {
    const root = makeWorkspace("coop-core-api-");
    tempRoots.push(root);
    ensureCoopLayout(root);

    expect(fs.existsSync(path.join(root, ".coop", "config.yml"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".coop", "backlog", "tasks"))).toBe(true);

    const parent = createItem(root, {
      id: "TASK-PARENT-1",
      type: "task",
      title: "Parent task",
      labels: ["core", "api"],
      acceptance: ["must complete release"],
    });
    const child = createItem(root, {
      id: "TASK-CHILD-1",
      type: "task",
      title: "Child task",
      parent_id: parent.id,
      depends_on: [parent.id],
    });

    const state = loadState(root);
    expect(state.items.length).toBe(2);
    expect(getItemById(state, parent.id)?.title).toBe("Parent task");
    expect(queryItems(state, { status: "todo" }).length).toBe(2);
    expect(queryItems(state, { label: "core" }).length).toBe(1);
    expect(queryItems(state, { search: "Child task" }).length).toBe(1);

    const updatedParent = updateItem(root, parent.id, {
      status: "in_progress",
      owner: "pkv",
      body: "updated body",
    });
    expect(updatedParent.status).toBe("in_progress");
    expect(updatedParent.owner).toBe("pkv");

    const completion = completeItem(root, parent.id);
    expect(completion.alreadyComplete).toBe(false);
    expect(completion.item.status).toBe("done");
    expect(completion.releaseFile).toBeTruthy();
    expect(completion.releaseFile?.startsWith(".coop/releases/")).toBe(true);

    const completionAgain = completeItem(root, parent.id);
    expect(completionAgain.alreadyComplete).toBe(true);

    expect(() => deleteItem(root, parent.id)).toThrow(/has 1 child item/);
    const deletedChild = deleteItem(root, child.id);
    expect(deletedChild.id).toBe(child.id);
    const deletedParent = deleteItem(root, parent.id);
    expect(deletedParent.id).toBe(parent.id);
  });

  it("supports counter ID strategy and increments next_id", () => {
    const root = makeWorkspace("coop-core-counter-");
    tempRoots.push(root);
    ensureCoopLayout(root);
    writeConfig(
      root,
      [
        "spec_version: 1",
        "id_prefix: TASK",
        "id_strategy: counter",
        "next_id: 7",
        "",
      ].join("\n"),
    );

    const created = createItem(root, {
      type: "task",
      title: "Counter item",
    });
    expect(created.id).toBe("task-007");

    const nextConfig = fs.readFileSync(path.join(root, ".coop", "config.yml"), "utf8");
    expect(nextConfig).toContain("next_id: 8");
  });

  it("finds workspace root and validates dependency errors", () => {
    const root = makeWorkspace("coop-core-root-");
    tempRoots.push(root);
    const nested = path.join(root, "packages", "app");

    expect(findRepoRoot(nested)).toBe(root);
    expect(() => loadState(root)).toThrow(/COOP config missing/);

    ensureCoopLayout(root);
    createItem(root, {
      id: "TASK-DEP-1",
      type: "task",
      title: "Bad dependency task",
      depends_on: ["TASK-MISSING-1"],
    });

    const validation = validateRepo(root);
    expect(validation.valid).toBe(false);
    expect(validation.errors.some((entry) => entry.includes("depends_on missing target TASK-MISSING-1"))).toBe(true);
  });

  it("renders agent prompt with and without agent metadata", () => {
    const root = makeWorkspace("coop-core-prompt-");
    tempRoots.push(root);
    ensureCoopLayout(root);

    const itemWithoutAgent = createItem(root, {
      id: "TASK-PROMPT-1",
      type: "task",
      title: "No agent",
    });
    const prompt1 = renderAgentPrompt(itemWithoutAgent);
    expect(prompt1).toContain("No agent data present.");

    const itemWithAgent = updateItem(root, itemWithoutAgent.id, {
      agent: {
        goal: "Implement quickly",
        context_paths: ["packages/core/src"],
        commands: { test: "pnpm test" },
        constraints: ["no regressions"],
        risks: ["scope creep"],
      },
    });
    const prompt2 = renderAgentPrompt(itemWithAgent);
    expect(prompt2).toContain("Goal: Implement quickly");
    expect(prompt2).toContain("Commands:");
    expect(prompt2).toContain("pnpm test");
  });
});

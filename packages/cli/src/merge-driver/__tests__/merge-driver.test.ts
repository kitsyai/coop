import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseTaskFile } from "@kitsy/coop-core";
import { describe, expect, it } from "vitest";

import { runMergeDriver } from "../merge-driver";

function writeTaskFile(filePath: string, frontmatter: string, body = ""): void {
  const content = ["---", frontmatter.trim(), "---", "", body].join("\n");
  fs.writeFileSync(filePath, content, "utf8");
}

describe("merge-driver task", () => {
  it("preserves disjoint field changes on same file", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-merge-task-fields-"));
    try {
      const ancestor = path.join(tempDir, "ancestor.md");
      const ours = path.join(tempDir, "ours.md");
      const theirs = path.join(tempDir, "theirs.md");

      writeTaskFile(
        ancestor,
        [
          "id: PM-101",
          "title: Task PM-101",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-12",
          "priority: p2",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        ours,
        [
          "id: PM-101",
          "title: Task PM-101",
          "type: feature",
          "status: in_progress",
          "created: 2026-03-12",
          "updated: 2026-03-13",
          "priority: p2",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        theirs,
        [
          "id: PM-101",
          "title: Task PM-101",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-14",
          "priority: p0",
          "depends_on: []",
        ].join("\n"),
        "body",
      );

      const code = runMergeDriver("task", ancestor, ours, theirs);
      expect(code).toBe(0);

      const merged = parseTaskFile(ours).task;
      expect(merged.status).toBe("in_progress");
      expect(merged.priority).toBe("p0");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("resolves status conflict to most progressed state", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-merge-task-status-"));
    try {
      const ancestor = path.join(tempDir, "ancestor.md");
      const ours = path.join(tempDir, "ours.md");
      const theirs = path.join(tempDir, "theirs.md");

      writeTaskFile(
        ancestor,
        [
          "id: PM-201",
          "title: Task PM-201",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-12",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        ours,
        [
          "id: PM-201",
          "title: Task PM-201",
          "type: feature",
          "status: in_progress",
          "created: 2026-03-12",
          "updated: 2026-03-13",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        theirs,
        [
          "id: PM-201",
          "title: Task PM-201",
          "type: feature",
          "status: in_review",
          "created: 2026-03-12",
          "updated: 2026-03-12",
          "depends_on: []",
        ].join("\n"),
        "body",
      );

      const code = runMergeDriver("task", ancestor, ours, theirs);
      expect(code).toBe(0);
      expect(parseTaskFile(ours).task.status).toBe("in_review");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("unions depends_on values from both sides", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-merge-task-deps-"));
    try {
      const ancestor = path.join(tempDir, "ancestor.md");
      const ours = path.join(tempDir, "ours.md");
      const theirs = path.join(tempDir, "theirs.md");

      writeTaskFile(
        ancestor,
        [
          "id: PM-301",
          "title: Task PM-301",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-12",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        ours,
        [
          "id: PM-301",
          "title: Task PM-301",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-13",
          "depends_on:",
          "  - PM-100",
        ].join("\n"),
        "body",
      );
      writeTaskFile(
        theirs,
        [
          "id: PM-301",
          "title: Task PM-301",
          "type: feature",
          "status: todo",
          "created: 2026-03-12",
          "updated: 2026-03-13",
          "depends_on:",
          "  - PM-200",
        ].join("\n"),
        "body",
      );

      const code = runMergeDriver("task", ancestor, ours, theirs);
      expect(code).toBe(0);
      const depends = parseTaskFile(ours).task.depends_on ?? [];
      expect(new Set(depends)).toEqual(new Set(["PM-100", "PM-200"]));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("falls back to git three-way merge for body conflicts", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-merge-task-body-"));
    try {
      const ancestor = path.join(tempDir, "ancestor.md");
      const ours = path.join(tempDir, "ours.md");
      const theirs = path.join(tempDir, "theirs.md");

      const frontmatter = [
        "id: PM-401",
        "title: Task PM-401",
        "type: feature",
        "status: todo",
        "created: 2026-03-12",
        "updated: 2026-03-12",
        "depends_on: []",
      ].join("\n");

      writeTaskFile(ancestor, frontmatter, "Original body line\n");
      writeTaskFile(ours, frontmatter, "Body from ours\n");
      writeTaskFile(theirs, frontmatter, "Body from theirs\n");

      const code = runMergeDriver("task", ancestor, ours, theirs);
      expect(code).toBe(1);

      const mergedRaw = fs.readFileSync(ours, "utf8");
      expect(mergedRaw).toContain("<<<<<<<");
      expect(mergedRaw).toContain("=======");
      expect(mergedRaw).toContain(">>>>>>>");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

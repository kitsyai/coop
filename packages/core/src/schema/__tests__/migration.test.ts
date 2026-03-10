import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { stringifyFrontmatter } from "../../parser/frontmatter";
import { migrate_repository, migrate_task } from "../migration";
import { read_schema_version, write_schema_version } from "../version";

function makeTempCoopDir(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-migration-"));
  const coopDir = path.join(root, ".coop");
  fs.mkdirSync(path.join(coopDir, "tasks"), { recursive: true });
  return coopDir;
}

function writeTaskFile(coopDir: string, id: string, frontmatter: Record<string, unknown>, body = ""): string {
  const filePath = path.join(coopDir, "tasks", `${id}.md`);
  fs.writeFileSync(filePath, stringifyFrontmatter(frontmatter, body), "utf8");
  return filePath;
}

describe("schema/migration", () => {
  it("migrates v1 status dropped -> canceled", () => {
    const migrated = migrate_task(
      {
        id: "PM-100",
        title: "Legacy task",
        type: "task",
        status: "dropped",
        created: "2026-01-01",
      },
      1,
      2,
      { file_mtime_iso: "2026-03-10" },
    );

    expect(migrated.status).toBe("canceled");
    expect(migrated.type).toBe("chore");
    expect(migrated.updated).toBe("2026-03-10");
    expect(migrated.assignee).toBeNull();
  });

  it("migrates v1 type research -> spike", () => {
    const migrated = migrate_task(
      {
        id: "PM-101",
        title: "Legacy research",
        type: "research",
        status: "todo",
        created: "2026-01-01",
      },
      1,
      2,
      { file_mtime_iso: "2026-03-10" },
    );

    expect(migrated.type).toBe("spike");
  });

  it("is idempotent when run multiple times", () => {
    const once = migrate_task(
      {
        id: "PM-102",
        title: "Legacy estimate",
        type: "task",
        status: "todo",
        created: "2026-01-01",
        delivery: {
          include: ["DEL-1"],
        },
        estimate: 10,
      },
      1,
      2,
      { file_mtime_iso: "2026-03-10" },
    );
    const twice = migrate_task(once, 1, 2, { file_mtime_iso: "2026-03-10" });

    expect(twice).toEqual(once);
    expect(twice.delivery).toBe("DEL-1");
    expect(twice.estimate).toEqual({
      optimistic_hours: 7,
      expected_hours: 10,
      pessimistic_hours: 18,
    });
  });

  it("dry run reports changes but does not modify files or schema-version", () => {
    const coopDir = makeTempCoopDir();
    write_schema_version(coopDir, 1);

    const taskFile = writeTaskFile(
      coopDir,
      "PM-103",
      {
        id: "PM-103",
        title: "Legacy file",
        type: "task",
        status: "dropped",
        created: "2026-01-01",
        estimate: 8,
      },
      "Body",
    );

    const before = fs.readFileSync(taskFile, "utf8");
    const report = migrate_repository(coopDir, 2, { dry_run: true });
    const after = fs.readFileSync(taskFile, "utf8");

    expect(report.files_scanned).toBe(1);
    expect(report.files_changed).toBe(1);
    expect(after).toBe(before);
    expect(read_schema_version(coopDir)).toBe(1);
  });
});


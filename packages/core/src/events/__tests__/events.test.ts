import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CoopEventEmitter } from "../emitter";
import { run_hook } from "../hook-runner";

describe("CoopEventEmitter", () => {
  it("registers handlers, emits typed events, and supports unsubscribe", () => {
    const emitter = new CoopEventEmitter();
    const seen: string[] = [];

    const unsubscribe = emitter.on("task.transitioned", (event) => {
      seen.push(`${event.payload.task_id}:${event.payload.from}->${event.payload.to}`);
    });

    emitter.emit({
      type: "task.transitioned",
      timestamp: "2026-03-12T00:00:00.000Z",
      payload: {
        task_id: "PM-101",
        from: "todo",
        to: "in_progress",
      },
    });

    unsubscribe();
    emitter.emit({
      type: "task.transitioned",
      timestamp: "2026-03-12T00:00:01.000Z",
      payload: {
        task_id: "PM-101",
        from: "in_progress",
        to: "in_review",
      },
    });

    expect(seen).toEqual(["PM-101:todo->in_progress"]);
  });
});

describe("run_hook", () => {
  it("executes hook script and pipes JSON event to stdin", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-hook-test-"));
    try {
      const hookPath = path.join(tempDir, "echo-event.mjs");
      fs.writeFileSync(
        hookPath,
        [
          "process.stdin.setEncoding('utf8');",
          "let raw = '';",
          "process.stdin.on('data', (chunk) => { raw += chunk; });",
          "process.stdin.on('end', () => {",
          "  const event = JSON.parse(raw);",
          "  process.stdout.write(`${event.type}:${event.payload.task_id}`);",
          "});",
        ].join("\n"),
        "utf8",
      );

      const result = await run_hook(
        hookPath,
        {
          type: "task.created",
          timestamp: "2026-03-12T00:00:00.000Z",
          payload: {
            task_id: "PM-123",
            title: "Task 123",
          },
        },
        2_000,
      );

      expect(result.timedOut).toBe(false);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("task.created:PM-123");
      expect(result.stderr).toBe("");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("times out long-running hooks", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-hook-timeout-"));
    try {
      const hookPath = path.join(tempDir, "sleep.mjs");
      fs.writeFileSync(
        hookPath,
        [
          "setTimeout(() => {",
          "  process.stdout.write('done');",
          "}, 60_000);",
        ].join("\n"),
        "utf8",
      );

      const result = await run_hook(
        hookPath,
        {
          type: "run.started",
          timestamp: "2026-03-12T00:00:00.000Z",
          payload: {
            run_id: "RUN-1",
            task_id: "PM-1",
          },
        },
        100,
      );

      expect(result.timedOut).toBe(true);
      expect(result.exitCode).toBeNull();
      expect(result.stderr).toContain("timed out");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

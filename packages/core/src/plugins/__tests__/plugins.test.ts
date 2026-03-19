import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { build_graph } from "../../graph";
import type { Task } from "../../models/task";
import { load_plugins } from "../plugin-loader";
import { run_plugins_for_event } from "../plugin-runner";

const tempRoots: string[] = [];

function makeTask(id: string): Task {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status: "todo",
    created: "2026-03-14",
    updated: "2026-03-14",
    track: "backend",
    depends_on: [],
  };
}

function createCoopRoot(pluginYaml: string): { root: string; coopDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-plugins-"));
  const coopDir = path.join(root, ".coop");
  tempRoots.push(root);
  fs.mkdirSync(path.join(coopDir, "plugins"), { recursive: true });
  fs.mkdirSync(path.join(coopDir, "runs"), { recursive: true });
  fs.writeFileSync(path.join(coopDir, "plugins", "plugin.yml"), pluginYaml, "utf8");
  return { root, coopDir };
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("plugin system", () => {
  it("rejects invalid plugin manifest schema", () => {
    const { coopDir } = createCoopRoot(
      [
        "id: invalid-plugin",
        "name: Invalid",
        "version: \"1.0.0\"",
        "",
      ].join("\n"),
    );

    expect(() => load_plugins(coopDir)).toThrow(/triggers must be a non-empty list/);
  });

  it("loads and validates plugin manifests", () => {
    const { coopDir } = createCoopRoot(
      [
        "id: console-log",
        "name: Console Logger",
        "version: \"1.0.0\"",
        "triggers:",
        "  - event: task.transitioned",
        "    action:",
        "      type: console",
        "      template: \"Task {{ task.id }} -> {{ event.to }}\"",
        "",
      ].join("\n"),
    );

    const plugins = load_plugins(coopDir);
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.id).toBe("console-log");
    expect(plugins[0]?.triggers[0]?.event).toBe("task.transitioned");
    expect(plugins[0]?.triggers[0]?.action.type).toBe("console");
  });

  it("loads github PR plugin manifests", () => {
    const { coopDir } = createCoopRoot(
      [
        "id: github-pr",
        "name: GitHub PR Sync",
        "version: \"1.0.0\"",
        "triggers:",
        "  - event: task.transitioned",
        "    filter:",
        "      to: [in_review]",
        "    action:",
        "      type: github_pr",
        "      operation: create_or_update",
        "      branch: feature/pm-101",
        "      base_branch: main",
        "  - event: task.transitioned",
        "    filter:",
        "      to: [done]",
        "    action:",
        "      type: github_pr",
        "      operation: merge",
        "",
      ].join("\n"),
    );

    const plugins = load_plugins(coopDir);
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.triggers[0]?.action.type).toBe("github_pr");
    expect(plugins[0]?.triggers[1]?.action.type).toBe("github_pr");
  });

  it("fires webhook plugins with template rendering and env secret resolution", async () => {
    const bodies: string[] = [];
    const headersSeen: string[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let body = "";
      req.on("data", (chunk: Buffer | string) => {
        body += chunk.toString();
      });
      req.on("end", () => {
        bodies.push(body);
        headersSeen.push(String(req.headers["x-plugin-name"] ?? ""));
        res.statusCode = 200;
        res.end("ok");
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to start webhook test server.");
    }
    const url = `http://127.0.0.1:${address.port}/hook`;

    try {
      const { coopDir } = createCoopRoot(
        [
          "id: webhook-test",
          "name: Webhook Test",
          "version: \"1.0.0\"",
          "secrets:",
          "  - WEBHOOK_URL",
          "  - PLUGIN_NAME",
          "triggers:",
          "  - event: task.transitioned",
          "    filter:",
          "      to: [done]",
          "    action:",
          "      type: webhook",
          "      url: ${WEBHOOK_URL}",
          "      headers:",
          "        x-plugin-name: ${PLUGIN_NAME}",
          "      template: \"Task {{ task.id }} moved to {{ event.to }} by {{ event.actor }}\"",
          "",
        ].join("\n"),
      );

      const graph = build_graph([makeTask("PM-401")]);
      const runs = await run_plugins_for_event(
        coopDir,
        {
          type: "task.transitioned",
          timestamp: "2026-03-14T10:00:00.000Z",
          payload: {
            task_id: "PM-401",
            from: "todo",
            to: "done",
            actor: "prashant",
          },
        },
        {
          graph,
          env: {
            WEBHOOK_URL: url,
            PLUGIN_NAME: "phase-3-5",
          },
        },
      );

      expect(runs).toHaveLength(1);
      expect(runs[0]?.success).toBe(true);
      expect(bodies).toEqual(["Task PM-401 moved to done by prashant"]);
      expect(headersSeen).toEqual(["phase-3-5"]);

      const runLogPath = path.join(coopDir, "runs", "plugin-events.log");
      expect(fs.existsSync(runLogPath)).toBe(true);
      const log = fs.readFileSync(runLogPath, "utf8");
      expect(log).toContain("\"plugin_id\":\"webhook-test\"");
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("skips trigger when filter does not match", async () => {
    const { coopDir } = createCoopRoot(
      [
        "id: filter-test",
        "name: Filter Test",
        "version: \"1.0.0\"",
        "triggers:",
        "  - event: task.transitioned",
        "    filter:",
        "      to: [done]",
        "    action:",
        "      type: console",
        "      template: \"Task {{ task.id }} -> {{ event.to }}\"",
        "",
      ].join("\n"),
    );

    const graph = build_graph([makeTask("PM-402")]);
    const runs = await run_plugins_for_event(coopDir, {
      type: "task.transitioned",
      timestamp: "2026-03-14T10:00:00.000Z",
      payload: {
        task_id: "PM-402",
        from: "todo",
        to: "in_progress",
        actor: "prashant",
      },
    }, { graph });

    expect(runs).toHaveLength(0);
  });
});

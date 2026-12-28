import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeTask, writeYamlFile, type Delivery, type Task } from "@kitsy/coop-core";

import { createApiServer } from "../api";

const tempRoots: string[] = [];
const servers: http.Server[] = [];

function makeRepo(configLines: string[] = []): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-api-"));
  tempRoots.push(root);
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "deliveries"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "resources"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".coop", "config.yml"),
    ["version: 2", "project:", "  name: API test", "  id: api-test", ...configLines, ""].join("\n"),
    "utf8",
  );
  return root;
}

function writeHumanResource(root: string, id = "backend_team"): void {
  writeYamlFile(
    path.join(root, ".coop", "resources", `${id}.yml`),
    {
      id,
      type: "human",
      members: [
        {
          id: "dev1",
          hours_per_week: 40,
        },
      ],
      overhead: {
        meetings_percent: 10,
        context_switch_percent: 10,
      },
    },
  );
}

function writeTaskFile(root: string, task: Task, body = "Server test task"): void {
  writeTask(task, {
    body,
    filePath: path.join(root, ".coop", "tasks", `${task.id}.md`),
  });
}

function writeDelivery(root: string, delivery: Delivery): void {
  writeYamlFile(
    path.join(root, ".coop", "deliveries", `${delivery.id}.yml`),
    delivery as unknown as Record<string, unknown>,
  );
}

async function listen(server: http.Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Unable to resolve test server port.");
  }
  return address.port;
}

beforeEach(() => {
  // Keep the planning date before both deliveries, while loopback servers use real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-20T08:00:00Z"));
});

afterEach(async () => {
  vi.useRealTimers();
  while (servers.length > 0) {
    const server = servers.pop();
    if (!server) continue;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("COOP API server", () => {
  it("serves tasks and resolves reachable external dependencies", async () => {
    const remote = http.createServer((req, res) => {
      if (req.url === "/api/tasks/PM-200") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ task: { id: "PM-200", status: "done" } }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    const remotePort = await listen(remote);

    const root = makeRepo([
      "api:",
      "  remotes:",
      "    other-repo:",
      `      base_url: http://127.0.0.1:${remotePort}`,
    ]);
    writeHumanResource(root);
    writeTaskFile(root, {
      id: "PM-101",
      title: "Cross repo task",
      type: "feature",
      status: "todo",
      created: "2026-03-19",
      updated: "2026-03-19",
      depends_on: ["external:other-repo/PM-200"],
    });
    writeDelivery(root, {
      id: "MVP",
      name: "MVP",
      status: "planning",
      target_date: "2026-05-01",
      started_date: null,
      delivered_date: null,
      budget: {},
      capacity_profiles: ["backend_team"],
      scope: {
        include: ["PM-101"],
        exclude: [],
      },
    });

    const server = createApiServer(root);
    const port = await listen(server);

    const metaResponse = await fetch(`http://127.0.0.1:${port}/api/meta`);
    const metaPayload = (await metaResponse.json()) as { instance: { id: string; name: string } };
    expect(metaPayload.instance.id).toBe("api-test");
    expect(metaPayload.instance.name).toBe("API test");

    const taskResponse = await fetch(`http://127.0.0.1:${port}/api/tasks/PM-101`);
    const taskPayload = (await taskResponse.json()) as { task: { external_dependencies: Array<{ status: string }> } };
    expect(taskResponse.status).toBe(200);
    expect(taskPayload.task.external_dependencies[0]?.status).toBe("resolved");

    const feasibilityResponse = await fetch(`http://127.0.0.1:${port}/api/deliveries/MVP/feasibility`);
    const feasibilityPayload = (await feasibilityResponse.json()) as { feasibility: { status: string } };
    expect(feasibilityResponse.status).toBe(200);
    expect(feasibilityPayload.feasibility.status).toBe("FEASIBLE");
  });

  it("marks unreachable external dependencies as delivery risk", async () => {
    const root = makeRepo([
      "api:",
      "  remotes:",
      "    offline-repo:",
      "      base_url: http://127.0.0.1:65530",
    ]);
    writeHumanResource(root);
    writeTaskFile(root, {
      id: "PM-201",
      title: "Offline dependency task",
      type: "feature",
      status: "todo",
      created: "2026-03-19",
      updated: "2026-03-19",
      depends_on: ["external:offline-repo/PM-404"],
    });
    writeDelivery(root, {
      id: "REL",
      name: "Release",
      status: "planning",
      target_date: "2026-05-10",
      started_date: null,
      delivered_date: null,
      budget: {},
      capacity_profiles: ["backend_team"],
      scope: {
        include: ["PM-201"],
        exclude: [],
      },
    });

    const server = createApiServer(root);
    const port = await listen(server);

    const taskResponse = await fetch(`http://127.0.0.1:${port}/api/tasks/PM-201`);
    const taskPayload = (await taskResponse.json()) as { task: { external_dependencies: Array<{ status: string }> } };
    expect(taskPayload.task.external_dependencies[0]?.status).toBe("unreachable");

    const feasibilityResponse = await fetch(`http://127.0.0.1:${port}/api/deliveries/REL/feasibility`);
    const feasibilityPayload = (await feasibilityResponse.json()) as {
      feasibility: { status: string; risks: Array<{ type: string }> };
    };
    expect(feasibilityPayload.feasibility.status).toBe("NOT_FEASIBLE");
    expect(feasibilityPayload.feasibility.risks.some((risk) => risk.type === "external_dependencies")).toBe(true);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createCoopMcpServer } from "../index";

const tempRoots: string[] = [];

function write(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function hasTextContent(value: unknown): value is { content: Array<{ type: string; text?: string }> } {
  return (
    typeof value === "object" &&
    value !== null &&
    "content" in value &&
    Array.isArray((value as { content?: unknown }).content)
  );
}

function parseTextPayload(result: unknown) {
  if (!hasTextContent(result)) {
    throw new Error("Expected MCP tool result with text content.");
  }
  const text = result.content.find((entry) => entry.type === "text")?.text;
  if (!text) {
    throw new Error("Expected text result payload.");
  }
  return JSON.parse(text) as unknown;
}

function createRepoFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-mcp-"));
  tempRoots.push(root);

  write(path.join(root, ".coop", "config.yml"), "project:\n  name: MCP Demo\n");
  write(
    path.join(root, ".coop", "tasks", "PM-100.md"),
    [
      "---",
      "id: PM-100",
      "title: API foundation",
      "type: feature",
      "status: done",
      "created: 2026-03-01",
      "updated: 2026-03-02",
      "priority: p1",
      "track: backend",
      "depends_on: []",
      "---",
      "",
      "Initial API foundation task.",
    ].join("\n"),
  );
  write(
    path.join(root, ".coop", "tasks", "PM-101.md"),
    [
      "---",
      "id: PM-101",
      "title: Build subscription endpoint",
      "type: feature",
      "status: todo",
      "created: 2026-03-03",
      "updated: 2026-03-03",
      "priority: p0",
      "track: backend",
      "depends_on:",
      "  - PM-100",
      "---",
      "",
      "Depends on the API foundation.",
    ].join("\n"),
  );
  write(
    path.join(root, ".coop", "resources", "backend_team.yml"),
    [
      "id: backend_team",
      "type: human",
      "members:",
      "  - id: dev1",
      "    hours_per_week: 40",
      "  - id: dev2",
      "    hours_per_week: 40",
      "overhead:",
      "  meetings_percent: 10",
      "  context_switch_percent: 10",
    ].join("\n"),
  );
  write(
    path.join(root, ".coop", "deliveries", "mvp.yml"),
    [
      "id: MVP",
      "name: MVP",
      "status: committed",
      "target_date: 2026-04-30",
      "capacity_profiles:",
      "  - backend_team",
      "scope:",
      "  include:",
      "    - PM-100",
      "    - PM-101",
      "  exclude: []",
    ].join("\n"),
  );

  return root;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("COOP MCP server", () => {
  it("exposes tools and resources over MCP", async () => {
    const repoRoot = createRepoFixture();
    const { server } = createCoopMcpServer({ repoRoot });
    const client = new Client({
      name: "mcp-test-client",
      version: "0.0.1",
    });
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    const toolNames = tools.tools.map((tool) => tool.name).sort();
    expect(toolNames).toEqual([
      "coop_create_task",
      "coop_graph_next",
      "coop_list_tasks",
      "coop_plan_delivery",
      "coop_show_task",
      "coop_transition_task",
      "coop_workspace_info",
    ]);

    const resources = await client.listResources();
    const resourceUris = resources.resources.map((resource) => resource.uri).sort();
    expect(resourceUris).toContain("coop://deliveries");
    expect(resourceUris).toContain("coop://graph");
    expect(resourceUris).toContain("coop://tasks");
    expect(resourceUris).toContain("coop://workspace");

    const workspace = parseTextPayload(
      await client.callTool({
        name: "coop_workspace_info",
        arguments: {},
      }),
    ) as { instance: { name: string } };
    expect(workspace.instance.name).toBe("MCP Demo");

    const taskList = parseTextPayload(
      await client.callTool({
        name: "coop_list_tasks",
        arguments: { status: "todo" },
      }),
    ) as Array<{ id: string }>;
    expect(taskList.map((task) => task.id)).toEqual(["PM-101"]);

    const taskDetails = parseTextPayload(
      await client.callTool({
        name: "coop_show_task",
        arguments: { id: "PM-101" },
      }),
    ) as { id: string; body: string };
    expect(taskDetails.id).toBe("PM-101");
    expect(taskDetails.body).toContain("Depends on the API foundation.");

    const next = parseTextPayload(
      await client.callTool({
        name: "coop_graph_next",
        arguments: { track: "backend" },
      }),
    ) as Array<{ id: string }>;
    expect(next[0]?.id).toBe("PM-101");

    const plan = parseTextPayload(
      await client.callTool({
        name: "coop_plan_delivery",
        arguments: { name: "MVP", today: "2026-03-10" },
      }),
    ) as { delivery: { id: string }; result: { delivery: string } };
    expect(plan.delivery.id).toBe("MVP");
    expect(plan.result.delivery).toBe("MVP");

    const transitioned = parseTextPayload(
      await client.callTool({
        name: "coop_transition_task",
        arguments: { id: "PM-101", status: "in_progress", actor: "tester" },
      }),
    ) as { id: string; to: string };
    expect(transitioned.id).toBe("PM-101");
    expect(transitioned.to).toBe("in_progress");
    expect(fs.readFileSync(path.join(repoRoot, ".coop", "tasks", "PM-101.md"), "utf8")).toContain("status: in_progress");

    const created = parseTextPayload(
      await client.callTool({
        name: "coop_create_task",
        arguments: {
          title: "Write release notes",
          type: "chore",
          track: "backend",
          body: "Prepare release notes.",
        },
      }),
    ) as { id: string; title: string };
    expect(created.title).toBe("Write release notes");
    expect(fs.existsSync(path.join(repoRoot, ".coop", "tasks", `${created.id}.md`))).toBe(true);

    const graphResource = await client.readResource({ uri: "coop://graph" });
    const graphText = graphResource.contents.find((entry) => "text" in entry)?.text;
    expect(graphText).toContain("\"PM-100\"");

    const workspaceResource = await client.readResource({ uri: "coop://workspace" });
    const workspaceText = workspaceResource.contents.find((entry) => "text" in entry)?.text;
    expect(workspaceText).toContain("\"name\": \"MCP Demo\"");

    const taskResource = await client.readResource({ uri: "coop://tasks/PM-100" });
    const taskResourceText = taskResource.contents.find((entry) => "text" in entry)?.text;
    expect(taskResourceText).toContain("\"id\": \"PM-100\"");

    await Promise.all([client.close(), server.close()]);
  });
});

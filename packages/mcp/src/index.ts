#!/usr/bin/env node
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as z from "zod/v4";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { CoopMcpService, resolveRepoRoot, resourceTextResult, toolTextResult } from "./service";

export type CoopMcpServerOptions = {
  repoRoot?: string;
  projectId?: string;
};

function parseArgs(argv: string[]) {
  let repoRoot: string | undefined;
  let projectId: string | undefined;
  for (let index = 2; index < argv.length; index += 1) {
    const current = argv[index];
    if (current === "--repo") {
      repoRoot = argv[index + 1];
      index += 1;
      continue;
    }
    if (current === "--project") {
      projectId = argv[index + 1];
      index += 1;
    }
  }
  return { repoRoot, projectId };
}

export function createCoopMcpServer(options: CoopMcpServerOptions = {}) {
  const repoRoot = resolveRepoRoot(options.repoRoot ?? process.env.COOP_REPO_ROOT ?? process.cwd());
  const service = new CoopMcpService(repoRoot, options.projectId ?? process.env.COOP_PROJECT_ID);
  const server = new McpServer(
    {
      name: "@kitsy/coop-mcp",
      version: "2.2.0",
    },
    {
      capabilities: {
        logging: {},
      },
      instructions:
        "COOP MCP exposes local Git-native project state and operations from .coop for AI coding agents.",
    },
  );

  server.registerTool(
    "coop_workspace_info",
    {
      description: "Show COOP workspace identity and repository metadata.",
      inputSchema: {},
      annotations: {
        title: "COOP Workspace Info",
        readOnlyHint: true,
      },
    },
    async () => toolTextResult(service.workspaceInfo()),
  );

  server.registerTool(
    "coop_list_tasks",
    {
      description: "List COOP task summaries with optional filters.",
      inputSchema: {
        status: z.string().optional(),
        track: z.string().optional(),
        assignee: z.string().optional(),
        delivery: z.string().optional(),
        limit: z.number().int().positive().optional(),
      },
      annotations: {
        title: "List COOP Tasks",
        readOnlyHint: true,
      },
    },
    async (args) => toolTextResult(service.listTasks(args)),
  );

  server.registerTool(
    "coop_show_task",
    {
      description: "Show full COOP task details, including markdown body and computed blockers.",
      inputSchema: {
        id: z.string(),
      },
      annotations: {
        title: "Show COOP Task",
        readOnlyHint: true,
      },
    },
    async ({ id }) => toolTextResult(service.showTask(id)),
  );

  server.registerTool(
    "coop_graph_next",
    {
      description: "Return recommended next tasks from the COOP scheduler.",
      inputSchema: {
        track: z.string().optional(),
        limit: z.number().int().positive().optional(),
        today: z.string().optional(),
      },
      annotations: {
        title: "COOP Graph Next",
        readOnlyHint: true,
      },
    },
    async (args) => toolTextResult(service.graphNext(args)),
  );

  server.registerTool(
    "coop_plan_delivery",
    {
      description: "Run delivery feasibility planning for a COOP delivery.",
      inputSchema: {
        name: z.string(),
        today: z.string().optional(),
      },
      annotations: {
        title: "Plan COOP Delivery",
        readOnlyHint: true,
      },
    },
    async ({ name, today }) => toolTextResult(service.planDelivery(name, today)),
  );

  server.registerTool(
    "coop_transition_task",
    {
      description: "Transition a COOP task to a new status and persist the change.",
      inputSchema: {
        id: z.string(),
        status: z.string(),
        actor: z.string().optional(),
      },
      annotations: {
        title: "Transition COOP Task",
        destructiveHint: true,
      },
    },
    async (args) => toolTextResult(service.transitionTask(args)),
  );

  server.registerTool(
    "coop_create_task",
    {
      description: "Create a new COOP task and persist it to .coop/tasks.",
      inputSchema: {
        id: z.string().optional(),
        title: z.string(),
        type: z.string().optional(),
        status: z.string().optional(),
        track: z.string().optional(),
        priority: z.string().optional(),
        assignee: z.string().optional(),
        delivery: z.string().optional(),
        tags: z.array(z.string()).optional(),
        depends_on: z.array(z.string()).optional(),
        body: z.string().optional(),
      },
      annotations: {
        title: "Create COOP Task",
        destructiveHint: true,
      },
    },
    async (args) => toolTextResult(service.createTask(args)),
  );

  server.registerResource(
    "workspace",
    "coop://workspace",
    {
      title: "COOP Workspace",
      description: "Workspace identity, aliases, and repository metadata.",
      mimeType: "application/json",
    },
    async () => resourceTextResult("coop://workspace", service.workspaceInfo()),
  );

  server.registerResource(
    "tasks",
    "coop://tasks",
    {
      title: "COOP Tasks",
      description: "All task summaries from the current COOP workspace.",
      mimeType: "application/json",
    },
    async () => resourceTextResult("coop://tasks", service.listTasks()),
  );

  server.registerResource(
    "deliveries",
    "coop://deliveries",
    {
      title: "COOP Deliveries",
      description: "All deliveries from the current COOP workspace.",
      mimeType: "application/json",
    },
    async () => resourceTextResult("coop://deliveries", service.listDeliveries()),
  );

  server.registerResource(
    "graph",
    "coop://graph",
    {
      title: "COOP Graph",
      description: "The current task graph, deliveries, and dependency edges.",
      mimeType: "application/json",
    },
    async () => resourceTextResult("coop://graph", service.graphResource()),
  );

  server.registerResource(
    "task",
    new ResourceTemplate("coop://tasks/{id}", {
      list: async () => ({
        resources: service.listTaskResourceUris(),
      }),
      complete: {
        id: async (value) =>
          service
            .listTasks()
            .map((task) => task.id)
            .filter((id) => id.toLowerCase().startsWith(value.toLowerCase())),
      },
    }),
    {
      title: "COOP Task Resource",
      description: "An individual COOP task by id.",
      mimeType: "application/json",
    },
    async (uri) => resourceTextResult(uri.toString(), service.showTask(decodeURIComponent(uri.pathname.slice(1)))),
  );

  return { server, service, repoRoot };
}

export async function startCoopMcpServer(options: CoopMcpServerOptions = {}) {
  const { server } = createCoopMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

function isMainModule(): boolean {
  const entryPath = process.argv[1];
  if (!entryPath) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entryPath)).href;
}

if (isMainModule()) {
  const options = parseArgs(process.argv);
  startCoopMcpServer(options).catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  });
}

import { describe, expect, it, vi } from "vitest";

import { build_graph } from "../dag";
import { parse_external_dependency, resolve_external_dependencies } from "../external";
import type { Task } from "../../models/task";

function task(id: string, depends_on: string[] = []): Task {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status: "todo",
    created: "2026-03-19",
    updated: "2026-03-19",
    depends_on,
  };
}

describe("external dependency support", () => {
  it("parses external dependency references", () => {
    expect(parse_external_dependency("external:platform-repo/PM-200")).toEqual({
      raw: "external:platform-repo/PM-200",
      repo: "platform-repo",
      task_id: "PM-200",
    });
    expect(parse_external_dependency("PM-101")).toBeNull();
  });

  it("separates external deps from local graph edges", () => {
    const graph = build_graph([
      task("PM-100"),
      task("PM-101", ["PM-100", "external:platform-repo/PM-200"]),
    ]);

    expect(Array.from(graph.forward.get("PM-101") ?? [])).toEqual(["PM-100"]);
    expect(graph.external_dependencies?.get("PM-101")).toEqual([
      {
        raw: "external:platform-repo/PM-200",
        repo: "platform-repo",
        task_id: "PM-200",
      },
    ]);
  });

  it("resolves external deps via remote API and marks unreachable remotes", async () => {
    const graph = build_graph([
      task("PM-101", ["external:platform-repo/PM-200", "external:offline-repo/PM-404"]),
    ]);

    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("platform-repo")) {
        return new Response(JSON.stringify({ task: { id: "PM-200", status: "done" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error("connection refused");
    });

    const resolutions = await resolve_external_dependencies(graph, {
      remotes: {
        "platform-repo": { base_url: "http://platform-repo.local" },
        "offline-repo": { base_url: "http://offline-repo.local" },
      },
      fetch_impl: fetchImpl as unknown as typeof fetch,
    });

    expect(resolutions.get("PM-101")).toEqual([
      {
        dependency: {
          raw: "external:platform-repo/PM-200",
          repo: "platform-repo",
          task_id: "PM-200",
        },
        status: "resolved",
        task_status: "done",
        warning: undefined,
      },
      {
        dependency: {
          raw: "external:offline-repo/PM-404",
          repo: "offline-repo",
          task_id: "PM-404",
        },
        status: "unreachable",
        warning: "External task 'external:offline-repo/PM-404' could not be reached.",
      },
    ]);
  });
});

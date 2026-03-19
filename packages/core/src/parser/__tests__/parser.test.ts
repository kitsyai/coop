import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CoopEventEmitter } from "../../events";
import { parseDeliveryContent } from "../delivery-parser";
import { parseFrontmatterContent } from "../frontmatter";
import { parseIdeaContent } from "../idea-parser";
import { parseTaskContent } from "../task-parser";
import { writeTask } from "../task-writer";
import { parseYamlContent } from "../yaml-parser";

const FULL_SCHEMA_EXAMPLE = `---
# Layer A - Core Identity
id: PM-101
title: "Implement wishlist storage"
type: feature
status: todo
created: 2026-03-06
updated: 2026-03-06

# Layer B - Planning and Graph
priority: p1
track: backend
assignee: null
depends_on:
  - PM-100
tags: [storage, api, v1]
delivery: MVP
acceptance:
  - "Persist items per user"
  - "Support ordered retrieval"
tests_required:
  - "Storage repository tests"
  - "Migration smoke test"
origin:
  authority_refs:
    - docs/webapp-mvp-plan.md#phase-a
  derived_refs:
    - docs/refinements/wishlist.md#storage
  promoted_from:
    - IDEA-101
  promoted_to:
    - PM-102
  snapshot_sha256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef

# Layer C - Estimation and Resources
complexity: small
determinism: high
estimate:
  optimistic_hours: 4
  expected_hours: 6
  pessimistic_hours: 12
resources:
  human_hours: 6
  ai_tokens: 20000
  compute_gpu_hours: 0
  cost_usd: 50

# Layer D - Execution and AI
execution:
  executor: ai
  agent: claude-sonnet
  context:
    paths:
      - apps/travel/src/wishlist
      - packages/db/migrations
    files:
      - docs/api-spec.md
    tasks:
      - PM-100
  runbook:
    - step: scaffold
      action: generate
      description: "Create wishlist storage module"
      output: apps/travel/src/wishlist/
    - step: migrate
      action: run
      command: "pnpm db:migrate"
    - step: test
      action: run
      command: "pnpm test --filter=wishlist"
      success_criteria: "exit code 0, coverage > 80%"
    - step: review
      action: review
      reviewer: human
  permissions:
    read_paths: [apps/travel/, packages/db/]
    write_paths: [apps/travel/src/wishlist/, packages/db/migrations/]
    allowed_commands: [pnpm install, pnpm test, pnpm db:migrate]
    forbidden_commands: [rm -rf, git push, deploy]
  constraints:
    max_tokens: 50000
    max_duration_minutes: 30
    max_file_changes: 20
    require_tests: true
artifacts:
  produces:
    - type: pr
      target: main
    - type: migration
      path: packages/db/migrations/

# Layer E - Enterprise and Governance
governance:
  owner: prashant
  reviewer: neha
  approval_required: false
  compliance_tags: [soc2]
risk:
  level: medium
  probability: 0.3
  impact_hours: 40
  mitigation: "Keep rollback migration ready"
  contingency: "Manual data repair script"
metrics:
  target_cycle_time_days: 2
---

## Context

The wishlist feature requires a storage backend that supports
per-user item collections with ordering and persistence.
`;

const MINIMAL_SCHEMA_EXAMPLE = `---
id: PM-200
title: "Fix login redirect loop"
type: bug
status: todo
created: 2026-03-06
updated: 2026-03-06
---
`;

describe("task parser", () => {
  it("parses Section 16 minimal Layer A example", () => {
    const parsed = parseTaskContent(MINIMAL_SCHEMA_EXAMPLE, "schema-16.md");
    expect(parsed.task.id).toBe("PM-200");
    expect(parsed.task.type).toBe("bug");
    expect(parsed.task.status).toBe("todo");
    expect(parsed.body).toBe("");
  });

  it("parses Section 15 full all-layers example", () => {
    const parsed = parseTaskContent(FULL_SCHEMA_EXAMPLE, "schema-15.md");
    expect(parsed.task.id).toBe("PM-101");
    expect(parsed.task.priority).toBe("p1");
    expect(parsed.task.acceptance).toEqual(["Persist items per user", "Support ordered retrieval"]);
    expect(parsed.task.tests_required).toEqual(["Storage repository tests", "Migration smoke test"]);
    expect(parsed.task.origin?.authority_refs).toEqual(["docs/webapp-mvp-plan.md#phase-a"]);
    expect(parsed.task.estimate?.expected_hours).toBe(6);
    expect(parsed.task.execution?.runbook?.length).toBe(4);
    expect(parsed.task.artifacts?.produces?.[1]?.type).toBe("migration");
    expect(parsed.task.governance?.owner).toBe("prashant");
    expect(parsed.task.risk?.level).toBe("medium");
    expect(parsed.body).toContain("## Context");
  });

  it("round-trips parse -> write -> parse and preserves unknown fields", () => {
    const source = `---
id: PM-300
title: "Keep unknown fields"
type: chore
status: todo
created: 2026-03-06
updated: 2026-03-06
priority: p2
x_custom: keep-me
x_flags:
  enabled: true
---
Body line 1
Body line 2
`;

    const first = parseTaskContent(source, "roundtrip.md");
    const serialized = writeTask(first.task, {
      body: first.body,
      raw: first.raw,
    });
    const second = parseTaskContent(serialized, "roundtrip-written.md");

    expect(second.task.id).toBe(first.task.id);
    expect(second.task.priority).toBe(first.task.priority);
    expect(second.body).toBe(first.body);
    expect(second.raw.x_custom).toBe("keep-me");
    expect(second.raw.x_flags).toEqual({ enabled: true });
  });

  it("keeps known field order (Layer A through Layer E) during write", () => {
    const parsed = parseTaskContent(FULL_SCHEMA_EXAMPLE, "ordering.md");
    const serialized = writeTask(parsed.task, { body: parsed.body, raw: parsed.raw });

    const order = [
      "id:",
      "title:",
      "type:",
      "status:",
      "created:",
      "updated:",
      "priority:",
      "track:",
      "assignee:",
      "depends_on:",
      "tags:",
      "delivery:",
      "acceptance:",
      "tests_required:",
      "origin:",
      "complexity:",
      "determinism:",
      "estimate:",
      "resources:",
      "execution:",
      "artifacts:",
      "governance:",
      "risk:",
      "metrics:",
    ];

    let last = -1;
    for (const key of order) {
      const index = serialized.indexOf(key);
      expect(index).toBeGreaterThan(last);
      last = index;
    }
  });

  it("writes to disk when filePath is provided", () => {
    const parsed = parseTaskContent(MINIMAL_SCHEMA_EXAMPLE, "write-file.md");
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-parser-"));
    const filePath = path.join(tempDir, "PM-200.md");

    writeTask(parsed.task, { body: parsed.body, raw: parsed.raw, filePath });

    const readBack = fs.readFileSync(filePath, "utf8");
    expect(readBack).toContain("id: PM-200");
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("emits task.created when writing a new task file with event emitter", () => {
    const parsed = parseTaskContent(MINIMAL_SCHEMA_EXAMPLE, "write-event.md");
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-parser-created-"));
    const filePath = path.join(tempDir, "PM-200.md");
    const emitter = new CoopEventEmitter();
    const events: string[] = [];
    emitter.on("task.created", (event) => {
      events.push(`${event.payload.task_id}:${event.payload.task_type}`);
    });

    writeTask(parsed.task, {
      body: parsed.body,
      raw: parsed.raw,
      filePath,
      eventEmitter: emitter,
    });

    expect(events).toEqual(["PM-200:bug"]);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});

describe("error paths", () => {
  it("throws clear errors for missing or malformed frontmatter", () => {
    expect(() => parseFrontmatterContent("id: PM-1\n", "bad-open.md")).toThrow(
      /missing frontmatter opening delimiter/i,
    );

    expect(() => parseFrontmatterContent("---\nid: PM-1\n", "bad-close.md")).toThrow(
      /missing frontmatter closing delimiter/i,
    );

    expect(() => parseFrontmatterContent("---\nid: [\n---\n", "bad-yaml.md")).toThrow(/invalid YAML frontmatter/i);
  });
});

describe("idea, delivery, and yaml parsers", () => {
  it("parses idea markdown frontmatter", () => {
    const ideaContent = `---
id: IDEA-001
title: "AI travel itinerary generator"
created: 2026-03-06
author: prashant
status: captured
tags: [ai, travel]
source: founder
linked_tasks: []
---

## Problem
Planning is slow.
`;

    const parsed = parseIdeaContent(ideaContent, "idea.md");
    expect(parsed.idea.status).toBe("captured");
    expect(parsed.idea.tags).toEqual(["ai", "travel"]);
    expect(parsed.body).toContain("## Problem");
  });

  it("parses delivery YAML (no markdown body)", () => {
    const deliveryContent = `id: DEL-01
name: MVP
status: planning
target_date: 2026-06-01
started_date: null
delivered_date: null
budget:
  engineering_hours: 200
  cost_usd: 20000
capacity_profiles:
  - backend_team
scope:
  include: [PM-101, PM-102]
  exclude: []
`;

    const parsed = parseDeliveryContent(deliveryContent, "delivery.yml");
    expect(parsed.delivery.id).toBe("DEL-01");
    expect(parsed.delivery.scope.include).toEqual(["PM-101", "PM-102"]);
    expect(parsed.body).toBe("");
  });

  it("parses pure YAML files for track/resource style content", () => {
    const trackYaml = `id: backend
name: Backend Engineering
capacity_profiles: [backend_team]
constraints:
  max_concurrent_tasks: 6
  allowed_types: [feature, bug, chore, spike]
`;

    const parsed = parseYamlContent(trackYaml, "track.yml");
    expect(parsed.id).toBe("backend");
    expect(parsed.name).toBe("Backend Engineering");
  });
});

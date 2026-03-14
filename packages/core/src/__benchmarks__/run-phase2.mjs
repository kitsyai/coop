import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../../..");
const CORE_DIST = path.join(REPO_ROOT, "packages", "core", "dist", "index.js");
const REPORT_PATH = path.join(REPO_ROOT, "docs", "q3_phase2_benchmark_report.md");
const JSON_PATH = path.join(REPO_ROOT, "docs", "q3_phase2_benchmark_results.json");

const SIZES = [100, 1000, 10_000];
const TARGETS = {
  graph_next_proxy_ms: { 100: 20, 1000: 100, 10000: 300 },
  graph_validate_proxy_ms: { 100: 30, 1000: 150, 10000: 500 },
  plan_delivery_proxy_ms: { 100: 50, 1000: 250, 10000: 1000 },
  index_rebuild_ms: { 100: 100, 1000: 500, 10000: 3000 },
};

function ensureCoreDist() {
  if (!fs.existsSync(CORE_DIST)) {
    throw new Error(`Missing ${CORE_DIST}. Run: pnpm --filter @kitsy/coop-core build`);
  }
}

function makeRng(seed = 42) {
  let x = seed >>> 0;
  return () => {
    x = (1664525 * x + 1013904223) >>> 0;
    return x / 0xffffffff;
  };
}

function toIsoDate(value) {
  return value.toISOString().slice(0, 10);
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function measureMs(fn, repeats = 3) {
  const samples = [];
  for (let i = 0; i < repeats; i += 1) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return Number(avg.toFixed(2));
}

function unique(values) {
  return Array.from(new Set(values));
}

async function createFixture(core, size) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `coop-bench-${size}-`));
  const coopDir = path.join(root, ".coop");
  ensureDir(path.join(coopDir, "tasks"));
  ensureDir(path.join(coopDir, "tracks"));
  ensureDir(path.join(coopDir, "resources"));
  ensureDir(path.join(coopDir, "deliveries"));

  const { writeTask, writeYamlFile } = core;
  const today = toIsoDate(new Date("2026-03-12T00:00:00.000Z"));
  const rng = makeRng(size * 11 + 7);

  writeYamlFile(path.join(coopDir, "tracks", "backend.yml"), {
    id: "backend",
    name: "Backend",
    capacity_profiles: ["backend_team"],
    constraints: {
      max_concurrent_tasks: Math.max(6, Math.ceil(size / 150)),
      allowed_types: ["feature", "bug", "chore", "spike", "epic"],
    },
  });

  const teamSize = Math.max(3, Math.ceil(size / 250));
  const members = [];
  for (let i = 1; i <= teamSize; i += 1) {
    members.push({
      id: `dev${i}`,
      hours_per_week: 40,
    });
  }
  writeYamlFile(path.join(coopDir, "resources", "backend_team.yml"), {
    id: "backend_team",
    type: "human",
    members,
    overhead: {
      meetings_percent: 15,
      context_switch_percent: 10,
    },
  });

  const ids = [];
  const layerSize = 25;
  for (let i = 1; i <= size; i += 1) {
    const id = `T-${i}`;
    ids.push(id);
    const deps = [];
    const layer = Math.floor((i - 1) / layerSize);
    if (layer > 0) {
      const picks = 1 + Math.floor(rng() * 3);
      for (let pick = 0; pick < picks; pick += 1) {
        const back = 1 + Math.floor(rng() * Math.min(2, layer));
        const depLayer = Math.max(0, layer - back);
        const low = depLayer * layerSize + 1;
        const high = Math.min(depLayer * layerSize + layerSize, i - 1);
        const depId = low + Math.floor(rng() * Math.max(1, high - low + 1));
        if (depId < i) deps.push(`T-${depId}`);
      }
    }
    const depends_on = unique(deps).slice(0, 3);

    const effort = 4 + Math.floor(rng() * 20);
    const optimistic = Math.max(1, Math.floor(effort * 0.6));
    const expected = effort;
    const pessimistic = Math.ceil(effort * 1.5);
    const status = i <= Math.floor(size * 0.1) ? "done" : i <= Math.floor(size * 0.15) ? "in_progress" : "todo";

    const task = {
      id,
      title: `Synthetic Task ${i}`,
      type: "feature",
      status,
      created: today,
      updated: today,
      priority: i % 7 === 0 ? "p1" : "p2",
      track: "backend",
      depends_on,
      estimate: {
        optimistic_hours: optimistic,
        expected_hours: expected,
        pessimistic_hours: pessimistic,
      },
      resources: {
        human_hours: expected,
      },
    };

    writeTask(task, {
      filePath: path.join(coopDir, "tasks", `${id}.md`),
      body: `Benchmark fixture task ${i}.`,
    });
  }

  writeYamlFile(path.join(coopDir, "deliveries", "MVP.yml"), {
    id: "MVP",
    name: "MVP",
    status: "planning",
    target_date: "2026-08-31",
    started_date: null,
    delivered_date: null,
    budget: {
      engineering_hours: size * 24,
      cost_usd: null,
    },
    capacity_profiles: ["backend_team"],
    scope: {
      include: ids,
      exclude: [],
    },
  });

  return { root, coopDir };
}

function targetStatus(actual, threshold) {
  if (actual == null) return "PENDING";
  return actual <= threshold ? "PASS" : "FAIL";
}

function markdownTable(headers, rows) {
  const head = `| ${headers.join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
  return [head, sep, body].join("\n");
}

async function run() {
  ensureCoreDist();
  const core = await import(`file://${CORE_DIST.replace(/\\/g, "/")}`);
  const {
    analyze_feasibility,
    load_graph,
    partition_by_readiness,
    schedule_next,
    topological_sort,
    validate_graph,
  } = core;

  const benchmarkRows = [];
  const summaryRows = [];
  const details = [];

  for (const size of SIZES) {
    const fixture = await createFixture(core, size);
    try {
      const graphLoad = measureMs(() => {
        load_graph(fixture.coopDir);
      }, 3);

      const graph = load_graph(fixture.coopDir);
      const topological = measureMs(() => {
        topological_sort(graph);
      }, 5);
      const readiness = measureMs(() => {
        partition_by_readiness(graph);
      }, 5);
      const graphValidate = measureMs(() => {
        validate_graph(graph);
      }, 5);
      const schedule = measureMs(() => {
        schedule_next(graph, { delivery: "MVP", today: "2026-03-12", limit: 25 });
      }, 5);
      const feasibility = measureMs(() => {
        analyze_feasibility("MVP", graph, "2026-03-12");
      }, 3);

      const graphNextProxy = Number((graphLoad + readiness + schedule).toFixed(2));
      const graphValidateProxy = Number((graphLoad + graphValidate).toFixed(2));
      const planDeliveryProxy = Number((graphLoad + feasibility).toFixed(2));
      const indexRebuild = null;

      details.push({
        size,
        graph_load_ms: graphLoad,
        topological_sort_ms: topological,
        readiness_ms: readiness,
        graph_validate_ms: graphValidate,
        schedule_next_ms: schedule,
        feasibility_ms: feasibility,
        graph_next_proxy_ms: graphNextProxy,
        graph_validate_proxy_ms: graphValidateProxy,
        plan_delivery_proxy_ms: planDeliveryProxy,
        index_rebuild_ms: indexRebuild,
      });

      benchmarkRows.push([
        size.toLocaleString(),
        graphLoad.toFixed(2),
        topological.toFixed(2),
        readiness.toFixed(2),
        graphValidate.toFixed(2),
        schedule.toFixed(2),
        feasibility.toFixed(2),
      ]);

      const nextTarget = TARGETS.graph_next_proxy_ms[size];
      const validateTarget = TARGETS.graph_validate_proxy_ms[size];
      const planTarget = TARGETS.plan_delivery_proxy_ms[size];
      const indexTarget = TARGETS.index_rebuild_ms[size];

      summaryRows.push([
        size.toLocaleString(),
        `${graphNextProxy.toFixed(2)} / ${nextTarget} (${targetStatus(graphNextProxy, nextTarget)})`,
        `${graphValidateProxy.toFixed(2)} / ${validateTarget} (${targetStatus(graphValidateProxy, validateTarget)})`,
        `${planDeliveryProxy.toFixed(2)} / ${planTarget} (${targetStatus(planDeliveryProxy, planTarget)})`,
        `N/A / ${indexTarget} (PENDING)`,
      ]);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  }

  const now = new Date().toISOString();
  const report = [
    "# Q.3 Phase 2 Benchmark Report",
    "",
    `Generated: ${now}`,
    "",
    "## Raw Timings (ms)",
    "",
    markdownTable(
      ["Task Count", "Graph Load", "Topological Sort", "Readiness", "Graph Validate", "Schedule Next", "Feasibility"],
      benchmarkRows,
    ),
    "",
    "## Spec Target Comparison",
    "",
    "_Proxy formulas:_",
    "- `coop graph next`: graph load + readiness + schedule next",
    "- `coop graph validate`: graph load + graph validate",
    "- `coop plan delivery`: graph load + feasibility",
    "- `index rebuild`: pending (Phase 3.4 indexing not implemented yet)",
    "",
    markdownTable(
      ["Task Count", "Graph Next (actual/target)", "Graph Validate (actual/target)", "Plan Delivery (actual/target)", "Index Rebuild (actual/target)"],
      summaryRows,
    ),
    "",
    "## Notes",
    "",
    "- Dataset generator creates realistic DAG-like dependency patterns with average dependencies near 3.",
    "- Benchmarks run on synthetic fixtures in temp directories and are intended for regression tracking.",
    "- Index rebuild target is intentionally pending until Prompt 3.4 lands.",
    "",
  ].join("\n");

  fs.writeFileSync(REPORT_PATH, report, "utf8");
  fs.writeFileSync(
    JSON_PATH,
    JSON.stringify(
      {
        generated_at: now,
        targets: TARGETS,
        results: details,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log(`Benchmark report written: ${REPORT_PATH}`);
  console.log(`Raw benchmark JSON: ${JSON_PATH}`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

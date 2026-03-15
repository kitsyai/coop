import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIST = path.resolve(HERE, "../../dist/index.js");

if (!fs.existsSync(CORE_DIST)) {
  throw new Error(`Missing ${CORE_DIST}. Run: pnpm --filter @kitsy/coop-core build`);
}

const { build_graph, monte_carlo_forecast } = await import(pathToFileURL(CORE_DIST).href);

function makeTask(id, dependsOn = []) {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status: "todo",
    created: "2026-03-10",
    updated: "2026-03-10",
    track: "backend",
    depends_on: dependsOn,
    complexity: "small",
    estimate: {
      optimistic_hours: 2,
      expected_hours: 4,
      pessimistic_hours: 8,
    },
  };
}

function fixture(taskCount) {
  const tasks = [];
  for (let i = 0; i < taskCount; i += 1) {
    tasks.push(makeTask(`T-${i + 1}`));
  }

  const delivery = {
    id: "DEL-BENCH-1",
    name: "Bench Delivery",
    status: "planning",
    target_date: "2026-12-31",
    started_date: null,
    delivered_date: null,
    budget: { engineering_hours: 5000 },
    capacity_profiles: ["backend_team"],
    scope: {
      include: tasks.map((task) => task.id),
      exclude: [],
    },
  };

  const track = {
    id: "backend",
    name: "Backend",
    capacity_profiles: ["backend_team"],
    constraints: {
      max_concurrent_tasks: 50,
    },
  };

  const resource = {
    id: "backend_team",
    type: "human",
    members: [{ id: "dev1", hours_per_week: 400 }],
    overhead: {
      meetings_percent: 0,
      context_switch_percent: 0,
    },
  };

  const graph = build_graph(tasks, {
    tracks: new Map([[track.id, track]]),
    resources: new Map([[resource.id, resource]]),
    deliveries: new Map([[delivery.id, delivery]]),
  });

  return { delivery, graph };
}

async function runBenchmark(label, delivery, graph, options) {
  const started = Date.now();
  const result = await monte_carlo_forecast(delivery, graph, options);
  const elapsed = Date.now() - started;
  return {
    label,
    elapsed,
    p50: result.p50,
    successfulIterations: result.successful_iterations,
  };
}

const { delivery, graph } = fixture(200);
const iterations = 4000;
const today = "2026-03-10";
const seed = 424242;

const single = await runBenchmark("single", delivery, graph, {
  iterations,
  workers: 1,
  today,
  seed,
});
const parallel = await runBenchmark("parallel", delivery, graph, {
  iterations,
  workers: 4,
  today,
  seed,
});

console.log("Phase 5 Monte Carlo benchmark");
console.log(`Iterations: ${iterations}`);
console.log(`Single-thread: ${single.elapsed}ms | p50=${single.p50} | success=${single.successfulIterations}`);
console.log(`Parallel: ${parallel.elapsed}ms | p50=${parallel.p50} | success=${parallel.successfulIterations}`);
if (single.elapsed > 0) {
  console.log(`Speedup: ${(single.elapsed / Math.max(1, parallel.elapsed)).toFixed(2)}x`);
}

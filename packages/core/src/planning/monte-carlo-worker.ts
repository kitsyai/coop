import { parentPort, workerData } from "node:worker_threads";

import type { MonteCarloWorkerPayload } from "./simulator";
import { run_monte_carlo_chunk } from "./simulator";

const payload = workerData as MonteCarloWorkerPayload;

const offsets = run_monte_carlo_chunk(payload.delivery, payload.graph, {
  today: payload.today,
  iterations: payload.iterations,
  start_index: payload.start_index,
  seed: payload.seed,
});

parentPort?.postMessage(offsets);

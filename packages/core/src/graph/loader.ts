import { IndexManager } from "../index/index-manager";
import type { TaskGraph } from "./types";

export function load_graph(coopDir: string): TaskGraph {
  const index = new IndexManager(coopDir);
  const status = index.status();

  if (status.exists && !status.stale) {
    const cached = index.load_indexed_graph();
    if (cached) return cached;
  }

  if (!status.exists) {
    return index.build_full_index();
  }
  return index.update_incremental(status.changed_files);
}

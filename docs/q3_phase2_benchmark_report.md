# Q.3 Phase 2 Benchmark Report

Generated: 2026-03-12T07:13:30.819Z

## Raw Timings (ms)

| Task Count | Graph Load | Topological Sort | Readiness | Graph Validate | Schedule Next | Feasibility |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | 80.90 | 0.45 | 0.11 | 0.72 | 2.75 | 6.59 |
| 1,000 | 478.84 | 4.83 | 0.35 | 3.62 | 10.55 | 21.35 |
| 10,000 | 5470.71 | 60.30 | 2.71 | 24.41 | 101.69 | 203.51 |

## Spec Target Comparison

_Proxy formulas:_
- `coop graph next`: graph load + readiness + schedule next
- `coop graph validate`: graph load + graph validate
- `coop plan delivery`: graph load + feasibility
- `index rebuild`: pending (Phase 3.4 indexing not implemented yet)

| Task Count | Graph Next (actual/target) | Graph Validate (actual/target) | Plan Delivery (actual/target) | Index Rebuild (actual/target) |
| --- | --- | --- | --- | --- |
| 100 | 83.76 / 20 (FAIL) | 81.62 / 30 (FAIL) | 87.49 / 50 (FAIL) | N/A / 100 (PENDING) |
| 1,000 | 489.74 / 100 (FAIL) | 482.46 / 150 (FAIL) | 500.19 / 250 (FAIL) | N/A / 500 (PENDING) |
| 10,000 | 5575.11 / 300 (FAIL) | 5495.12 / 500 (FAIL) | 5674.22 / 1000 (FAIL) | N/A / 3000 (PENDING) |

## Notes

- Dataset generator creates realistic DAG-like dependency patterns with average dependencies near 3.
- Benchmarks run on synthetic fixtures in temp directories and are intended for regression tracking.
- Index rebuild target is intentionally pending until Prompt 3.4 lands.

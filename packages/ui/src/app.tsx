import { useEffect, useMemo, useState } from "react";
import dagre from "dagre";

import type { UiDelivery, UiGraphEdge, UiGraphNode, UiSnapshot, UiTask } from "./types";

type TabKey = "dashboard" | "kanban" | "delivery" | "graph";

type FetchState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; snapshot: UiSnapshot };

type LayoutNode = UiGraphNode & { x: number; y: number; width: number; height: number };
type LayoutEdge = UiGraphEdge & { points: Array<{ x: number; y: number }> };

const STATUS_ORDER = ["todo", "blocked", "in_progress", "in_review", "done", "canceled"];
const TAB_LABELS: Record<TabKey, string> = {
  dashboard: "Dashboard",
  kanban: "Kanban",
  delivery: "Delivery",
  graph: "Graph"
};

function classNames(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

function healthTone(health: UiDelivery["health"]): string {
  if (health === "healthy") return "bg-moss/15 text-moss border-moss/30";
  if (health === "warning") return "bg-accent/12 text-accent border-accent/30";
  return "bg-red-100 text-red-700 border-red-300";
}

function statusTone(status: string): string {
  if (status === "done") return "bg-moss/15 text-moss";
  if (status === "in_progress" || status === "in_review") return "bg-accent/12 text-accent";
  if (status === "blocked") return "bg-red-100 text-red-700";
  return "bg-steel/10 text-steel";
}

function chartPath(points: Array<{ x: number; y: number }>): string {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
}

function buildLinePoints(points: Array<{ label: string; remaining: number }>, width: number, height: number) {
  if (points.length === 0) return [];
  const maxValue = Math.max(...points.map((point) => point.remaining), 1);
  return points.map((point, index) => ({
    x: points.length === 1 ? width / 2 : (index / (points.length - 1)) * width,
    y: height - (point.remaining / maxValue) * height
  }));
}

function layoutGraph(nodes: UiGraphNode[], edges: UiGraphEdge[]) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 72, marginx: 24, marginy: 24 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) {
    graph.setNode(node.id, { width: 180, height: 76 });
  }
  for (const edge of edges) {
    graph.setEdge(edge.from, edge.to);
  }
  dagre.layout(graph);

  const layoutNodes: LayoutNode[] = nodes.map((node) => {
    const position = graph.node(node.id);
    return {
      ...node,
      x: position?.x ?? 0,
      y: position?.y ?? 0,
      width: 180,
      height: 76
    };
  });
  const layoutEdges: LayoutEdge[] = edges.map((edge) => ({
    ...edge,
    points: (graph.edge(edge.from, edge.to)?.points ?? []) as Array<{ x: number; y: number }>
  }));
  const width = Math.max(...layoutNodes.map((node) => node.x + node.width / 2), 960);
  const height = Math.max(...layoutNodes.map((node) => node.y + node.height / 2), 520);
  return { nodes: layoutNodes, edges: layoutEdges, width, height };
}

function MetricCard(props: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-3xl border border-black/8 bg-white/80 p-5 shadow-panel backdrop-blur">
      <div className="text-xs uppercase tracking-[0.22em] text-steel">{props.label}</div>
      <div className="mt-3 text-3xl font-semibold text-ink">{props.value}</div>
      {props.note ? <div className="mt-2 text-sm text-steel">{props.note}</div> : null}
    </div>
  );
}

function BurndownChart(props: { points: Array<{ label: string; remaining: number }> }) {
  const width = 480;
  const height = 180;
  const points = buildLinePoints(props.points, width, height);
  return (
    <div className="rounded-3xl border border-black/8 bg-white/80 p-5 shadow-panel">
      <div>
        <div className="text-xs uppercase tracking-[0.22em] text-steel">Burndown</div>
        <div className="mt-1 text-sm text-steel">Remaining delivery scope over recorded completions.</div>
      </div>
      <svg viewBox={`0 0 ${width} ${height + 28}`} className="mt-5 h-56 w-full overflow-visible">
        <path d={chartPath(points)} fill="none" stroke="#d96b2b" strokeWidth="3" strokeLinecap="round" />
        {points.map((point, index) => (
          <g key={`${props.points[index]?.label}-${point.x}`}>
            <circle cx={point.x} cy={point.y} r="5" fill="#29594a" />
            <text x={point.x} y={height + 18} textAnchor="middle" className="fill-steel text-[10px]">
              {props.points[index]?.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function GraphCanvas(props: { nodes: UiGraphNode[]; edges: UiGraphEdge[]; criticalPath?: string[] }) {
  const { nodes, edges, width, height } = useMemo(() => layoutGraph(props.nodes, props.edges), [props.edges, props.nodes]);
  const critical = new Set(props.criticalPath ?? []);
  return (
    <div className="overflow-auto rounded-3xl border border-black/8 bg-white/85 p-4 shadow-panel">
      <svg viewBox={`0 0 ${width} ${height}`} className="min-h-[540px] min-w-[960px]">
        {edges.map((edge) => (
          <polyline
            key={`${edge.from}-${edge.to}`}
            points={edge.points.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke={critical.has(edge.from) && critical.has(edge.to) ? "#d96b2b" : "#8a94a3"}
            strokeWidth={critical.has(edge.from) && critical.has(edge.to) ? 3.5 : 2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {nodes.map((node) => {
          const x = node.x - node.width / 2;
          const y = node.y - node.height / 2;
          return (
            <g key={node.id} transform={`translate(${x}, ${y})`}>
              <rect
                rx="20"
                ry="20"
                width={node.width}
                height={node.height}
                fill={critical.has(node.id) ? "#fff2e8" : "white"}
                stroke={critical.has(node.id) ? "#d96b2b" : "#d4d4d8"}
                strokeWidth={critical.has(node.id) ? 3 : 1.5}
              />
              <text x="18" y="24" className="fill-steel text-[10px] uppercase tracking-[0.18em]">
                {node.status.replace(/_/g, " ")}
              </text>
              <text x="18" y="45" className="fill-ink text-[14px] font-semibold">
                {node.id}
              </text>
              <text x="18" y="62" className="fill-steel text-[12px]">
                {node.title.slice(0, 22)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DashboardPage(props: { snapshot: UiSnapshot }) {
  const atRisk = props.snapshot.deliveries.filter((delivery) => delivery.health === "at-risk").length;
  const warning = props.snapshot.deliveries.filter((delivery) => delivery.health === "warning").length;
  return (
    <div className="space-y-6">
      <section className="grid card-grid gap-4">
        {props.snapshot.statusCounts.map((entry) => (
          <MetricCard key={entry.status} label={entry.status.replace(/_/g, " ")} value={String(entry.count)} />
        ))}
      </section>
      <section className="grid metric-grid gap-4">
        <MetricCard label="Velocity" value={`${props.snapshot.velocity.tasksPerWeek}/wk`} note={`${props.snapshot.velocity.hoursPerWeek}h per week`} />
        <MetricCard label="Trend" value={props.snapshot.velocity.trend} note={`Accuracy ratio ${props.snapshot.velocity.accuracyRatio}`} />
        <MetricCard label="At Risk" value={String(atRisk)} note={`${warning} deliveries in warning state`} />
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        {props.snapshot.deliveries.map((delivery) => (
          <article key={delivery.id} className="rounded-3xl border border-black/8 bg-white/80 p-6 shadow-panel">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-steel">{delivery.id}</div>
                <h2 className="mt-2 text-2xl font-semibold">{delivery.name}</h2>
              </div>
              <span className={classNames("rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em]", healthTone(delivery.health))}>
                {delivery.health}
              </span>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 text-sm text-steel">
              <div>
                <div>Target</div>
                <div className="mt-1 font-medium text-ink">{delivery.targetDate ?? "-"}</div>
              </div>
              <div>
                <div>Projected</div>
                <div className="mt-1 font-medium text-ink">{delivery.projectedDate ?? "-"}</div>
              </div>
              <div>
                <div>Completion</div>
                <div className="mt-1 font-medium text-ink">{formatPercent(delivery.completionPercent)}</div>
              </div>
              <div>
                <div>Open Risks</div>
                <div className="mt-1 font-medium text-ink">{delivery.riskMessages.length}</div>
              </div>
            </div>
            <div className="mt-5 h-2 rounded-full bg-stone-200">
              <div className="h-2 rounded-full bg-gradient-to-r from-moss to-accent" style={{ width: `${Math.min(delivery.completionPercent, 100)}%` }} />
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

function KanbanPage(props: { tasks: UiTask[] }) {
  return (
    <div className="grid gap-4 xl:grid-cols-6">
      {STATUS_ORDER.map((status) => {
        const tasks = props.tasks.filter((task) => task.status === status);
        return (
          <section key={status} className="rounded-3xl border border-black/8 bg-white/75 p-4 shadow-panel">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-steel">{status.replace(/_/g, " ")}</h2>
              <span className="rounded-full bg-stone-100 px-2 py-1 text-xs text-steel">{tasks.length}</span>
            </div>
            <div className="mt-4 space-y-3">
              {tasks.map((task) => (
                <article key={task.id} className="rounded-2xl border border-black/8 bg-paper/70 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-mono text-xs text-steel">{task.id}</div>
                    <span className={classNames("rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]", statusTone(task.status))}>
                      {task.status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-ink">{task.title}</div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-steel">
                    {task.track ? <span className="rounded-full bg-white px-2 py-1">{task.track}</span> : null}
                    {task.priority ? <span className="rounded-full bg-white px-2 py-1">{task.priority}</span> : null}
                    {task.deliveryIds.map((deliveryId) => (
                      <span key={`${task.id}-${deliveryId}`} className="rounded-full bg-white px-2 py-1">
                        {deliveryId}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
              {tasks.length === 0 ? <div className="rounded-2xl border border-dashed border-black/10 px-3 py-6 text-center text-sm text-steel">No tasks</div> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function DeliveryPage(props: { deliveries: UiDelivery[]; graph: UiSnapshot["graph"] }) {
  const [selectedId, setSelectedId] = useState<string>(props.deliveries[0]?.id ?? "");
  const selected = props.deliveries.find((delivery) => delivery.id === selectedId) ?? props.deliveries[0];
  const criticalNodeIds = new Set(selected?.criticalPath ?? []);
  const nodes = criticalNodeIds.size > 0 ? props.graph.nodes.filter((node) => criticalNodeIds.has(node.id)) : props.graph.nodes;
  const edges = criticalNodeIds.size > 0
    ? props.graph.edges.filter((edge) => criticalNodeIds.has(edge.from) && criticalNodeIds.has(edge.to))
    : props.graph.edges;

  if (!selected) {
    return <div className="rounded-3xl border border-dashed border-black/10 p-8 text-center text-steel">No deliveries available.</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="text-xs uppercase tracking-[0.22em] text-steel">Delivery Focus</div>
          <h2 className="mt-2 text-3xl font-semibold">{selected.name}</h2>
        </div>
        <label className="text-sm text-steel">
          Delivery
          <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)} className="mt-2 block rounded-2xl border border-black/10 bg-white px-4 py-3 text-ink">
            {props.deliveries.map((delivery) => (
              <option key={delivery.id} value={delivery.id}>
                {delivery.id} - {delivery.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="grid metric-grid gap-4">
        <MetricCard label="Completion" value={formatPercent(selected.completionPercent)} note={`${selected.completedTasks}/${selected.totalTasks} tasks done`} />
        <MetricCard label="Schedule" value={selected.projectedDate ?? "-"} note={`Target ${selected.targetDate ?? "-"}`} />
        <MetricCard label="Effort" value={`${selected.requiredHours}h`} note={selected.budgetHours ? `Budget ${selected.budgetHours}h` : "No budget set"} />
      </section>
      <div className="grid gap-6 xl:grid-cols-[1.1fr,0.9fr]">
        <BurndownChart points={selected.burndown} />
        <section className="rounded-3xl border border-black/8 bg-white/80 p-5 shadow-panel">
          <div className="text-xs uppercase tracking-[0.22em] text-steel">Critical Path</div>
          <div className="mt-4 flex flex-wrap gap-3">
            {selected.criticalPath.map((taskId) => (
              <span key={taskId} className="rounded-full border border-accent/30 bg-accent/10 px-3 py-2 text-sm font-medium text-accent">
                {taskId}
              </span>
            ))}
          </div>
          <div className="mt-6 space-y-3">
            <div className="text-xs uppercase tracking-[0.22em] text-steel">Risk Signals</div>
            {selected.riskMessages.length === 0 ? (
              <div className="rounded-2xl bg-moss/8 px-4 py-3 text-sm text-moss">No active risks detected.</div>
            ) : (
              selected.riskMessages.map((risk) => (
                <div key={risk} className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
                  {risk}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      <section className="rounded-3xl border border-black/8 bg-white/80 p-5 shadow-panel">
        <div className="text-xs uppercase tracking-[0.22em] text-steel">Capacity Pressure</div>
        <div className="mt-4 space-y-4">
          {selected.utilization.map((item) => (
            <div key={item.track}>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-ink">{item.track}</span>
                <span className="text-steel">{item.allocatedHours}h / {item.capacityHours}h</span>
              </div>
              <div className="mt-2 h-3 rounded-full bg-stone-200">
                <div className={classNames("h-3 rounded-full", item.utilization >= 100 ? "bg-red-500" : item.utilization >= 85 ? "bg-accent" : "bg-moss")} style={{ width: `${Math.min(item.utilization, 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>
      {selected.criticalPath.length > 0 ? <GraphCanvas nodes={nodes} edges={edges} criticalPath={selected.criticalPath} /> : null}
    </div>
  );
}

function GraphPage(props: { snapshot: UiSnapshot }) {
  const [filter, setFilter] = useState<string>("all");
  const selectedDelivery = props.snapshot.deliveries.find((delivery) => delivery.id === filter);
  const nodeSet = filter === "all" ? null : new Set(props.snapshot.tasks.filter((task) => task.deliveryIds.includes(filter)).map((task) => task.id));
  const nodes = nodeSet ? props.snapshot.graph.nodes.filter((node) => nodeSet.has(node.id)) : props.snapshot.graph.nodes;
  const edges = nodeSet ? props.snapshot.graph.edges.filter((edge) => nodeSet.has(edge.from) && nodeSet.has(edge.to)) : props.snapshot.graph.edges;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="text-xs uppercase tracking-[0.22em] text-steel">Dependency Graph</div>
          <h2 className="mt-2 text-3xl font-semibold">Task network viewer</h2>
        </div>
        <label className="text-sm text-steel">
          Scope
          <select value={filter} onChange={(event) => setFilter(event.target.value)} className="mt-2 block rounded-2xl border border-black/10 bg-white px-4 py-3 text-ink">
            <option value="all">All tasks</option>
            {props.snapshot.deliveries.map((delivery) => (
              <option key={delivery.id} value={delivery.id}>{delivery.id}</option>
            ))}
          </select>
        </label>
      </div>
      <GraphCanvas nodes={nodes} edges={edges} criticalPath={selectedDelivery?.criticalPath} />
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [state, setState] = useState<FetchState>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    fetch("/__coop/data")
      .then(async (response) => {
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message ?? `Request failed with ${response.status}`);
        }
        return response.json() as Promise<UiSnapshot>;
      })
      .then((snapshot) => {
        if (!active) return;
        setState({ kind: "ready", snapshot });
      })
      .catch((error) => {
        if (!active) return;
        setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="rounded-[2rem] border border-black/8 bg-white/70 px-6 py-6 shadow-panel backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="text-xs uppercase tracking-[0.28em] text-steel">COOP Intelligence</div>
              <h1 className="mt-2 text-4xl font-semibold tracking-tight text-ink">Local delivery dashboard</h1>
              <p className="mt-2 max-w-2xl text-sm text-steel">
                Read-only visibility over task status, delivery feasibility, capacity pressure, and dependency structure.
              </p>
            </div>
            {state.kind === "ready" ? (
              <div className="rounded-2xl bg-ink px-4 py-3 text-sm text-white">
                <div className="font-mono text-xs uppercase tracking-[0.18em] text-sand">Repo</div>
                <div className="mt-1">{state.snapshot.repoRoot}</div>
              </div>
            ) : null}
          </div>
          <nav className="mt-6 flex flex-wrap gap-3">
            {(Object.keys(TAB_LABELS) as TabKey[]).map((entry) => (
              <button key={entry} type="button" onClick={() => setTab(entry)} className={classNames("rounded-full px-4 py-2 text-sm font-semibold transition", tab === entry ? "bg-ink text-white" : "bg-white text-steel hover:bg-stone-100")}>
                {TAB_LABELS[entry]}
              </button>
            ))}
          </nav>
        </header>

        {state.kind === "loading" ? (
          <section className="rounded-[2rem] border border-black/8 bg-white/80 p-10 text-center shadow-panel">
            <div className="text-lg font-semibold">Loading COOP index...</div>
          </section>
        ) : null}

        {state.kind === "error" ? (
          <section className="rounded-[2rem] border border-red-200 bg-red-50 p-10 shadow-panel">
            <div className="text-lg font-semibold text-red-700">Unable to load dashboard</div>
            <div className="mt-3 text-sm text-red-700">{state.message}</div>
          </section>
        ) : null}

        {state.kind === "ready" ? (
          <section className="space-y-6">
            {tab === "dashboard" ? <DashboardPage snapshot={state.snapshot} /> : null}
            {tab === "kanban" ? <KanbanPage tasks={state.snapshot.tasks} /> : null}
            {tab === "delivery" ? <DeliveryPage deliveries={state.snapshot.deliveries} graph={state.snapshot.graph} /> : null}
            {tab === "graph" ? <GraphPage snapshot={state.snapshot} /> : null}
          </section>
        ) : null}
      </div>
    </main>
  );
}

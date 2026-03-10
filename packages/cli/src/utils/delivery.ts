import type { Delivery, TaskGraph } from "@kitsy/coop-core";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function resolveDelivery(graph: TaskGraph, input: string): Delivery {
  const direct = graph.deliveries.get(input);
  if (direct) return direct;

  const target = normalize(input);
  const byId = Array.from(graph.deliveries.values()).find((delivery) => normalize(delivery.id) === target);
  if (byId) return byId;

  const byName = Array.from(graph.deliveries.values()).filter((delivery) => normalize(delivery.name) === target);
  if (byName.length === 1) {
    return byName[0] as Delivery;
  }
  if (byName.length > 1) {
    throw new Error(`Multiple deliveries match '${input}'. Use delivery id instead.`);
  }

  throw new Error(`Delivery '${input}' not found.`);
}


export type WorkItemEntity = "task" | "idea";

export function resolveOptionalEntityArg(
  first: string,
  second: string | undefined,
  allowed: WorkItemEntity[],
  fallback: WorkItemEntity,
): { entity: WorkItemEntity; id: string } {
  const normalizedFirst = first.trim().toLowerCase();
  if ((allowed as string[]).includes(normalizedFirst) && second?.trim()) {
    return { entity: normalizedFirst as WorkItemEntity, id: second.trim() };
  }
  return { entity: fallback, id: first.trim() };
}

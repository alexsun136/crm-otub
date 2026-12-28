export type DirectionLine = {
  direction_id?: string | undefined;
  direction_name?: string | undefined;
  direction_order?: number | undefined;
  service_order?: number | undefined;
  service_id?: string | undefined;
};

/** Stable grouping uses stored catalog order; manual positions follow catalog services. */
export function frameworkGroups<T extends DirectionLine>(
  lines: T[],
): { name: string; lines: T[] }[] {
  const groups = new Map<string, { name: string; order: number; lines: T[] }>();
  for (const line of lines) {
    const name = line.direction_name?.trim() || "Направление не выбрано";
    const key = name.toLocaleLowerCase("ru");
    const group = groups.get(key) ?? {
      name,
      order: line.direction_order ?? Number.MAX_SAFE_INTEGER,
      lines: [],
    };
    group.lines.push(line);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      name: group.name,
      lines: [...group.lines].sort(
        (a, b) =>
          (a.service_order ?? Number.MAX_SAFE_INTEGER) -
          (b.service_order ?? Number.MAX_SAFE_INTEGER),
      ),
    }));
}

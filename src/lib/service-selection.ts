import type { Line, Service, ServiceDirection } from './crm-types';
import { serviceLine } from './crm-rules';

export type SelectionService = Pick<Service, 'id' | 'direction_id' | 'name' | 'price' | 'hours' | 'unit' | 'currency' | 'issued_documents'>;
export type SelectionDirection = Pick<ServiceDirection, 'id' | 'parent_id'>;

/** Selecting a direction includes every descendant, independent of the text filter. */
export function branchIds(directions: SelectionDirection[], root: string): Set<string> {
  const ids = new Set([root]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const direction of directions) {
      if (direction.parent_id && ids.has(direction.parent_id) && !ids.has(direction.id)) {
        ids.add(direction.id); changed = true;
      }
    }
  }
  return ids;
}

// Positions are snapshots without a catalog ID. Ignore price and quantity so local edits survive.
export function lineKey(line: Line): string {
  return JSON.stringify([line.name.trim().toLocaleLowerCase('ru'), line.hours, line.doc.trim(), line.unit.trim(), line.currency.trim()]);
}

export function addedServiceIds(services: SelectionService[], items: Line[]): Set<string> {
  const keys = new Set(items.map(lineKey));
  return new Set(services.filter(service => keys.has(lineKey(serviceLine(service)))).map(service => service.id));
}

export function appendServices(items: Line[], services: SelectionService[], framework: boolean): Line[] {
  const result = items.filter(item => item.name.trim() !== '');
  const keys = new Set(result.map(lineKey));
  for (const service of services) {
    const line = { ...serviceLine(service), quantity: framework ? 0 : 1 };
    const key = lineKey(line);
    if (!keys.has(key)) { result.push(line); keys.add(key); }
  }
  return result;
}
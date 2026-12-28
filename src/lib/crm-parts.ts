import type { CrmData, CrmPartPayload } from "./crm-types";

/** Склеивает части CRM в общий снимок и собирает предупреждения о том, что не загрузилось. */
export function mergeCrmParts(payloads: readonly CrmPartPayload[]): CrmData {
  const merged = { warnings: [] as string[] } as CrmData;
  for (const payload of payloads) {
    Object.assign(merged, payload.data);
    merged.warnings = [...(merged.warnings ?? []), ...payload.warnings];
  }
  return merged;
}

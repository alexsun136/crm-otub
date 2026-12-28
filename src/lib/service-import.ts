import {
  issuedDocumentOptions,
  openDirectionIds,
  serviceSchema,
  type ServiceInput,
} from "./crm-rules";
import type { SheetRow } from "./xlsx";

type ImportDirection = {
  id: string;
  name: string;
  parent_id: string | null;
  training: boolean;
  status: string;
};
export type ServiceImportResult = { services: ServiceInput[]; errors: string[]; skipped: number };
export const importLimit = 1000;
export const importColumns = [
  "Направление",
  "Название",
  "Описание",
  "Цена",
  "Часы",
  "Выдаваемые документы",
  "Ед. измерения",
] as const;

const norm = (value: string) => value.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
const headers = {
  direction: "направлен",
  name: "назван",
  description: "описан",
  price: "цена",
  hours: "час",
  issued: "выдаваем",
  unit: "ед",
} as const;
const numberOf = (value: string) => {
  const cleaned = value
    .replace(/[\s\u00a0₽]/g, "")
    .replace(/руб\.?/i, "")
    .replace(",", ".");
  return cleaned === "" ? null : Number(cleaned);
};

/**
 * Turns the rows of an Excel sheet into service cards. The direction decides the card: only «Обучение» and its
 * sub-directions take hours and issued documents. A row with a mistake is reported and left out; a service that
 * already exists in the same direction is skipped, so the same file can be loaded twice safely.
 */
export function parseServiceImport(
  rows: SheetRow[],
  directions: ImportDirection[],
  existing: { direction_id: string; name: string }[],
): ServiceImportResult {
  const head = rows[0]?.cells.map(norm) ?? [];
  const column = (key: keyof typeof headers) =>
    head.findIndex((cell) => cell.startsWith(headers[key]));
  const at = {
    direction: column("direction"),
    name: column("name"),
    description: column("description"),
    price: column("price"),
    hours: column("hours"),
    issued: column("issued"),
    unit: column("unit"),
  };
  if (at.direction < 0 || at.name < 0 || at.price < 0)
    return {
      services: [],
      skipped: 0,
      errors: [
        "В первой строке должны быть заголовки столбцов: «Направление», «Название» и «Цена». Скачайте шаблон и заполните его.",
      ],
    };
  const open = openDirectionIds(directions);
  const find = (text: string): ImportDirection | "ambiguous" | undefined => {
    const exact = directions.filter((direction) => norm(direction.name) === norm(text));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return "ambiguous";
    const parts = text.split("/").map(norm);
    if (parts.length !== 2) return undefined;
    const root = directions.find(
      (direction) => !direction.parent_id && norm(direction.name) === parts[0],
    );
    return (
      root &&
      directions.find(
        (direction) => direction.parent_id === root.id && norm(direction.name) === parts[1],
      )
    );
  };
  const taken = new Set(existing.map((service) => `${service.direction_id}|${norm(service.name)}`));
  const services: ServiceInput[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const { row, cells } of rows.slice(1)) {
    const cell = (index: number) => (index < 0 ? "" : (cells[index] ?? ""));
    const fail = (message: string) => {
      errors.push(`Строка ${row}: ${message}`);
    };
    const directionText = cell(at.direction);
    const direction = find(directionText);
    if (directionText === "") {
      fail("не указано направление");
      continue;
    }
    if (direction === "ambiguous") {
      fail(
        `направлений «${directionText}» несколько — укажите полностью, например «Обучение / ${directionText}»`,
      );
      continue;
    }
    if (!direction) {
      fail(`направление «${directionText}» не найдено в справочнике`);
      continue;
    }
    if (!open.has(direction.id)) {
      fail(`направление «${directionText}» в архиве`);
      continue;
    }
    const name = cell(at.name);
    const key = `${direction.id}|${norm(name)}`;
    if (name !== "" && taken.has(key)) {
      skipped += 1;
      continue;
    }
    const price = numberOf(cell(at.price));
    if (price === null || Number.isNaN(price)) {
      fail("укажите цену числом");
      continue;
    }
    const base = {
      direction_id: direction.id,
      name,
      description: cell(at.description),
      price: Math.round(price * 100) / 100,
      unit: cell(at.unit),
    };
    let candidate: unknown = { kind: "other", ...base };
    if (direction.training) {
      const issued: string[] = [];
      let unknown = "";
      for (const part of cell(at.issued)
        .split(/[;\n]/)
        .map((item) => item.trim())
        .filter(Boolean)) {
        const option = issuedDocumentOptions.find((item) => norm(item) === norm(part));
        if (option) {
          if (!issued.includes(option)) issued.push(option);
        } else unknown = part;
      }
      if (unknown) {
        fail(`выдаваемого документа «${unknown}» нет в списке`);
        continue;
      }
      candidate = {
        kind: "training",
        ...base,
        hours: numberOf(cell(at.hours)) ?? 0,
        issued_documents: issued,
      };
    }
    const parsed = serviceSchema.safeParse(candidate);
    if (!parsed.success) {
      fail((parsed.error.issues[0]?.message ?? "проверьте значения").toLowerCase());
      continue;
    }
    taken.add(key);
    services.push(candidate as ServiceInput);
  }
  if (services.length > importLimit)
    return {
      services: [],
      skipped,
      errors: [
        `За один раз можно загрузить не больше ${importLimit} услуг. Разделите файл на части.`,
      ],
    };
  return { services, errors, skipped };
}

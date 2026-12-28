/**
 * Проверка ИНН и разбор ответа DaData «Найти организацию по ИНН».
 * Здесь только чистые функции: сеть и ключ живут в inn.server.ts, вызов — в inn.functions.ts.
 */

import { humanizeIndividual, humanizeOrg, humanizePerson, humanizePosition } from "./text-case";

export type PartyKind = "LEGAL" | "INDIVIDUAL";

export type Party = {
  kind: PartyKind;
  name: string;
  shortName: string;
  personName: string;
  inn: string;
  kpp: string;
  ogrn: string;
  address: string;
  director: string;
  position: string;
  status: string;
  statusLabel: string;
  /** Дата, на которую актуальны сведения ЕГРЮЛ, в виде ГГГГ-ММ-ДД. */
  actualAt: string;
};

const statusLabels: Record<string, string> = {
  ACTIVE: "Действует",
  LIQUIDATED: "Ликвидирована",
  LIQUIDATING: "В процессе ликвидации",
  REORGANIZING: "В процессе реорганизации",
  BANKRUPT: "Банкротство",
};

const controlDigit = (digits: string, weights: number[]) =>
  (weights.reduce((sum, weight, index) => sum + weight * Number(digits[index] ?? 0), 0) % 11) % 10;

/** Контрольная сумма ИНН: 10 знаков у организаций, 12 у ИП и физлиц. Дешевле проверить до запроса к сервису. */
export function innValid(value: string) {
  const inn = value.trim();
  if (!/^\d{10}$|^\d{12}$/.test(inn)) return false;
  if (inn.length === 10) return controlDigit(inn, [2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(inn[9]);
  return (
    controlDigit(inn, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(inn[10]) &&
    controlDigit(inn, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(inn[11])
  );
}

const isoDate = (ms: unknown) =>
  typeof ms === "number" && Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString("en-CA", { timeZone: "Europe/Moscow" })
    : "";

type DaDataParty = {
  inn?: string;
  kpp?: string;
  ogrn?: string;
  type?: string;
  name?: { full_with_opf?: string; short_with_opf?: string };
  address?: { value?: string };
  management?: { name?: string; post?: string };
  state?: { status?: string; actuality_date?: number };
};

/** Ответ DaData → плоский объект карточки. Пустой ответ (нет в ЕГРЮЛ/ЕГРИП) — null. */
export function normalizeParty(payload: unknown): Party | null {
  const suggestion = (payload as { suggestions?: Array<{ data?: DaDataParty }> } | null | undefined)
    ?.suggestions?.[0];
  const data = suggestion?.data;
  if (!data?.inn) return null;
  const kind: PartyKind = data.type === "INDIVIDUAL" ? "INDIVIDUAL" : "LEGAL";
  // ЕГРЮЛ отдаёт названия и должности капсом — приводим к обычному регистру.
  const full = (data.name?.full_with_opf ?? "").trim();
  const short = (data.name?.short_with_opf ?? "").trim();
  const status = (data.state?.status ?? "").toUpperCase();
  return {
    kind,
    name: kind === "INDIVIDUAL" ? humanizeIndividual(full) : humanizeOrg(full),
    shortName: kind === "INDIVIDUAL" ? humanizeIndividual(short) : humanizeOrg(short),
    personName:
      kind === "INDIVIDUAL"
        ? humanizePerson(full.replace(/^(индивидуальный предприниматель|ип)\s+/i, "").trim())
        : "",
    inn: data.inn,
    kpp: data.kpp ?? "",
    ogrn: data.ogrn ?? "",
    address: (data.address?.value ?? "").trim(),
    director: humanizePerson((data.management?.name ?? "").trim()),
    position: humanizePosition((data.management?.post ?? "").trim()),
    status,
    statusLabel: statusLabels[status] ?? "",
    actualAt: isoDate(data.state?.actuality_date),
  };
}

/** Значения полей карточки, которые можно взять из ЕГРЮЛ. Падежи и наименование ИП форма выведет сама. */
export function partyFields(party: Party): Record<string, string> {
  if (party.kind === "INDIVIDUAL")
    return { person_name: party.personName, ogrn: party.ogrn, address: party.address };
  return {
    name: party.name,
    short_name: party.shortName,
    kpp: party.kpp,
    ogrn: party.ogrn,
    address: party.address,
    general_director: party.director,
    director_position: party.position,
  };
}

/** Оставляет только те значения, которые ещё не заполнены: введённое вручную не перетирается. */
export function emptyOnly(values: Record<string, string>, patch: Record<string, string>) {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(patch))
    if (value && !(values[key] ?? "").trim()) result[key] = value;
  return result;
}

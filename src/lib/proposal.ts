// What goes into a generated commercial proposal and what blocks its generation. Pure: shared by the form, the server and tests.
import { isImageVariable, isRowVariable, variableLabel } from "./docx-template";
import { organizationValues, type OrganizationSource } from "./organization";
export const defaultValidDays = 60;
export const vatOptions = ["в том числе НДС 5%", "НДС не облагается"] as const;
export const defaultVat: string = vatOptions[0];
export const defaultFileName = "{{kp.number}} {{org.name}}";
export type ProposalLine = {
  name: string;
  doc?: string | undefined;
  hours: number;
  quantity: number;
  price: number;
  unit?: string | undefined;
};
export type ProposalSource = {
  number: string;
  date: string;
  validDays: number;
  vat: string;
  extra: string;
  lines: ProposalLine[];
  client: {
    name: string;
    short_name: string;
    inn: string;
    type?: string;
    actual_address?: string;
    passport_series?: string;
    passport_number?: string;
    passport_issued_by?: string;
    passport_issue_date?: string | null;
    passport_department_code?: string;
    birth_date?: string | null;
  } | null;
  contact: { name: string; phone: string; email: string; position: string } | null;
  manager: { name: string; job_title: string; phone: string; email: string } | null;
  /** Our own organisation card; absent in previews of data that has none. */
  organization?: OrganizationSource | null;
};
export const amount = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })
    .format(value)
    .replace(/[\u00a0\u202f]/g, " ");
const ruDate = (value: string | null | undefined) => {
  const [y, m, d] = (value ?? "").split("-");
  return y && m && d ? `${d}.${m}.${y}` : (value ?? "");
};
export function plural(count: number, one: string, few: string, many: string) {
  const n = Math.abs(count) % 100;
  const d = n % 10;
  return n > 10 && n < 20 ? many : d === 1 ? one : d >= 2 && d <= 4 ? few : many;
}
export const validityText = (days: number) =>
  `${days} ${plural(days, "календарный день", "календарных дня", "календарных дней")}`;
export const lineSum = (line: { quantity: number; price: number }) =>
  Math.round(line.quantity * line.price * 100) / 100;
export function proposalValues(source: ProposalSource): {
  values: Record<string, string>;
  rows: Record<string, string>[];
} {
  const [y, m, d] = source.date.split("-");
  const total = Math.round(source.lines.reduce((sum, line) => sum + lineSum(line), 0) * 100) / 100;
  return {
    values: {
      ...organizationValues(source.organization),
      "org.name": source.client?.short_name || source.client?.name || "",
      "org.inn": source.client?.inn ?? "",
      "cont.fio": source.contact?.name ?? "",
      "cont.dolzhnost": source.contact?.position ?? "",
      "cont.tel": source.contact?.phone ?? "",
      "cont.email": source.contact?.email ?? "",
      "kp.number": source.number,
      "kp.date": y && m && d ? `${d}.${m}.${y}` : source.date,
      "kp.srok": validityText(source.validDays),
      "kp.itogo": amount(total),
      "kp.nds": source.vat,
      "kp.dop": source.extra,
      "manager.fio": source.manager?.name ?? "",
      "manager.dolzhnost": source.manager?.job_title ?? "",
      "manager.tel": source.manager?.phone ?? "",
      "manager.email": source.manager?.email ?? "",
      "customer.passport_series":
        source.client?.type === "Физическое лицо" ? (source.client.passport_series ?? "") : "",
      "customer.passport_number":
        source.client?.type === "Физическое лицо" ? (source.client.passport_number ?? "") : "",
      "customer.passport_issued_by":
        source.client?.type === "Физическое лицо" ? (source.client.passport_issued_by ?? "") : "",
      "customer.passport_issue_date":
        source.client?.type === "Физическое лицо" ? ruDate(source.client.passport_issue_date) : "",
      "customer.passport_department_code":
        source.client?.type === "Физическое лицо"
          ? (source.client.passport_department_code ?? "")
          : "",
      "customer.birth_date":
        source.client?.type === "Физическое лицо" ? ruDate(source.client.birth_date) : "",
      "customer.registration_address":
        source.client?.type === "Физическое лицо" ? (source.client.actual_address ?? "") : "",
    },
    rows: source.lines.map((line, index) => ({
      "poz.number": String(index + 1),
      "poz.name": line.name,
      "poz.doc": line.doc ?? "",
      "poz.chas": line.hours ? String(line.hours) : "",
      "poz.ed": line.unit ?? "",
      "poz.cena": amount(line.price),
      "poz.kolichestvo": String(line.quantity),
      "poz.summa": amount(lineSum(line)),
    })),
  };
}
const missingNames: Record<string, string> = {
  "cont.fio": "получатель (контактное лицо)",
  "org.name": "контрагент",
  "manager.fio": "ответственный менеджер",
};
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
// Returns what the manager still has to fill in; an empty list means the document can be generated.
export function missingProposalData(source: ProposalSource, required: string[]): string[] {
  const missing: string[] = [];
  const { values, rows } = proposalValues(source);
  if (!source.client) missing.push("контрагент");
  if (!source.lines.length) missing.push("хотя бы одна программа");
  source.lines.forEach((line, index) => {
    if (!line.name.trim()) missing.push(`наименование в позиции № ${index + 1}`);
    if (!Number.isInteger(line.quantity) || line.quantity < 1)
      missing.push(`количество слушателей в позиции № ${index + 1}`);
    if (!Number.isFinite(line.price) || line.price < 0)
      missing.push(`цена в позиции № ${index + 1}`);
  });
  for (const key of required) {
    if (isImageVariable(key)) continue;
    if (isRowVariable(key))
      rows.forEach((row, index) => {
        if (!(row[key] ?? "").trim()) {
          const text = `${lower(variableLabel(key))} в позиции № ${index + 1}`;
          if (
            !missing.some(
              (m) =>
                m.endsWith(`в позиции № ${index + 1}`) &&
                (key === "poz.kolichestvo" || key === "poz.name" || key === "poz.cena"),
            )
          )
            missing.push(text);
        }
      });
    else if (!(values[key] ?? "").trim()) {
      const text = missingNames[key] ?? lower(variableLabel(key));
      if (!missing.includes(text)) missing.push(text);
    }
  }
  return missing;
}
export function missingMessage(missing: string[], what = "КП"): string {
  if (!missing.length) return "";
  const last = missing[missing.length - 1] ?? "";
  return `Невозможно сформировать ${what}: не указаны ${missing.length === 1 ? last : `${missing.slice(0, -1).join(", ")} и ${last}`}.`;
}

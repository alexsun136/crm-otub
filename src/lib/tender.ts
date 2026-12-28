import { z } from "zod";
import { formatRuDate, parseRuDate } from "./dates";

export const tenderStatuses = ["Действует", "Исполнен"] as const;
export function documentStatusKind(kind: string) {
  return kind === "Контракт"
    ? ("tender_status" as const)
    : kind === "Договор"
      ? ("contract_status" as const)
      : ("document_status" as const);
}
const optionalDate = z
  .union([
    z
      .string()
      .refine((value) => parseRuDate(formatRuDate(value)) === value, "Укажите корректную дату"),
    z.null(),
  ])
  .default(null);
export const tenderFields = {
  service_start: optionalDate,
  service_end: optionalDate,
  purchase_number: z
    .string()
    .trim()
    .max(120, "Номер закупки — не длиннее 120 символов")
    .default(""),
  purchase_url: z
    .string()
    .trim()
    .max(1000)
    .refine(
      (value) => value === "" || (/^https?:\/\/\S+$/i.test(value) && URL.canParse(value)),
      "Ссылка на закупку должна начинаться с http:// или https://",
    )
    .default(""),
  purchase_subject: z.string().trim().max(3000).default(""),
};
export function tenderProblems(doc: {
  kind: string;
  domain: string;
  number: string;
  status: string;
  service_start: string | null;
  service_end: string | null;
  template_id: string | null;
  proposal_id: string | null;
}): { field: string; message: string }[] {
  if (doc.kind !== "Контракт") return [];
  const errors: { field: string; message: string }[] = [];
  if (doc.domain !== "training")
    errors.push({ field: "domain", message: "Контракты ведутся в разделе обучения" });
  if (!doc.number || doc.number === "авто")
    errors.push({ field: "number", message: "Укажите номер контракта" });
  if (!tenderStatuses.some((status) => status === doc.status))
    errors.push({ field: "status", message: "Выберите статус контракта: Действует или Исполнен" });
  if (!doc.service_start || !doc.service_end)
    errors.push({
      field: "service_start",
      message: "Укажите дату начала и дату окончания оказания услуг",
    });
  else if (doc.service_end < doc.service_start)
    errors.push({
      field: "service_end",
      message: "Дата окончания оказания услуг не может быть раньше даты начала",
    });
  if (doc.template_id || doc.proposal_id)
    errors.push({
      field: "template_id",
      message: "Контракт заказчика загружается файлом, без шаблона и КП",
    });
  return errors;
}

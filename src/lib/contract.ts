// What goes into a contract or a supplementary agreement, which template fits and what blocks generation. Pure: shared by the forms, the server and tests.
import { z } from "zod";
import { isImageVariable, isRowVariable, templateVariables, variableLabel } from "./docx-template";
import { rublesInWords } from "./money-words";
import { organizationValues, type OrganizationSource } from "./organization";
import { amount, lineSum } from "./proposal";
import { frameworkGroups, type DirectionLine } from "./framework-groups";

export const templateCategories = ["Предложение", "Договор", "Допсоглашение"] as const;
export type TemplateCategory = (typeof templateCategories)[number];
/** File name used when the template sets none. */
export const defaultFileNames: Record<TemplateCategory, string> = {
  Предложение: "{{kp.number}} {{org.name}}",
  Договор: "Договор {{contract.number}} {{customer.short_name}}",
  Допсоглашение: "Доп. соглашение {{agreement.number}} к договору {{contract.number}}",
};
export const paymentOptions = [
  "100% предоплата",
  "Постоплата",
  "Предоплата 50%, остаток 50% после оказания услуг",
] as const;
/** Структурированный режим оплаты договора; обязателен перед переходом в «Подписан». Свободный текст payment_terms остаётся рядом. */
export const paymentModes = [
  "prepay",
  "postpay_request",
  "postpay_month",
  "postpay_quarter",
] as const;
export type PaymentMode = (typeof paymentModes)[number];
export const paymentModeNames: Record<PaymentMode, string> = {
  prepay: "Предоплата",
  postpay_request: "Постоплата по заявке",
  postpay_month: "Постоплата за месяц",
  postpay_quarter: "Постоплата за квартал",
};
export const paymentModeLabel = (mode: string | null | undefined) =>
  mode && mode in paymentModeNames ? paymentModeNames[mode as PaymentMode] : "Не указан";
export const contractFileKinds = {
  scan: "Скан подписанного документа",
  edited: "Отредактированный Word",
  invoice: "Счёт",
  act: "Акт оказанных услуг",
  purchase: "Файл закупки",
  other: "Другой файл",
} as const;
export type ContractFileKind = keyof typeof contractFileKinds;

export const contractTypes = ["Рамочный", "С фиксированной стоимостью"] as const;
export type ContractType = (typeof contractTypes)[number];
export const frameworkType: ContractType = "Рамочный";
/** A framework contract is made only with organisations and entrepreneurs; a fixed-price one with anybody. */
export function contractTypesFor(clientType: string | undefined): ContractType[] {
  return clientType === "Физическое лицо" ? ["С фиксированной стоимостью"] : [...contractTypes];
}
/** A framework contract names services and their prices, without quantities and sums. */
export function frameworkLines<T extends { quantity: number }>(lines: T[]): T[] {
  return lines.map((line) => ({ ...line, quantity: 0 }));
}
/** What is wrong with the services of a document; only a framework contract may go without services and quantities. */
export function lineProblems(framework: boolean, items: { quantity: number }[]): string[] {
  if (framework) return [];
  return [
    ...(items.length ? [] : ["Добавьте хотя бы одну услугу"]),
    ...items.flatMap((item, index) =>
      item.quantity < 1 ? [`Количество в позиции № ${index + 1} — не меньше 1`] : [],
    ),
  ];
}

/** A template is offered when it is active, belongs to the section, suits the customer's type and, for a contract, its kind (nothing marked = any). */
export function templateFits(
  template: {
    status: string;
    category: string;
    domains: string[];
    client_types: string[];
    contract_types?: string[] | undefined;
  },
  need: {
    category: TemplateCategory;
    domain: string;
    clientType?: string | undefined;
    contractType?: string | undefined;
  },
) {
  return (
    template.status === "active" &&
    template.category === need.category &&
    template.domains.includes(need.domain) &&
    (template.client_types.length === 0 ||
      !need.clientType ||
      template.client_types.includes(need.clientType)) &&
    (need.category !== "Договор" ||
      !template.contract_types?.length ||
      !need.contractType ||
      template.contract_types.includes(need.contractType))
  );
}

export type ContractLine = DirectionLine & {
  item_id?: string | undefined;
  name: string;
  doc?: string | undefined;
  hours: number;
  quantity: number;
  price: number;
  unit?: string | undefined;
};
export type ContractClient = {
  type: string;
  name: string;
  short_name: string;
  person_name: string;
  name_genitive: string;
  inn: string;
  kpp: string;
  ogrn: string;
  address: string;
  actual_address: string;
  postal_address: string;
  bank: string;
  account: string;
  correspondent_account: string;
  bik: string;
  phones: string[];
  email: string;
  general_director: string;
  director_genitive: string;
  director_position: string;
  director_position_genitive: string;
  acts_on_basis: string;
  poa_number: string;
  poa_date: string | null;
  passport_series: string;
  passport_number: string;
  passport_issued_by: string;
  passport_issue_date: string | null;
  passport_department_code: string;
  birth_date: string | null;
};
export type ContractSource = {
  number: string;
  date: string;
  vat: string;
  paymentTerms: string;
  comment: string;
  lines: ContractLine[];
  /** «Рамочный» leaves quantities, sums and the total out of the document. */
  contractType?: string | undefined;
  client: ContractClient | null;
  contact: { name: string; phone: string; email: string; position: string } | null;
  manager: { name: string; job_title: string; phone: string; email: string } | null;
  organization?: OrganizationSource | null | undefined;
  /** The proposal the contract was made from, if any. */
  proposal?: { number: string; date: string } | null | undefined;
};
const ruDate = (value: string | null | undefined) => {
  const [y, m, d] = (value ?? "").split("-");
  return y && m && d ? `${d}.${m}.${y}` : (value ?? "");
};
const total = (lines: ContractLine[]) =>
  Math.round(lines.reduce((sum, line) => sum + lineSum(line), 0) * 100) / 100;
/** Customer names are stored surname-first; signatures use initials before the surname. */
function signerShortName(fullName: string): string {
  const [surname, ...names] = fullName.trim().split(/\s+/).filter(Boolean);
  if (!surname) return "";
  const initials = names.map((name) => `${name.charAt(0).toUpperCase()}.`).join(" ");
  return initials ? `${initials} ${surname}` : surname;
}
/** Values of every variable for a contract; variables of other documents are present but empty, so none stays in the text as «{{…}}». */
export function contractValues(source: ContractSource): {
  values: Record<string, string>;
  rows: Record<string, string>[];
} {
  const c = source.client;
  const framework = source.contractType === frameworkType;
  const sum = total(source.lines);
  const person =
    c?.type === "Физическое лицо"
      ? c.name
      : c?.type === "Индивидуальный предприниматель"
        ? c.person_name
        : "";
  const blank = Object.fromEntries(templateVariables.filter((v) => !v.row).map((v) => [v.key, ""]));
  return {
    values: {
      ...blank,
      ...organizationValues(source.organization),
      "contract.number": source.number,
      "contract.date": ruDate(source.date),
      "contract.type": source.contractType ?? "",
      "contract.total": framework ? "" : amount(sum),
      "contract.total_words": framework ? "" : rublesInWords(sum),
      "contract.payment_terms": source.paymentTerms,
      "contract.vat": source.vat,
      "contract.comment": source.comment,
      "customer.full_name": c?.name ?? "",
      "customer.short_name": c?.short_name || c?.name || "",
      "customer.full_name_genitive": c?.name_genitive || c?.name || "",
      "customer.inn": c?.inn ?? "",
      "customer.kpp": c?.kpp ?? "",
      "customer.ogrn": c?.ogrn ?? "",
      "customer.legal_address": c?.address ?? "",
      "customer.postal_address": c?.postal_address || c?.address || "",
      "customer.address": c?.address || c?.actual_address || c?.postal_address || "",
      "customer.bank_name": c?.bank ?? "",
      "customer.bank_account": c?.account ?? "",
      "customer.bank_corr_account": c?.correspondent_account ?? "",
      "customer.bank_bik": c?.bik ?? "",
      "customer.person_name": person,
      "customer.phone": c?.phones[0] ?? "",
      "customer.email": c?.email ?? "",
      "customer.passport_series": c?.type === "Физическое лицо" ? c.passport_series : "",
      "customer.passport_number": c?.type === "Физическое лицо" ? c.passport_number : "",
      "customer.passport_issued_by": c?.type === "Физическое лицо" ? c.passport_issued_by : "",
      "customer.passport_issue_date":
        c?.type === "Физическое лицо" ? ruDate(c.passport_issue_date) : "",
      "customer.passport_department_code":
        c?.type === "Физическое лицо" ? c.passport_department_code : "",
      "customer.birth_date": c?.type === "Физическое лицо" ? ruDate(c.birth_date) : "",
      "customer.registration_address": c?.type === "Физическое лицо" ? c.actual_address : "",
      "contact.full_name": source.contact?.name ?? "",
      "contact.position": source.contact?.position ?? "",
      "contact.phone": source.contact?.phone ?? "",
      "contact.email": source.contact?.email ?? "",
      // For a person or an entrepreneur the signer is the customer personally.
      "signer.full_name": c?.general_director || person,
      "signer.full_name_genitive":
        c?.director_genitive || (person ? c?.name_genitive || person : ""),
      "signer.position": c?.director_position ?? "",
      "signer.position_genitive": c?.director_position_genitive ?? "",
      "signer.short_name": signerShortName(c?.general_director || person),
      "signer.authority_basis": c?.acts_on_basis ?? "",
      "signer.power_of_attorney": c?.poa_number
        ? `доверенность № ${c.poa_number}${c.poa_date ? ` от ${ruDate(c.poa_date)}` : ""}`
        : "",
      "org.name": c?.short_name || c?.name || "",
      "org.inn": c?.inn ?? "",
      "kp.number": source.proposal?.number ?? "",
      "kp.date": ruDate(source.proposal?.date ?? ""),
      "kp.nds": source.vat,
      "cont.fio": source.contact?.name ?? "",
      "cont.dolzhnost": source.contact?.position ?? "",
      "cont.tel": source.contact?.phone ?? "",
      "cont.email": source.contact?.email ?? "",
      "manager.fio": source.manager?.name ?? "",
      "manager.dolzhnost": source.manager?.job_title ?? "",
      "manager.tel": source.manager?.phone ?? "",
      "manager.email": source.manager?.email ?? "",
    },
    rows: framework
      ? frameworkGroups(source.lines).flatMap((group, index) => [
          {
            __direction: "true",
            "poz.number": String(index + 1),
            "poz.name": `${group.name}:`,
            "poz.doc": "",
            "poz.chas": "",
            "poz.ed": "",
            "poz.cena": "",
            "poz.kolichestvo": "",
            "poz.summa": "",
          },
          ...group.lines.map((line, position) => ({
            "poz.number": `${index + 1}.${position + 1}`,
            "poz.name": line.name,
            "poz.doc": line.doc ?? "",
            "poz.chas": line.hours ? String(line.hours) : "",
            "poz.ed": line.unit ?? "",
            "poz.cena": amount(line.price),
            "poz.kolichestvo": "",
            "poz.summa": "",
          })),
        ])
      : source.lines.map((line, index) => ({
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
export type AddendumSource = {
  number: number;
  date: string;
  changes: string;
  total: number | null;
  items?: Partial<AddendumItem>[] | undefined;
};
/** Строки таблицы позиций самого соглашения ({{dpz.*}}): новая позиция или изменение существующей. */
export function addendumRows(
  source: ContractSource,
  items: readonly Partial<AddendumItem>[],
): Record<string, string>[] {
  const baseById = new Map(
    source.lines.filter((line) => line.item_id).map((line) => [line.item_id!, line]),
  );
  return items.map((item, index) => {
    const base = item.item_id ? baseById.get(item.item_id) : undefined;
    const price = item.price != null ? item.price : (base?.price ?? 0);
    const quantity = item.quantity ?? 0;
    const hours = item.hours || base?.hours || 0;
    return {
      "dpz.number": String(index + 1),
      "dpz.vid": base ? "Изменение" : "Новая позиция",
      "dpz.name": (item.name ?? "").trim() || base?.name || "",
      "dpz.doc": item.doc || base?.doc || "",
      "dpz.chas": hours ? String(hours) : "",
      "dpz.ed": item.unit || base?.unit || "",
      "dpz.cena": amount(price),
      "dpz.kolichestvo": String(quantity),
      "dpz.summa": amount(Math.round(quantity * price * 100) / 100),
    };
  });
}
/** An agreement takes everything from its contract and adds its own number, date, changes, positions and (optional) new cost. */
export function addendumValues(
  source: ContractSource,
  addendum: AddendumSource,
): {
  values: Record<string, string>;
  rows: Record<string, string>[];
  dpzRows: Record<string, string>[];
} {
  const filled = contractValues(source);
  return {
    values: {
      ...filled.values,
      "agreement.number": String(addendum.number),
      "agreement.date": ruDate(addendum.date),
      "agreement.changes": addendum.changes,
      "agreement.total": addendum.total === null ? "" : amount(addendum.total),
      "agreement.total_words": addendum.total === null ? "" : rublesInWords(addendum.total),
    },
    rows: filled.rows,
    dpzRows: addendumRows(source, addendum.items ?? []),
  };
}
const missingNames: Record<string, string> = {
  "contact.full_name": "контактное лицо",
  "customer.full_name": "заказчик",
  "manager.fio": "ответственный менеджер",
  "agreement.changes": "описание изменений",
};
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
/** What still has to be filled in before the file can be generated; an empty list means it can. `filled` replaces the contract values (an agreement passes its own). */
export function missingContractData(
  source: ContractSource,
  required: string[],
  filled: {
    values: Record<string, string>;
    rows: Record<string, string>[];
    dpzRows?: Record<string, string>[];
  } = contractValues(source),
): string[] {
  const missing: string[] = [];
  const add = (text: string) => {
    if (!missing.includes(text)) missing.push(text);
  };
  if (!source.client) add("заказчик");
  const framework = source.contractType === frameworkType;
  if (!source.lines.length && !framework) add("хотя бы одна услуга");
  source.lines.forEach((line, index) => {
    if (framework && !line.direction_id)
      add(`направление в позиции № ${index + 1} (кнопка «Изменить»)`);
    if (!line.name.trim()) add(`наименование в позиции № ${index + 1}`);
    if (!framework && (!Number.isInteger(line.quantity) || line.quantity < 1))
      add(`количество в позиции № ${index + 1}`);
    if (!Number.isFinite(line.price) || line.price < 0) add(`цена в позиции № ${index + 1}`);
  });
  for (const key of required) {
    if (isImageVariable(key)) continue;
    if (key.startsWith("dpz.")) {
      if (
        !["dpz.number", "dpz.name", "dpz.cena", "dpz.kolichestvo", "dpz.summa", "dpz.vid"].includes(
          key,
        )
      )
        (filled.dpzRows ?? []).forEach((row, index) => {
          if (!(row[key] ?? "").trim())
            add(`${lower(variableLabel(key))} в позиции соглашения № ${index + 1}`);
        });
      continue;
    }
    if (isRowVariable(key)) {
      if (
        key !== "poz.name" &&
        key !== "poz.kolichestvo" &&
        key !== "poz.cena" &&
        !(framework && key === "poz.summa")
      )
        filled.rows
          .filter((row) => row["__direction"] !== "true")
          .forEach((row, index) => {
            if (!(row[key] ?? "").trim())
              add(`${lower(variableLabel(key))} в позиции № ${index + 1}`);
          });
    } else if (framework && (key === "contract.total" || key === "contract.total_words")) continue;
    else if (!(filled.values[key] ?? "").trim())
      add(missingNames[key] ?? lower(variableLabel(key)));
  }
  return missing;
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату");
/** Позиция допсоглашения: новая (полные поля, item_id присваивает сервер) либо изменение
 *  существующей (item_id ссылки + новая цена и/или добавленное количество). Цена null = не меняется. */
export const addendumItemSchema = z.object({
  item_id: z.uuid().optional(),
  name: z.string().trim().max(1000).default(""),
  doc: z.string().trim().max(600).default(""),
  hours: z.coerce.number().int().min(0).max(10000).default(0),
  quantity: z.coerce
    .number()
    .int("Количество — целое число")
    .min(0, "Добавленное количество не может быть отрицательным")
    .max(100000)
    .default(0),
  price: z
    .union([z.null(), z.coerce.number().min(0, "Цена не может быть отрицательной").max(1e8)])
    .default(null),
  unit: z.string().trim().max(40).default("Человек"),
  currency: z.string().trim().max(40).default("Рубль"),
  service_id: z.uuid().optional(),
  direction_id: z.uuid().optional(),
  direction_name: z.string().trim().max(120).optional(),
  direction_order: z.number().optional(),
  service_order: z.number().optional(),
});
export type AddendumItem = z.output<typeof addendumItemSchema>;
export type AddendumItemInput = z.input<typeof addendumItemSchema>;
export const addendumSchema = z.object({
  id: z.uuid().optional(),
  document_id: z.uuid(),
  date,
  changes: z.string().trim().max(5000, "Описание изменений — не длиннее 5000 символов").default(""),
  total: z
    .union([z.null(), z.coerce.number().min(0, "Стоимость не может быть отрицательной").max(1e12)])
    .default(null),
  template_id: z.uuid().nullable().default(null),
  items: z.array(addendumItemSchema).max(200, "Не больше 200 позиций в соглашении").default([]),
});
export type AddendumInput = z.input<typeof addendumSchema>;
export const invoiceSchema = z.object({
  document_id: z.uuid(),
  addendum_id: z.uuid().nullable().default(null),
  number: z.string().trim().min(1, "Укажите номер счёта").max(80),
  date,
  amount: z.coerce
    .number("Укажите сумму счёта")
    .min(0, "Сумма не может быть отрицательной")
    .max(1e12),
  comment: z.string().trim().max(1000).default(""),
});
export type InvoiceInput = z.input<typeof invoiceSchema>;

export const documentFlows = ["Бумажный", "ЭДО"] as const;
export type DocumentFlow = (typeof documentFlows)[number];
export const edoOperators = [
  "КОНТУР ДИАЛОГ",
  "ТЕНЗОР",
  "КАЛУГА АСТРАЛ",
  "ТАКСКОМ",
  "ДРУГОЕ",
] as const;
export type EdoOperator = (typeof edoOperators)[number];
const flowValues = ["", ...documentFlows] as const;
const operatorValues = ["", ...edoOperators] as const;

/**
 * How documents are exchanged under a contract. A paper contract keeps no EDI details, and EDI without
 * an operator is incomplete; the database repeats this rule in documents_edo_consistency.
 */
export const contractFlowSchema = z
  .object({
    document_id: z.uuid(),
    document_flow: z.enum(flowValues),
    edo_operator: z.enum(operatorValues).default(""),
    edo_identifier: z
      .string()
      .trim()
      .max(200, "Идентификатор ЭДО — не длиннее 200 символов")
      .default(""),
  })
  .superRefine((flow, ctx) => {
    if (flow.document_flow === "ЭДО" && !flow.edo_operator)
      ctx.addIssue({ code: "custom", path: ["edo_operator"], message: "Выберите оператора ЭДО" });
  });
export type ContractFlowInput = z.input<typeof contractFlowSchema>;

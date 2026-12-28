import { z } from "zod";
import type { DirectoryEntry, DirectoryKind } from "./crm-types";

export const lineSchema = z.object({
  item_id: z.uuid().optional(),
  service_id: z.uuid().optional(),
  direction_id: z.uuid().optional(),
  direction_name: z.string().trim().max(120).optional(),
  direction_order: z.number().optional(),
  service_order: z.number().optional(),
  name: z.string().trim().min(1).max(1000),
  doc: z.string().trim().max(600).default(""),
  hours: z.coerce.number().int().min(0).max(10000).default(0),
  quantity: z.coerce.number().int().min(0).max(100000),
  price: z.coerce.number().min(0).max(100000000),
  unit: z.string().trim().max(40).default("Человек"),
  currency: z.string().trim().max(40).default("Рубль"),
});
export const issuedDocumentOptions = [
  "Протокол проверки знания требований ОТ",
  "Удостоверение о повышении квалификации",
  "Диплом о профессиональной переподготовке",
  "Свидетельство о профессии рабочего",
  "Сертификат",
  "Удостоверение",
  "Протокол проверки знания, удостоверения о допуске к работам на высоте",
  "Личная книжка (при необходимости)",
  "Свидетельство об обучении, удостоверения установленного образца (без отметок)",
  "Протокол проверки знания, удостоверения о допуске к работам в ОЗП",
] as const;
export const catalogStatusNames = { active: "Активно", archived: "В архиве" } as const;
const catalogStatus = z.enum(["active", "archived"]).default("active");
export const characteristicSchema = z.object({
  name: z.string().trim().min(1, "Укажите название характеристики").max(120),
  value: z.string().trim().max(500).default(""),
});
export const directionSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Укажите название направления").max(120),
  description: z.string().trim().max(1000).default(""),
  status: catalogStatus,
  parent_id: z.uuid().nullable().default(null),
});
const serviceBase = {
  id: z.uuid().optional(),
  direction_id: z.uuid("Выберите направление"),
  name: z
    .string()
    .trim()
    .min(1, "Укажите название услуги")
    .max(1000, "Название услуги не может быть длиннее 1000 символов"),
  description: z.string().trim().max(3000).default(""),
  price: z.coerce
    .number("Укажите базовую цену")
    .min(0, "Цена не может быть отрицательной")
    .max(100000000),
  currency: z
    .string()
    .trim()
    .max(40)
    .default("")
    .transform((value) => value || "Рубль"),
  characteristics: z.array(characteristicSchema).max(50).default([]),
  status: catalogStatus,
};
/** Training cards need hours and at least one issued document; other services carry neither. */
export const serviceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("training"),
    ...serviceBase,
    unit: z
      .string()
      .trim()
      .max(40)
      .default("")
      .transform((value) => value || "Человек"),
    hours: z.coerce
      .number("Укажите количество часов")
      .int("Часы указываются целым числом")
      .min(1, "Укажите количество часов")
      .max(10000),
    issued_documents: z
      .array(z.enum(issuedDocumentOptions))
      .min(1, "Выберите хотя бы один выдаваемый документ"),
  }),
  z.object({
    kind: z.literal("other"),
    ...serviceBase,
    unit: z
      .string()
      .trim()
      .max(40)
      .default("")
      .transform((value) => value || "Услуга"),
  }),
]);
export type ServiceInput = z.input<typeof serviceSchema>;
/** A document keeps its own copy of the service, so later catalog edits never change issued documents. */
export function serviceLine(service: {
  name: string;
  price: number;
  currency: string;
  unit: string;
  hours: number | null;
  issued_documents?: string[];
}) {
  return {
    name: service.name,
    doc: (service.issued_documents ?? []).join(", "),
    hours: service.hours ?? 0,
    quantity: 1,
    price: Number(service.price),
    unit: service.unit,
    currency: service.currency,
  };
}
/** Only active services of active directions can be added to a new document. */
export function selectableServices<
  D extends { id: string; status: string; parent_id?: string | null },
  S extends { direction_id: string; status: string },
>(directions: D[], services: S[]) {
  const open = openDirectionIds(directions);
  return services.filter(
    (service) => service.status === "active" && open.has(service.direction_id),
  );
}
/** A direction takes new services while it is active and, for a sub-direction, its parent is active too. */
export function openDirectionIds<
  D extends { id: string; status: string; parent_id?: string | null },
>(directions: D[]) {
  const active = new Set(
    directions
      .filter((direction) => direction.status === "active")
      .map((direction) => direction.id),
  );
  return new Set(
    directions
      .filter(
        (direction) =>
          active.has(direction.id) && (!direction.parent_id || active.has(direction.parent_id)),
      )
      .map((direction) => direction.id),
  );
}
/** Main directions in the order they were added, each followed by its sub-directions. */
export function orderedDirections<
  D extends { id: string; number: number; parent_id: string | null },
>(directions: D[]) {
  const byNumber = (a: D, b: D) => a.number - b.number;
  return directions
    .filter((direction) => !direction.parent_id)
    .sort(byNumber)
    .flatMap((root) => [
      root,
      ...directions.filter((direction) => direction.parent_id === root.id).sort(byNumber),
    ]);
}
export function directionLabel<D extends { id: string; name: string; parent_id: string | null }>(
  directions: D[],
  id: string,
) {
  const direction = directions.find((item) => item.id === id);
  if (!direction) return "—";
  const parent = direction.parent_id
    ? directions.find((item) => item.id === direction.parent_id)
    : undefined;
  return parent ? `${parent.name} / ${direction.name}` : direction.name;
}
export function proposalTotal(items: { quantity: number; price: number }[]) {
  return Math.round(items.reduce((sum, item) => sum + item.quantity * item.price, 0) * 100) / 100;
}
export function directoryValues(entries: DirectoryEntry[], kind: DirectoryKind) {
  return entries
    .filter((entry) => entry.kind === kind)
    .sort((a, b) => a.position - b.position)
    .map((entry) => entry.value);
}
export function directoryValueByBehavior(
  entries: DirectoryEntry[],
  kind: DirectoryKind,
  behavior: string,
  fallback: string,
) {
  return (
    entries.find((entry) => entry.kind === kind && entry.behavior === behavior)?.value ?? fallback
  );
}
export function directoryBehaviorValues(
  entries: DirectoryEntry[],
  kind: DirectoryKind,
  behaviors: string[],
) {
  return entries
    .filter(
      (entry) =>
        entry.kind === kind && entry.behavior !== null && behaviors.includes(entry.behavior),
    )
    .map((entry) => entry.value);
}
export function isOverdue(
  task: { due_date: string; status: string },
  today: string,
  completedStatus = "Выполнена",
) {
  return task.status !== completedStatus && task.due_date < today;
}
export function canAccess(owner: string | null, user: string, role: string) {
  return owner === user || role === "admin" || role === "leader";
}
/** Счета договора и их файлы ведёт только бухгалтер и администратор (RLS contract_invoices_* и серверная проверка загрузки). */
export const managesInvoices = (role: string | undefined) =>
  role === "accountant" || role === "admin";
/** Файлы договора кроме счетов загружает и удаляет ответственный менеджер (владелец), руководитель и администратор. */
export const managesContractFiles = (
  ownerId: string | null | undefined,
  userId: string | null | undefined,
  role: string | undefined,
) => (!!ownerId && !!userId && ownerId === userId) || role === "admin" || role === "leader";
/** Файл относится к счёту: по ссылке на счёт или по виду «invoice» — оба признака закрываем одной проверкой. */
export const isInvoiceFile = (file: { invoice_id: string | null; kind: string }) =>
  file.invoice_id !== null || file.kind === "invoice";
export const clientTypes = [
  "Организация",
  "Индивидуальный предприниматель",
  "Физическое лицо",
] as const;
export type ClientType = (typeof clientTypes)[number];
export const contactLinkStatuses = ["Действует", "Уволен"] as const;
export const phonePattern = /^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/;
export const phoneMessage = "Телефон указывается в формате +7 (000) 000-00-00";
/** Formats what the employee types or pastes as +7 (000) 000-00-00; a leading 7 or 8 is the country code. */
export function formatPhone(input: string) {
  const typed = input.trim();
  let digits = typed.replace(/\D/g, "");
  if (
    typed.startsWith("+7") ||
    ((digits.length === 1 || digits.length >= 11) && /^[78]/.test(digits))
  )
    digits = digits.slice(1);
  digits = digits.slice(0, 10);
  if (!digits) return /^[78]$/.test(typed) ? "+7 (" : "";
  return `+7 (${digits.slice(0, 3)}${digits.length > 3 ? `) ${digits.slice(3, 6)}` : ""}${digits.length > 6 ? `-${digits.slice(6, 8)}` : ""}${digits.length > 8 ? `-${digits.slice(8, 10)}` : ""}`;
}
const phoneList = z
  .array(z.string().trim().regex(phonePattern, phoneMessage))
  .max(10, "Не больше 10 телефонов")
  .default([]);
const optionalEmail = z
  .union([z.email("Проверьте адрес электронной почты"), z.literal("")])
  .default("");
const line = z.string().trim().max(250).default("");
const longText = z.string().trim().max(3000).default("");
const optionalDate = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .default(null)
  .transform((value) => value || null);
/** A date that has already happened: a birth date or a passport issue date cannot lie in the future. */
const pastDate = (label: string) =>
  optionalDate.refine(
    (value) => !value || value <= todayDate(),
    `${label} не может быть позже сегодняшней`,
  );
const digitsField = (label: string, lengths: number[]) =>
  z
    .string()
    .trim()
    .default("")
    .refine(
      (value) => value === "" || (/^\d+$/.test(value) && lengths.includes(value.length)),
      `${label}: ${lengths.join(" или ")} цифр`,
    );
const passportDepartmentCode = z
  .string()
  .trim()
  .max(20)
  .default("")
  .refine(
    (value) => value === "" || /^\d{3}-\d{3}$/.test(value),
    "Код подразделения указывается в формате 000-000",
  );
const clientBase = {
  id: z.uuid().optional(),
  employee_id: z.uuid("Выберите ответственного менеджера"),
  status: z.string().trim().min(1, "Выберите статус").max(120),
  source: z.string().trim().max(120).default(""),
  comment: longText,
  short_name: line,
  name_genitive: line,
  phones: phoneList,
  email: optionalEmail,
  actual_address: longText,
  postal_address: longText,
};
const bankFields = {
  account: digitsField("Расчётный счёт", [20]),
  bik: digitsField("БИК", [9]),
  bank: line,
  correspondent_account: digitsField("Корреспондентский счёт", [20]),
};
/** Organisations and entrepreneurs have a legal address; only organisations have the «same as legal» marks. */
export const clientSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("Организация"),
    ...clientBase,
    name: z.string().trim().min(1, "Укажите полное название").max(250),
    inn: digitsField("ИНН организации", [10]),
    general_director: line,
    director_genitive: line,
    director_position: line,
    director_position_genitive: line,
    acts_on_basis: line,
    website: line,
    poa_number: line,
    poa_date: optionalDate,
    poa_valid_until: optionalDate,
    address: longText,
    actual_same: z.boolean().default(false),
    postal_same: z.boolean().default(false),
    kpp: digitsField("КПП", [9]),
    ogrn: digitsField("ОГРН", [13]),
    ...bankFields,
  }),
  z.object({
    type: z.literal("Индивидуальный предприниматель"),
    ...clientBase,
    person_name: z.string().trim().min(1, "Укажите ФИО индивидуального предпринимателя").max(250),
    name: z.string().trim().min(1, "Укажите наименование для документов").max(250),
    inn: digitsField("ИНН предпринимателя", [12]),
    ogrn: digitsField("ОГРНИП", [15]),
    website: line,
    address: longText,
    ...bankFields,
  }),
  z.object({
    type: z.literal("Физическое лицо"),
    ...clientBase,
    name: z.string().trim().min(1, "Укажите ФИО").max(250),
    passport_series: digitsField("Серия паспорта", [4]),
    passport_number: digitsField("Номер паспорта", [6]),
    passport_issued_by: z.string().trim().max(1000).default(""),
    passport_issue_date: pastDate("Дата выдачи паспорта"),
    passport_department_code: passportDepartmentCode,
    birth_date: pastDate("Дата рождения"),
  }),
]);
export type ClientInput = z.input<typeof clientSchema>;
const contactFields = {
  name: z.string().trim().min(1, "Укажите ФИО контакта").max(120),
  phones: phoneList,
  emails: z
    .array(z.email("Проверьте адрес электронной почты"))
    .max(10, "Не больше 10 адресов")
    .default([]),
  position: line,
  is_primary: z.boolean().default(false),
  status: z.enum(contactLinkStatuses).default("Действует"),
};
/** A person is stored once; position, the «primary» mark and the link status belong to the link with a client. */
export const contactActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), client_id: z.uuid(), ...contactFields }),
  z.object({
    action: z.literal("update"),
    client_id: z.uuid(),
    contact_id: z.uuid(),
    ...contactFields,
  }),
  z.object({
    action: z.literal("link"),
    client_id: z.uuid(),
    contact_id: z.uuid("Выберите контакт"),
    position: line,
    status: z.enum(contactLinkStatuses).default("Действует"),
  }),
  z.object({ action: z.literal("unlink"), client_id: z.uuid(), contact_id: z.uuid() }),
  z.object({ action: z.literal("from_client"), client_id: z.uuid() }),
]);
export type ContactAction = z.input<typeof contactActionSchema>;
/** The person shown for a client in lists: the contact marked as primary, otherwise the first one still working there. */
export function mainContactLink<
  T extends { client_id: string; is_primary: boolean; status: string },
>(links: T[], clientId: string): T | undefined {
  const own = links.filter((link) => link.client_id === clientId);
  return own.find((link) => link.is_primary) ?? own.find((link) => link.status === "Действует");
}
/** A contact person entered while a client is being created: either a new person or an existing contact to link. */
export const clientContactDraftSchema = z.object({
  contact_id: z.uuid().optional(),
  name: z.string().trim().min(1, "Укажите ФИО контактного лица").max(120),
  phone: z.union([z.string().trim().regex(phonePattern, phoneMessage), z.literal("")]).default(""),
  email: optionalEmail,
  position: line,
  status: z
    .enum(contactLinkStatuses, "Статус связи: «Действует» или «Уволен»")
    .default("Действует"),
});
export type ClientContactDraft = z.output<typeof clientContactDraftSchema>;
export const duplicateProbeSchema = z.object({
  type: z.enum(clientTypes),
  inn: z.string().trim().max(12).default(""),
  kpp: z.string().trim().max(9).default(""),
  ogrn: z.string().trim().max(15).default(""),
  phones: z.array(z.string().max(40)).max(10).default([]),
  email: z.string().trim().max(250).default(""),
});
export type DuplicateProbe = z.infer<typeof duplicateProbeSchema>;
const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);
/**
 * Possible duplicates of a new card: organisations by INN (and KPP when both cards have one),
 * entrepreneurs by INN or OGRNIP, individuals by phone or e-mail. A match only warns, nothing is merged.
 */
export function duplicateClients<
  T extends { inn: string; kpp: string; ogrn: string; phones: string[]; email: string },
>(clients: T[], probe: DuplicateProbe) {
  const inn = probe.inn.trim();
  const kpp = probe.kpp.trim();
  const ogrn = probe.ogrn.trim();
  const email = probe.email.trim().toLowerCase();
  const phones = new Set(probe.phones.map(phoneKey).filter((key) => key.length === 10));
  return clients.filter((client) => {
    if (probe.type === "Организация")
      return (
        inn !== "" && client.inn === inn && (kpp === "" || client.kpp === "" || client.kpp === kpp)
      );
    if (probe.type === "Индивидуальный предприниматель")
      return (inn !== "" && client.inn === inn) || (ogrn !== "" && client.ogrn === ogrn);
    return (
      client.phones.some((phone) => phones.has(phoneKey(phone))) ||
      (email !== "" && client.email.trim().toLowerCase() === email)
    );
  });
}
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);
/** Date as дд.мм.гггг in Moscow time, the same on the server and in every browser. */
export const fullDate = (value: string) =>
  new Date(value).toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Moscow",
  });
/** Every formerly abbreviated date uses the same full numeric format. */
export const shortDate = fullDate;
/** Number and year of the two document numbering schemes, for newest-first lists. */
function documentNumberOrder(number: string) {
  const contract = /^(\d+)-(\d{4})(?:\/|$)/.exec(number.trim());
  if (contract) return { year: Number(contract[2]), sequence: Number(contract[1]) };
  const proposal = /^КП-(\d{4})\/(\d+)(?:\D|$)/.exec(number.trim());
  return proposal ? { year: Number(proposal[1]), sequence: Number(proposal[2]) } : null;
}
/** Higher document numbers come first; an unusual number falls back to its date and natural text order. */
export function compareDocuments(
  a: { number: string; date: string },
  b: { number: string; date: string },
) {
  const left = documentNumberOrder(a.number);
  const right = documentNumberOrder(b.number);
  if (left && right)
    return (
      right.year - left.year ||
      right.sequence - left.sequence ||
      a.number.localeCompare(b.number, "ru")
    );
  return b.date.localeCompare(a.date) || b.number.localeCompare(a.number, "ru", { numeric: true });
}
/** Proposals are newest-created first, independent of their editable date and last update. */
export function compareProposalsCreated(
  a: { created_at: string; number: string; date: string },
  b: { created_at: string; number: string; date: string },
) {
  return Date.parse(b.created_at) - Date.parse(a.created_at) || compareDocuments(a, b);
}
export const todayDate = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Moscow" });
export const pageHead = (title: string) => ({
  meta: [
    { title: `${title} · Управление Безопасности` },
    { name: "description", content: `${title} — CRM учебного центра «Управление Безопасности».` },
    { property: "og:title", content: `${title} · Управление Безопасности` },
    {
      property: "og:description",
      content: `Рабочее пространство учебного центра: ${title.toLowerCase()}.`,
    },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ],
});
export const roleNames = {
  admin: "Администратор",
  leader: "Руководитель",
  manager: "Менеджер",
  accountant: "Бухгалтер",
  methodist: "Методист",
} as const;
/** Администратор и руководитель видят всех сотрудников; менеджер, бухгалтер и методист — только себя. */
export const seesAllEmployees = (role: string | undefined) => role === "admin" || role === "leader";
/** База ещё без колонок карточки сотрудника (миграция не применена): это не поломка создания, поля просто некуда писать. */
export const missingEmployeeCardColumns = (
  error: { code?: string; message?: string } | null | undefined,
) =>
  !!error &&
  (error.code === "PGRST204" ||
    error.code === "42703" ||
    /Could not find the '(birth_date|hired_at|extension)' column|column "(birth_date|hired_at|extension)"/.test(
      error.message ?? "",
    ));
export const accessClosed = "Доступ к системе закрыт. Обратитесь к администратору.";
export const saveFailed = "Не удалось сохранить данные. Повторите попытку.";
export const loadFailed = "Не удалось загрузить данные. Проверьте подключение и повторите попытку.";
/** Turns a database or network failure into a message the employee can act on; never leaks technical text. */
export function friendlyError(
  error: { message?: string; code?: string } | null | undefined,
  fallback: string = saveFailed,
) {
  const message = error?.message ?? "";
  const code = error?.code;
  if (code === "42501" || /row-level security|permission denied/i.test(message))
    return "Недостаточно прав для этого действия";
  if (code === "PGRST116") return "Запись не найдена или у вас нет к ней доступа";
  if (code === "23505") return "Такая запись уже существует";
  if (code === "23503") return "Связанная запись недоступна или используется";
  if (/unauthorized|jwt|token/i.test(message)) return "Сеанс истёк. Войдите в CRM заново.";
  return /[а-яё]/i.test(message) ? message : fallback;
}

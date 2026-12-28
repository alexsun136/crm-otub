// The training centre's own card: validation and the values it gives to documents. Pure: shared by the form, the server and tests.
import { z } from "zod";
import { phoneMessage, phonePattern } from "./crm-rules";

export const accountStatusNames = { active: "Действующий", archived: "Архивный" } as const;
export const licenseStatuses = ["Действует", "Приостановлена", "Прекращена", "Архивная"] as const;
const line = (max = 250) => z.string().trim().max(max).default("");
const digits = (label: string, lengths: number[], required = false) =>
  z
    .string()
    .trim()
    .default("")
    .refine(
      (value) =>
        (value === "" && !required) || (/^\d+$/.test(value) && lengths.includes(value.length)),
      `${label}: ${lengths.join(" или ")} цифр`,
    );
const phone = z.string().trim().regex(phonePattern, phoneMessage);
const email = z.email("Проверьте адрес электронной почты");
const optionalDate = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .default(null)
  .transform((value) => value || null);

export const organizationSchema = z.object({
  full_name: line(500),
  short_name: line(),
  inn: digits("ИНН", [10, 12]),
  kpp: digits("КПП", [9]),
  ogrn: digits("ОГРН", [13, 15]),
  okved: line(),
  okpo: digits("ОКПО", [8, 10]),
  legal_address: line(3000),
  actual_address: line(3000),
  postal_address: line(3000),
  director_position: line(),
  director_name: line(),
  director_position_genitive: line(),
  director_genitive: line(),
  acts_on_basis: line(),
  phone: z.union([phone, z.literal("")]).default(""),
  extra_phones: z.array(phone).max(10, "Не больше 10 дополнительных телефонов").default([]),
  email: z.union([email, z.literal("")]).default(""),
  extra_emails: z.array(email).max(10, "Не больше 10 дополнительных адресов").default([]),
  website: line(),
  contact_comment: line(3000),
});
export type OrganizationInput = z.input<typeof organizationSchema>;
export const accountSchema = z.object({
  id: z.uuid().optional(),
  bank: z.string().trim().min(1, "Укажите наименование банка").max(250),
  bik: digits("БИК", [9], true),
  account: digits("Расчётный счёт", [20], true),
  correspondent_account: digits("Корреспондентский счёт", [20]),
  is_primary: z.boolean().default(false),
  status: z.enum(["active", "archived"]).default("active"),
});
export type AccountInput = z.input<typeof accountSchema>;
export const licenseSchema = z.object({
  id: z.uuid().optional(),
  number: z.string().trim().min(1, "Укажите номер лицензии").max(250),
  issued_on: optionalDate,
  authority: line(500),
  valid_until: optionalDate,
  status: z.enum(licenseStatuses).default("Действует"),
  comment: line(3000),
  is_default: z.boolean().default(false),
});
export type LicenseInput = z.input<typeof licenseSchema>;

export type OrganizationSource = {
  organization: {
    full_name: string;
    short_name: string;
    inn: string;
    kpp: string;
    ogrn: string;
    legal_address: string;
    actual_address: string;
    postal_address: string;
    phone: string;
    email: string;
    website: string;
    director_position: string;
    director_name: string;
    director_position_genitive: string;
    director_genitive: string;
    acts_on_basis: string;
  } | null;
  accounts: {
    bank: string;
    bik: string;
    account: string;
    correspondent_account: string;
    is_primary: boolean;
    status: string;
  }[];
  licenses: {
    number: string;
    issued_on: string | null;
    authority: string;
    status: string;
    is_default: boolean;
  }[];
};
/** The account put into documents: the main one while it is in use, otherwise the first account in use. An archived account is never substituted. */
export function documentAccount<T extends { is_primary: boolean; status: string }>(
  accounts: T[],
): T | undefined {
  const open = accounts.filter((account) => account.status === "active");
  return open.find((account) => account.is_primary) ?? open[0];
}
/** The licence put into documents: the one marked for documents while it is valid, otherwise the first valid one. */
export function documentLicense<T extends { is_default: boolean; status: string }>(
  licenses: T[],
): T | undefined {
  const valid = licenses.filter((license) => license.status === "Действует");
  return valid.find((license) => license.is_default) ?? valid[0];
}
const ruDate = (value: string | null) => {
  const [y, m, d] = (value ?? "").split("-");
  return y && m && d ? `${d}.${m}.${y}` : "";
};
/** Values of the {{uc.*}} variables; every key is present, so an empty card gives empty strings. */
export function organizationValues(
  source: OrganizationSource | null | undefined,
): Record<string, string> {
  const o = source?.organization;
  const account = documentAccount(source?.accounts ?? []);
  const license = documentLicense(source?.licenses ?? []);
  return {
    "uc.name": o?.short_name || o?.full_name || "",
    "uc.fullname": o?.full_name || o?.short_name || "",
    "uc.inn": o?.inn ?? "",
    "uc.kpp": o?.kpp ?? "",
    "uc.ogrn": o?.ogrn ?? "",
    // The actual and postal addresses are filled in only when they differ from the legal one.
    "uc.address": o?.legal_address ?? "",
    "uc.fact_address": o?.actual_address || o?.legal_address || "",
    "uc.post_address": o?.postal_address || o?.legal_address || "",
    "uc.tel": o?.phone ?? "",
    "uc.email": o?.email ?? "",
    "uc.site": o?.website ?? "",
    "uc.director": o?.director_name ?? "",
    "uc.director_dolzhnost": o?.director_position ?? "",
    "uc.director_rod": o?.director_genitive ?? "",
    "uc.director_dolzhnost_rod": o?.director_position_genitive ?? "",
    "uc.osnovanie": o?.acts_on_basis ?? "",
    "uc.bank": account?.bank ?? "",
    "uc.bik": account?.bik ?? "",
    "uc.rs": account?.account ?? "",
    "uc.ks": account?.correspondent_account ?? "",
    "uc.license": license?.number ?? "",
    "uc.license_date": ruDate(license?.issued_on ?? null),
    "uc.license_organ": license?.authority ?? "",
  };
}

// Signature and stamp pictures ("facsimile") kept in the organisation card and put into a document only on request.
export const facsimileKinds = {
  // `rise`: a signature stands mostly above its line, a stamp hangs mostly below the «М.П.» mark.
  signature: {
    label: "Подпись руководителя",
    variable: "uc.signature",
    path: "signature_path",
    width: "signature_width_mm",
    rise: 0.6,
  },
  stamp: {
    label: "Печать организации",
    variable: "uc.stamp",
    path: "stamp_path",
    width: "stamp_width_mm",
    rise: 0.2,
  },
} as const;
export type FacsimileKind = keyof typeof facsimileKinds;
export const facsimileKindNames = ["signature", "stamp"] as const;
export const facsimileWidth = z.coerce
  .number("Укажите ширину в миллиметрах")
  .int("Ширина — целое число миллиметров")
  .min(10, "Ширина не меньше 10 мм")
  .max(120, "Ширина не больше 120 мм");
export const facsimileMaxSize = 2 * 1024 * 1024;
/** An administrator may always build a document with the signature and stamp; anyone else only with the mark an administrator set. */
export const facsimileAllowed = (
  row: { role: string; facsimile: boolean } | null | undefined,
): boolean => !!row && (row.role === "admin" || row.facsimile);
/** Why a document cannot be built with the signature and stamp; an empty string means it can. */
export function facsimileProblem(
  templateVariables: string[],
  uploaded: Record<FacsimileKind, boolean>,
): string {
  const wanted = facsimileKindNames.filter((kind) =>
    templateVariables.includes(facsimileKinds[kind].variable),
  );
  if (!wanted.length)
    return "В шаблоне нет мест для подписи и печати. Администратор добавляет в шаблон переменные {{uc.signature}} и {{uc.stamp}}.";
  const absent = wanted
    .filter((kind) => !uploaded[kind])
    .map((kind) => facsimileKinds[kind].label.toLowerCase());
  return absent.length
    ? `В карточке организации не загружено изображение: ${absent.join(", ")}. Его добавляет администратор в «Настройки» → «Организация».`
    : "";
}

import { z } from "zod";
import type { CrmPart } from "./crm-types";

/**
 * Списки, которые читаются с сервера постранично: поиск, фильтры и `.range()`
 * выполняются в БД под RLS вызывающего, поэтому рост базы не прячет записи.
 * Новый список — строка в `listConfigs`, ветка в `readCrmList` и перевод вью на `useCrmList`.
 */
export const listEntities = ["tasks", "clients", "documents"] as const;
export type ListEntity = (typeof listEntities)[number];

type FilterSpec =
  { kind: "uuid" } | { kind: "text"; max: number } | { kind: "enum"; values: readonly string[] };

export type ListConfig = {
  table: string;
  /** Колонки, по которым ищет поиск списка (ilike, OR). */
  search: readonly string[];
  order: { column: string; ascending: boolean };
  filters: Record<string, FilterSpec>;
  /** Части снимка, которые обновляются вместе с этим списком после сохранения. */
  scopes: readonly CrmPart[];
};

export const listConfigs: Record<ListEntity, ListConfig> = {
  tasks: {
    table: "tasks",
    search: ["title"],
    order: { column: "due_date", ascending: true },
    filters: {
      employee_id: { kind: "uuid" },
      client_id: { kind: "uuid" },
      deal_id: { kind: "uuid" },
      status: { kind: "text", max: 120 },
      priority: { kind: "enum", values: ["Обычный", "Высокий", "Низкий"] },
      // «today»/«overdue»/«upcoming» считаются от московской даты на сервере;
      // «completed» — статус справочника, который считается выполнением (для due-фильтров).
      due: { kind: "enum", values: ["today", "overdue", "upcoming"] },
      completed: { kind: "text", max: 120 },
    },
    scopes: ["work", "overview"],
  },
  clients: {
    // Список читается через RPC crm_list_clients: поиск (название, короткое название, ИНН,
    // почта, телефоны и основное контактное лицо) и страницы считает SQL под RLS;
    // table/search/order здесь описывают источник, а filters проверяет схема запроса.
    table: "clients",
    search: ["name", "short_name", "inn", "email"],
    order: { column: "updated_at", ascending: false },
    filters: {
      status: { kind: "text", max: 120 },
      employee_id: { kind: "uuid" },
    },
    scopes: ["clients"],
  },
  documents: {
    // Список читается через RPC crm_list_documents: поиск (номер, контрагент, контактное
    // лицо), фильтры раздел/вид/статус и порядок (КП и контракты — по дате создания,
    // договоры — по номеру) считает SQL под RLS; table/search/order описывают источник.
    table: "documents",
    search: ["number"],
    order: { column: "created_at", ascending: false },
    filters: {
      domain: { kind: "enum", values: ["training", "safety"] },
      kind: { kind: "enum", values: ["Предложение", "Договор", "Контракт"] },
      status: { kind: "text", max: 120 },
    },
    scopes: ["documents"],
  },
};

/** Пустая строка фильтра означает «выключен», поэтому она допустима для любого ключа. */
export const listQuerySchema = z
  .object({
    entity: z.enum(listEntities),
    page: z.coerce.number().int("Страница — целое число").min(1).max(100000).default(1),
    size: z.coerce.number().int("Размер страницы — целое число").min(1).max(100).default(10),
    search: z.string().trim().max(200, "Поисковый запрос слишком длинный").default(""),
    filters: z.record(z.string(), z.string()).default({}),
  })
  .superRefine((query, ctx) => {
    const config = listConfigs[query.entity];
    for (const [key, value] of Object.entries(query.filters)) {
      const spec = config.filters[key];
      if (!spec) {
        ctx.addIssue({
          code: "custom",
          message: `Неизвестный фильтр: ${key}`,
          path: ["filters", key],
        });
        continue;
      }
      if (value === "") continue;
      if (spec.kind === "uuid" && !z.uuid().safeParse(value).success)
        ctx.addIssue({
          code: "custom",
          message: "Фильтр должен быть идентификатором",
          path: ["filters", key],
        });
      if (spec.kind === "text" && value.length > spec.max)
        ctx.addIssue({
          code: "custom",
          message: "Значение фильтра слишком длинное",
          path: ["filters", key],
        });
      if (spec.kind === "enum" && !spec.values.includes(value))
        ctx.addIssue({
          code: "custom",
          message: "Недопустимое значение фильтра",
          path: ["filters", key],
        });
    }
    // Документы всегда листаются в пределах раздела и вкладки (вида): от них зависят
    // и выборка, и порядок, и счётчики вкладок.
    if (query.entity === "documents") {
      if (!query.filters["domain"])
        ctx.addIssue({
          code: "custom",
          message: "Укажите раздел документов",
          path: ["filters", "domain"],
        });
      if (!query.filters["kind"])
        ctx.addIssue({
          code: "custom",
          message: "Укажите вид документа",
          path: ["filters", "kind"],
        });
    }
  });

export type ListQuery = z.output<typeof listQuerySchema>;
export type ListResult<Row = unknown> = {
  rows: Row[];
  total: number;
  page: number;
  size: number;
  /** Число записей по вкладкам списка (документы — по видам) без поиска и статуса. */
  counts?: Record<string, number>;
};

/** Границы `.range()` для страницы: включительно с обеих сторон. */
export function listRange(page: number, size: number) {
  const from = (page - 1) * size;
  return { from, to: from + size - 1 };
}

/** Сколько страниц показывает пагинация; пустой список — одна страница. */
export function listPages(total: number, size: number) {
  return Math.max(1, Math.ceil(total / size));
}

/**
 * Шаблон ilike для поиска. Запятая и скобки ломают or-синтаксис PostgREST — заменяем пробелом;
 * `%`, `_` и обратный слэш экранируем, чтобы пользователь искал символы, а не маски.
 */
export function searchPattern(term: string) {
  const cleaned = term.replace(/[,()]/g, " ").replace(/[\\%_]/g, "\\$&");
  return `%${cleaned}%`;
}

/** Условие or для PostgREST: поиск по всем колонкам списка. */
export function searchOr(columns: readonly string[], pattern: string) {
  return columns.map((column) => `${column}.ilike.${pattern}`).join(",");
}

/** Списки, которые надо перезагрузить, когда обновляются перечисленные части снимка. */
export function listEntitiesForParts(parts: readonly CrmPart[]): ListEntity[] {
  return listEntities.filter((entity) =>
    listConfigs[entity].scopes.some((scope) => parts.includes(scope)),
  );
}

import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClientListRow, DocumentListRow, Task } from "./crm-types";
import { friendlyError, loadFailed, todayDate } from "./crm-rules";
import {
  listConfigs,
  listRange,
  searchOr,
  searchPattern,
  type ListQuery,
  type ListResult,
} from "./crm-list";

type Db = SupabaseClient<Database>;

/** Вкладки документов: виды, которые считаются в счётчиках вкладок. */
const documentKinds = ["Предложение", "Договор", "Контракт"] as const;

/**
 * Постраничное чтение списка под сессией вызывающего: RLS сам отсекает чужие строки.
 * Задачи читаются с `.range()` и точным count; контрагенты — RPC crm_list_clients,
 * где поиск по реквизитам и контактному лицу, страница и total считаются в SQL;
 * документы — RPC crm_list_documents (поиск, фильтры и порядок по номеру в SQL),
 * счётчики вкладок — отдельными count-запросами по видам.
 */
export async function readCrmList(
  db: Db,
  query: ListQuery,
): Promise<ListResult<Task | ClientListRow | DocumentListRow>> {
  if (query.entity === "tasks") return readTasks(db, query);
  if (query.entity === "clients") return readClients(db, query);
  if (query.entity === "documents") return readDocuments(db, query);
  throw new Error(loadFailed);
}

async function readTasks(db: Db, query: ListQuery): Promise<ListResult<Task>> {
  const config = listConfigs.tasks;
  const filters = query.filters;
  const today = todayDate();
  const completed = filters["completed"] || "Выполнена";
  let builder = db.from("tasks").select("*", { count: "exact" });
  if (query.search) builder = builder.or(searchOr(config.search, searchPattern(query.search)));
  for (const key of ["employee_id", "client_id", "deal_id", "status", "priority"] as const) {
    const value = filters[key];
    if (value) builder = builder.eq(key, value);
  }
  const due = filters["due"];
  if (due === "today") builder = builder.eq("due_date", today).neq("status", completed);
  if (due === "overdue") builder = builder.lt("due_date", today).neq("status", completed);
  if (due === "upcoming") builder = builder.gte("due_date", today).neq("status", completed);
  const { from, to } = listRange(query.page, query.size);
  // Второй ключ сортировки делает порядок стабильным между страницами.
  const { data, error, count } = await builder
    .order(config.order.column, { ascending: config.order.ascending })
    .order("id")
    .range(from, to);
  if (error) throw new Error(friendlyError(error, loadFailed));
  return { rows: data ?? [], total: count ?? 0, page: query.page, size: query.size };
}

async function readClients(db: Db, query: ListQuery): Promise<ListResult<ClientListRow>> {
  const filters = query.filters;
  const employee = filters["employee_id"];
  const { from } = listRange(query.page, query.size);
  const { data, error } = await db.rpc("crm_list_clients", {
    p_search: query.search,
    p_status: filters["status"] ?? "",
    ...(employee ? { p_employee_id: employee } : {}),
    p_limit: query.size,
    p_offset: from,
  });
  if (error) throw new Error(friendlyError(error, loadFailed));
  const rows = (data ?? []) as ClientListRow[];
  // total считает count(*) over () в самой функции — RLS применяется и к нему;
  // на странице за пределами выдачи строк нет, и total неизвестен.
  return { rows, total: rows[0]?.total ?? 0, page: query.page, size: query.size };
}

async function readDocuments(db: Db, query: ListQuery): Promise<ListResult<DocumentListRow>> {
  const filters = query.filters;
  const domain = filters["domain"] ?? "";
  const { from } = listRange(query.page, query.size);
  const [list, ...counts] = await Promise.all([
    db.rpc("crm_list_documents", {
      p_domain: domain,
      p_kind: filters["kind"] ?? "",
      p_search: query.search,
      p_status: filters["status"] ?? "",
      p_limit: query.size,
      p_offset: from,
    }),
    ...documentKinds.map((kind) =>
      db
        .from("documents")
        .select("id", { count: "exact", head: true })
        .eq("domain", domain)
        .eq("kind", kind),
    ),
  ]);
  if (list.error) throw new Error(friendlyError(list.error, loadFailed));
  const rows = (list.data ?? []).map((row) => row.doc as DocumentListRow);
  const byKind: Record<string, number> = {};
  documentKinds.forEach((kind, index) => {
    const result = counts[index];
    if (result?.error) throw new Error(friendlyError(result.error, loadFailed));
    byKind[kind] = result?.count ?? 0;
  });
  // total считает count(*) over () в самой функции — RLS применяется и к нему;
  // на странице за пределами выдачи строк нет, и total неизвестен.
  return {
    rows,
    total: list.data?.[0]?.total ?? 0,
    page: query.page,
    size: query.size,
    counts: byKind,
  };
}

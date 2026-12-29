import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Task } from "./crm-types";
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

/**
 * Постраничное чтение списка под сессией вызывающего: RLS сам отсекает чужие строки,
 * `.range()` и count дают страницу и полное число записей без молчаливых лимитов.
 */
export async function readCrmList(db: Db, query: ListQuery): Promise<ListResult<Task>> {
  if (query.entity === "tasks") return readTasks(db, query);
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

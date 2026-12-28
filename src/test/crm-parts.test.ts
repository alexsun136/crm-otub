import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { readCrmPart } from "@/lib/crm.server";
import { mergeCrmParts } from "@/lib/crm-parts";
import { accessClosed } from "@/lib/crm-rules";
import type { CrmPart, CrmPartPayload } from "@/lib/crm-types";

type Row = { data: unknown; error: { message?: string } | null };
const ok = (data: unknown): Row => ({ data, error: null });
const fail = (message: string): Row => ({ data: null, error: { message } });

/** Заглушка Supabase: каждая таблица отдаёт заранее заданный ответ, цепочка вызовов — та же. */
function fakeDb(tables: Record<string, Row>, active: Row = ok(true)) {
  const builder = (name: string) => {
    const result = tables[name] ?? ok([]);
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "limit", "eq"]) chain[method] = () => chain;
    chain["maybeSingle"] = () => Promise.resolve(result);
    chain["then"] = (
      onFulfilled: (value: Row) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(onFulfilled, onRejected);
    return chain;
  };
  return {
    from: (name: string) => builder(name),
    rpc: () => Promise.resolve(active),
  } as unknown as SupabaseClient<Database>;
}

afterEach(() => vi.restoreAllMocks());

describe("readCrmPart", () => {
  it("не роняет раздел, если второстепенная выборка не загрузилась", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDb({
      directories: fail("boom"),
      service_directions: ok([{ id: "direction-1" }]),
      services: ok([{ id: "service-1" }]),
      employees: ok([]),
      profiles: ok({ id: "user-1" }),
      user_roles: ok([{ user_id: "user-1", role: "manager", facsimile: false }]),
    });
    const result = await readCrmPart(db, "user-1", "core");
    if (result.part !== "core") throw new Error("ожидалась часть core");
    expect(result.data.directories).toEqual([]);
    expect(result.data.serviceDirections).toEqual([{ id: "direction-1" }]);
    expect(result.data.userId).toBe("user-1");
    expect(result.warnings).toEqual(["справочники"]);
    expect(quiet).toHaveBeenCalled();
  });

  it("оставляет остальные таблицы раздела, когда одна из них недоступна", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDb({
      clients: ok([{ id: "client-1" }]),
      contacts: fail("boom"),
      interactions: ok([]),
      client_contacts: ok([]),
      client_files: ok([{ id: "file-1" }]),
    });
    const result = await readCrmPart(db, "user-1", "clients");
    if (result.part !== "clients") throw new Error("ожидалась часть clients");
    expect(result.data.clients).toEqual([{ id: "client-1" }]);
    expect(result.data.contacts).toEqual([]);
    expect(result.data.files).toEqual([{ id: "file-1" }]);
    expect(result.warnings).toEqual(["контакты"]);
  });

  it("закрывает доступ, если сотрудник заблокирован", async () => {
    await expect(readCrmPart(fakeDb({}, ok(false)), "user-1", "core")).rejects.toThrow(
      accessClosed,
    );
  });

  it("отклоняет неизвестный раздел", async () => {
    await expect(readCrmPart(fakeDb({}), "user-1", "mystery" as CrmPart)).rejects.toThrow(
      "Неизвестный раздел",
    );
  });
});

describe("mergeCrmParts", () => {
  const payload = (part: CrmPart, data: object, warnings: string[] = []) =>
    ({ part, data, warnings }) as unknown as CrmPartPayload;

  it("склеивает данные частей и собирает предупреждения", () => {
    const merged = mergeCrmParts([
      payload("clients", { clients: [{ id: "client-1" }] }, ["контакты"]),
      payload("core", { services: [{ id: "service-1" }] }),
      payload("documents", { documents: [] }, ["шаблоны документов"]),
    ]);
    expect(merged.clients).toEqual([{ id: "client-1" }]);
    expect(merged.services).toEqual([{ id: "service-1" }]);
    expect(merged.warnings).toEqual(["контакты", "шаблоны документов"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  listEntitiesForParts,
  listPages,
  listQuerySchema,
  listRange,
  searchOr,
  searchPattern,
} from "@/lib/crm-list";

describe("listQuerySchema", () => {
  it("подставляет значения по умолчанию", () => {
    const query = listQuerySchema.parse({ entity: "tasks" });
    expect(query).toEqual({ entity: "tasks", page: 1, size: 10, search: "", filters: {} });
  });

  it("принимает допустимые фильтры задач", () => {
    const query = listQuerySchema.parse({
      entity: "tasks",
      page: 3,
      size: 20,
      search: "звонок",
      filters: {
        employee_id: "a0000000-0000-4000-8000-000000000001",
        status: "В работе",
        priority: "Высокий",
        due: "overdue",
        completed: "Выполнена",
      },
    });
    expect(query.page).toBe(3);
    expect(query.filters["due"]).toBe("overdue");
  });

  it("пустая строка фильтра означает «выключен» и допустима", () => {
    const query = listQuerySchema.parse({
      entity: "tasks",
      filters: { employee_id: "", status: "", due: "" },
    });
    expect(query.filters["employee_id"]).toBe("");
  });

  it("отклоняет неизвестную сущность, страницу и размер вне границ", () => {
    expect(listQuerySchema.safeParse({ entity: "deals" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ entity: "tasks", page: 0 }).success).toBe(false);
    expect(listQuerySchema.safeParse({ entity: "tasks", size: 101 }).success).toBe(false);
    expect(listQuerySchema.safeParse({ entity: "tasks", size: 1.5 }).success).toBe(false);
    expect(listQuerySchema.safeParse({ entity: "tasks", search: "я".repeat(201) }).success).toBe(
      false,
    );
  });

  it("принимает допустимые фильтры контрагентов", () => {
    const query = listQuerySchema.parse({
      entity: "clients",
      page: 2,
      size: 20,
      search: "ромашка",
      filters: { status: "Активный", employee_id: "a0000000-0000-4000-8000-000000000001" },
    });
    expect(query.entity).toBe("clients");
    expect(query.page).toBe(2);
    expect(query.filters["status"]).toBe("Активный");
  });

  it("отклоняет чужие фильтры контрагентов и недопустимые значения", () => {
    expect(
      listQuerySchema.safeParse({ entity: "clients", filters: { priority: "Высокий" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "clients", filters: { employee_id: "не uuid" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "clients", filters: { status: "я".repeat(121) } })
        .success,
    ).toBe(false);
    expect(listQuerySchema.safeParse({ entity: "clients", filters: { status: "" } }).success).toBe(
      true,
    );
  });

  it("принимает допустимые фильтры документов", () => {
    const query = listQuerySchema.parse({
      entity: "documents",
      page: 2,
      size: 10,
      search: "ромашка",
      filters: { domain: "training", kind: "Договор", status: "Подписан" },
    });
    expect(query.entity).toBe("documents");
    expect(query.filters["kind"]).toBe("Договор");
  });

  it("документы требуют раздел и вид, чужие фильтры отклоняются", () => {
    const base = { entity: "documents", filters: { domain: "training", kind: "Предложение" } };
    expect(listQuerySchema.safeParse(base).success).toBe(true);
    expect(
      listQuerySchema.safeParse({ entity: "documents", filters: { kind: "Предложение" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "documents", filters: { domain: "training" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({
        entity: "documents",
        filters: { domain: "training", kind: "Предложение", status: "" },
      }).success,
    ).toBe(true);
    expect(
      listQuerySchema.safeParse({
        entity: "documents",
        filters: { domain: "other", kind: "Предложение" },
      }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({
        entity: "documents",
        filters: { domain: "training", kind: "Акт" },
      }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({
        entity: "documents",
        filters: { domain: "training", kind: "Предложение", priority: "Высокий" },
      }).success,
    ).toBe(false);
  });

  it("отклоняет неизвестный фильтр и недопустимые значения", () => {
    expect(listQuerySchema.safeParse({ entity: "tasks", filters: { hacker: "1" } }).success).toBe(
      false,
    );
    expect(
      listQuerySchema.safeParse({ entity: "tasks", filters: { employee_id: "не uuid" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "tasks", filters: { priority: "Срочный" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "tasks", filters: { due: "tomorrow" } }).success,
    ).toBe(false);
    expect(
      listQuerySchema.safeParse({ entity: "tasks", filters: { status: "я".repeat(121) } }).success,
    ).toBe(false);
  });
});

describe("границы страниц", () => {
  it("listRange даёт включительные границы .range()", () => {
    expect(listRange(1, 10)).toEqual({ from: 0, to: 9 });
    expect(listRange(3, 10)).toEqual({ from: 20, to: 29 });
    expect(listRange(2, 4)).toEqual({ from: 4, to: 7 });
  });

  it("listPages: пустой список — одна страница", () => {
    expect(listPages(0, 10)).toBe(1);
    expect(listPages(25, 10)).toBe(3);
    expect(listPages(20, 10)).toBe(2);
  });
});

describe("поиск", () => {
  it("экранирует маски ilike и символы or-синтаксиса", () => {
    expect(searchPattern("50%_x")).toBe("%50\\%\\_x%");
    expect(searchPattern("a,b(c)")).toBe("%a b c %");
    expect(searchPattern("слэш\\")).toBe("%слэш\\\\%");
  });

  it("строит or по всем колонкам списка", () => {
    expect(searchOr(["title", "comment"], "%звон%")).toBe(
      "title.ilike.%звон%,comment.ilike.%звон%",
    );
  });
});

describe("инвалидация списков", () => {
  it("refresh частей work/overview перезагружает список задач", () => {
    expect(listEntitiesForParts(["work"])).toEqual(["tasks"]);
    expect(listEntitiesForParts(["overview"])).toEqual(["tasks"]);
    expect(listEntitiesForParts(["work", "overview"])).toEqual(["tasks"]);
  });

  it("refresh части clients перезагружает список контрагентов", () => {
    expect(listEntitiesForParts(["clients"])).toEqual(["clients"]);
    expect(listEntitiesForParts(["clients", "overview"])).toEqual(["tasks", "clients"]);
  });

  it("refresh части documents перезагружает список документов", () => {
    expect(listEntitiesForParts(["documents"])).toEqual(["documents"]);
    expect(listEntitiesForParts(["documents", "overview"])).toEqual(["tasks", "documents"]);
  });

  it("чужие части не трогают списки", () => {
    expect(listEntitiesForParts(["requests"])).toEqual([]);
    expect(listEntitiesForParts(["core", "organization"])).toEqual([]);
  });
});

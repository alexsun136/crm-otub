import { describe, expect, it } from "vitest";
import {
  positionRemainder,
  requestInput,
  registerInput,
  requestPreviewAmount,
  requestStatusLabel,
  reservedByPosition,
  type Request,
  type RequestService,
} from "@/lib/requests";
import {
  deleteRequest,
  methodistRequests,
  registerRequest,
  saveRequest,
  setRequestStatus,
} from "@/lib/requests.server";

const DOC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROGRAM = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SERVICE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const REQ = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const request = (over: Partial<Request> = {}): Request => ({
  id: REQ,
  document_id: DOC,
  item_id: PROGRAM,
  program_name: "Программа А",
  unit_price: 100,
  learners_count: 2,
  amount: 200,
  status: "draft",
  desired_start: null,
  comment: "",
  invoice_id: null,
  reg_number: "",
  reg_year: null,
  registered_at: null,
  created_by: OWNER,
  demo: false,
  created_at: "2026-12-26",
  updated_at: "2026-12-26",
  ...over,
});
const service = (over: Partial<RequestService> = {}): RequestService => ({
  id: "s1",
  request_id: REQ,
  item_id: SERVICE,
  name: "Услуга Б",
  unit_price: 50,
  quantity: 2,
  ...over,
});

describe("остаток по позициям", () => {
  it("черновик и отправленная резервируют, отменённая освобождает", () => {
    const requests = [
      request({ id: "r1", learners_count: 2, status: "draft" }),
      request({ id: "r2", learners_count: 3, status: "submitted" }),
      request({ id: "r3", learners_count: 4, status: "cancelled" }),
    ];
    const services = [
      service({ request_id: "r1", quantity: 1 }),
      service({ request_id: "r3", quantity: 5 }),
    ];
    const reserved = reservedByPosition(requests, services);
    expect(reserved.get(PROGRAM)).toBe(5);
    expect(reserved.get(SERVICE)).toBe(1);
  });
  it("у рамочного договора остаток не ограничен", () => {
    expect(positionRemainder(5, 9, true)).toBeNull();
    expect(positionRemainder(5, 2, false)).toBe(3);
    expect(positionRemainder(5, 9, false)).toBe(0);
  });
  it("сумма заявки = обучение + услуги", () => {
    expect(requestPreviewAmount(2, 100, [{ unit_price: 50, quantity: 2 }])).toBe(300);
  });
  it("статусы по-русски", () => {
    expect(requestStatusLabel("draft")).toBe("Черновик");
    expect(requestStatusLabel("registered")).toBe("Зарегистрирована");
  });
});

describe("схема заявки", () => {
  it("не принимает нулевое количество слушателей и услуг", () => {
    expect(
      requestInput.safeParse({ document_id: DOC, item_id: PROGRAM, learners_count: 0 }).success,
    ).toBe(false);
    expect(
      requestInput.safeParse({
        document_id: DOC,
        item_id: PROGRAM,
        learners_count: 1,
        services: [{ item_id: SERVICE, quantity: 0 }],
      }).success,
    ).toBe(false);
  });
  it("регистрация требует номер и год", () => {
    expect(registerInput.safeParse({ id: REQ, reg_number: "  ", reg_year: 2026 }).success).toBe(
      false,
    );
    expect(registerInput.safeParse({ id: REQ, reg_number: "12", reg_year: 2026 }).success).toBe(
      true,
    );
  });
});

type Call = { table: string; op: string; filters: Record<string, unknown>; payload?: unknown };
function fakeDb(rules: (call: Call) => { data?: unknown; error?: { message: string } | null }) {
  const make = (
    table: string,
    op: string,
    filters: Record<string, unknown>,
    payload?: unknown,
  ): Record<string, unknown> => {
    const api: Record<string, unknown> = {
      select: () => api,
      order: () => api,
      limit: () => api,
      eq: (key: string, value: unknown) => {
        filters[key] = value;
        return api;
      },
      insert: (body: unknown) => make(table, "insert", filters, body),
      update: (body: unknown) => make(table, "update", filters, body),
      delete: () => make(table, "delete", filters),
      single: async () => rules({ table, op, filters, payload }),
      maybeSingle: async () => rules({ table, op, filters, payload }),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve(rules({ table, op, filters, payload })).then(resolve, reject),
    };
    return api;
  };
  return {
    from: (table: string) => make(table, "select", {}),
    rpc: async (name: string, args: unknown) =>
      rules({ table: `rpc:${name}`, op: "rpc", filters: {}, payload: args }),
  } as never;
}

const baseRules = (
  over: { status?: string; role?: string; editing?: boolean; kind?: string } = {},
) => {
  let requestsSelects = 0;
  return (call: Call) => {
    if (call.table === "documents")
      return {
        data: {
          id: DOC,
          kind: over.kind ?? "Договор",
          status: over.status ?? "Подписан",
          owner_id: OWNER,
          demo: false,
          contract_type: "С фиксированной стоимостью",
        },
      };
    if (call.table === "user_roles") return { data: { role: over.role ?? "manager" } };
    if (call.table === "requests" && call.op === "select") {
      requestsSelects += 1;
      return {
        data:
          over.editing && requestsSelects === 1 ? { status: "draft", document_id: DOC } : request(),
      };
    }
    if (call.table === "requests") return { data: { id: REQ } };
    return { data: null, error: null };
  };
};

describe("серверные заявки", () => {
  const input = {
    document_id: DOC,
    item_id: PROGRAM,
    learners_count: 2,
    services: [{ item_id: SERVICE, quantity: 2 }],
  };
  it("чужой менеджер заявку не ведёт", async () => {
    await expect(saveRequest(fakeDb(baseRules()), OTHER, input)).rejects.toThrow(
      "ответственный менеджер",
    );
  });
  it("заявка только по подписанному договору", async () => {
    await expect(
      saveRequest(fakeDb(baseRules({ status: "Черновик" })), OWNER, input),
    ).rejects.toThrow("Подписан");
  });
  it("контракт в «Действует» принимает заявку", async () => {
    const result = await saveRequest(
      fakeDb(baseRules({ kind: "Контракт", status: "Действует" })),
      OWNER,
      input,
    );
    expect(result.id).toBe(REQ);
  });
  it("исполненный контракт заявку не принимает", async () => {
    await expect(
      saveRequest(fakeDb(baseRules({ kind: "Контракт", status: "Исполнен" })), OWNER, input),
    ).rejects.toThrow("Действует");
  });
  it("владелец создаёт черновик и услуги", async () => {
    const calls: Call[] = [];
    const rules = baseRules();
    const db = fakeDb((call) => {
      calls.push(call);
      return rules(call);
    });
    const result = await saveRequest(db, OWNER, input);
    expect(result.id).toBe(REQ);
    expect(calls.some((call) => call.table === "requests" && call.op === "insert")).toBe(true);
    expect(calls.some((call) => call.table === "request_services" && call.op === "insert")).toBe(
      true,
    );
  });
  it("правит только черновик", async () => {
    const rules = (call: Call) =>
      call.table === "requests" && call.op === "select"
        ? { data: { status: "submitted", document_id: DOC } }
        : baseRules()(call);
    await expect(saveRequest(fakeDb(rules), OWNER, { ...input, id: REQ })).rejects.toThrow(
      "черновике",
    );
  });
  it("удаляет только черновик", async () => {
    const rules = (call: Call) =>
      call.table === "requests" && call.op === "select"
        ? { data: { status: "registered" } }
        : baseRules()(call);
    await expect(deleteRequest(fakeDb(rules), REQ)).rejects.toThrow("черновик");
  });
  it("отправка идёт в базу (скан проверяет триггер)", async () => {
    const calls: Call[] = [];
    const rules = baseRules();
    const result = await setRequestStatus(
      fakeDb((call) => {
        calls.push(call);
        return rules(call);
      }),
      REQ,
      "submitted",
    );
    expect(result.id).toBe(REQ);
    expect(
      calls.some(
        (call) =>
          call.table === "requests" &&
          call.op === "update" &&
          (call.payload as { status?: string }).status === "submitted",
      ),
    ).toBe(true);
  });
  it("регистрация вызывает функцию базы с номером и годом", async () => {
    const calls: Call[] = [];
    const db = fakeDb((call) => {
      calls.push(call);
      return { data: [{ id: REQ, status: "registered", reg_number: "12", reg_year: 2026 }] };
    });
    const result = await registerRequest(db, { id: REQ, reg_number: "12", reg_year: 2026 });
    expect(result?.status).toBe("registered");
    expect(calls[0]?.table).toBe("rpc:register_request");
    expect(calls[0]?.payload).toEqual({ p_id: REQ, p_reg_number: "12", p_reg_year: 2026 });
  });
  it("окно методиста читает функцию без цен", async () => {
    const db = fakeDb(() => ({
      data: [
        {
          id: REQ,
          company: "ООО Ромашка",
          program_name: "Программа А",
          learners_count: 2,
          status: "submitted",
          scan_name: "scan.pdf",
          scan_file_id: "f1",
        },
      ],
    }));
    const rows = await methodistRequests(db);
    expect(rows[0]?.company).toBe("ООО Ромашка");
    expect(rows[0]).not.toHaveProperty("unit_price");
  });
});

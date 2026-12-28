import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CrmData, Document } from "@/lib/crm-types";
import { ContractCard } from "@/components/crm/contract-card";

const mocks = vi.hoisted(() => ({ data: {} as CrmData, call: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => mocks.call,
}));
vi.mock("@/components/crm/store", () => ({
  useCrm: () => ({ data: mocks.data, refresh: vi.fn() }),
  useStateChange: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/components/crm/forms", () => ({ parseLines: () => [] }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// Карточка принадлежит менеджеру owner-1; зритель — сотрудник с указанной ролью.
const contract = {
  id: "contract-1",
  owner_id: "owner-1",
  kind: "Договор",
  number: "7-2026/УЦ",
  date: "2026-12-17",
  contract_type: "С фиксированной стоимостью",
  status: "Черновик",
  total: 100,
} as Document;
function show(role: string, userId = "viewer-1") {
  mocks.data = {
    documents: [contract],
    templates: [],
    clients: [],
    contacts: [],
    employees: [],
    clientContacts: [],
    deals: [],
    directories: [],
    roles: [{ user_id: userId, role, facsimile: false }],
    userId,
    documentFiles: [],
    addenda: [
      {
        id: "addendum-1",
        document_id: contract.id,
        number: 1,
        date: "2026-12-18",
        changes: "",
        total: null,
        template_id: null,
      },
    ],
    invoices: [
      {
        id: "invoice-1",
        document_id: contract.id,
        addendum_id: null,
        number: "42",
        date: "2026-12-18",
        amount: 100,
        comment: "",
        created_at: "2026-12-18",
        created_by_name: "",
      },
    ],
    contractFiles: [
      {
        id: "act-1",
        document_id: contract.id,
        addendum_id: null,
        invoice_id: null,
        kind: "act",
        name: "Акт.docx",
        size: 100,
        created_at: "2026-12-19",
      },
      {
        id: "invoice-file-1",
        document_id: contract.id,
        addendum_id: null,
        invoice_id: "invoice-1",
        kind: "invoice",
        name: "Скан счёта.pdf",
        size: 100,
        created_at: "2026-12-19",
      },
    ],
  } as unknown as CrmData;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ContractCard id={contract.id} onClose={vi.fn()} open={vi.fn()} />
    </QueryClientProvider>,
  );
}
const tab = (name: RegExp | string) => fireEvent.click(screen.getByRole("tab", { name }));
const button = (name: string | RegExp) => screen.queryByRole("button", { name });

describe("кнопки карточки договора по ролям", () => {
  it("менеджер-владелец ведёт файлы и соглашения, но не счета", () => {
    show("manager", "owner-1");
    tab(/Бухгалтерия/);
    expect(button("Добавить счёт")).not.toBeInTheDocument();
    expect(button("Файл счёта")).not.toBeInTheDocument();
    expect(button("Удалить счёт 42")).not.toBeInTheDocument();
    expect(button("Загрузить акт")).toBeVisible();
    expect(button("Удалить Акт.docx")).toBeVisible();
    expect(button("Удалить Скан счёта.pdf")).not.toBeInTheDocument();
    expect(button("Скачать Скан счёта.pdf")).toBeVisible();
    tab("Файлы и сканы");
    expect(button("Загрузить файл")).toBeVisible();
    tab(/Доп\. соглашения/);
    expect(button("Создать дополнительное соглашение")).toBeVisible();
    expect(button("Скан соглашения")).toBeVisible();
  });

  it("бухгалтер ведёт счета всех договоров, но не файлы и не соглашения", () => {
    show("accountant");
    expect(screen.getByRole("button", { name: /Изменить/ })).toBeDisabled();
    expect(screen.getByLabelText("Статус договора")).toBeDisabled();
    tab(/Бухгалтерия/);
    expect(button("Добавить счёт")).toBeVisible();
    expect(button("Файл счёта")).toBeVisible();
    expect(button("Удалить счёт 42")).toBeVisible();
    expect(button("Удалить Скан счёта.pdf")).toBeVisible();
    expect(button("Загрузить акт")).not.toBeInTheDocument();
    expect(button("Удалить Акт.docx")).not.toBeInTheDocument();
    expect(button("Скачать Акт.docx")).toBeVisible();
    tab("Файлы и сканы");
    expect(button("Загрузить файл")).not.toBeInTheDocument();
    tab(/Доп\. соглашения/);
    expect(button("Создать дополнительное соглашение")).not.toBeInTheDocument();
    expect(button("Сформировать соглашение")).not.toBeInTheDocument();
    expect(button("Скан соглашения")).not.toBeInTheDocument();
    // Счета внутри допсоглашения бухгалтеру доступны: они ведутся по счёту, а не по файлу.
    expect(button("Добавить счёт")).toBeVisible();
  });

  it("руководитель меняет договор, соглашения и файлы, но не счета", () => {
    show("leader");
    expect(screen.getByRole("button", { name: /Изменить/ })).toBeEnabled();
    tab(/Бухгалтерия/);
    expect(button("Добавить счёт")).not.toBeInTheDocument();
    expect(button("Файл счёта")).not.toBeInTheDocument();
    expect(button("Удалить Скан счёта.pdf")).not.toBeInTheDocument();
    expect(button("Загрузить акт")).toBeVisible();
    expect(button("Удалить Акт.docx")).toBeVisible();
    tab("Файлы и сканы");
    expect(button("Загрузить файл")).toBeVisible();
    tab(/Доп\. соглашения/);
    expect(button("Создать дополнительное соглашение")).toBeVisible();
    expect(button("Сформировать соглашение")).toBeVisible();
    expect(button("Скан соглашения")).toBeVisible();
  });

  it("администратор делает всё", () => {
    show("admin");
    tab(/Бухгалтерия/);
    expect(button("Добавить счёт")).toBeVisible();
    expect(button("Загрузить акт")).toBeVisible();
    expect(button("Удалить Скан счёта.pdf")).toBeVisible();
    tab("Файлы и сканы");
    expect(button("Загрузить файл")).toBeVisible();
    tab(/Доп\. соглашения/);
    expect(button("Создать дополнительное соглашение")).toBeVisible();
    expect(button("Скан соглашения")).toBeVisible();
  });

  it("методист без своего договора только читает", () => {
    show("methodist");
    expect(screen.getByRole("button", { name: /Изменить/ })).toBeDisabled();
    tab(/Бухгалтерия/);
    expect(button("Добавить счёт")).not.toBeInTheDocument();
    expect(button("Загрузить акт")).not.toBeInTheDocument();
    tab("Файлы и сканы");
    expect(button("Загрузить файл")).not.toBeInTheDocument();
    tab(/Доп\. соглашения/);
    expect(button("Создать дополнительное соглашение")).not.toBeInTheDocument();
  });
});

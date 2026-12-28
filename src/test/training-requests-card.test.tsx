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

const contract = {
  id: "contract-1",
  owner_id: "owner-1",
  kind: "Договор",
  number: "8-2026/УЦ",
  date: "2026-12-26",
  contract_type: "Рамочный",
  status: "Подписан",
  total: 0,
} as Document;
function show(over: Partial<Document> = {}) {
  mocks.call.mockResolvedValue([]);
  mocks.data = {
    documents: [{ ...contract, ...over }],
    templates: [],
    clients: [],
    contacts: [],
    employees: [],
    clientContacts: [],
    deals: [],
    directories: [],
    roles: [{ user_id: "owner-1", role: "manager", facsimile: false }],
    userId: "owner-1",
    documentFiles: [],
    addenda: [],
    invoices: [],
    contractFiles: [],
    requests: [],
    requestServices: [],
  } as unknown as CrmData;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ContractCard id={contract.id} onClose={vi.fn()} open={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("вкладка «Заявки» в карточке", () => {
  it("есть у договора, в том числе рамочного", () => {
    show();
    expect(screen.getByRole("tab", { name: /Заявки/ })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: /Заявки/ }));
    expect(screen.getByRole("button", { name: /Новая заявка/ })).toBeVisible();
    expect(screen.getByText("Заявок по этому договору пока нет.")).toBeVisible();
  });
  it("показывает заявку и её статус", () => {
    show();
    mocks.data = {
      ...mocks.data,
      requests: [
        {
          id: "r1",
          document_id: contract.id,
          item_id: "p1",
          program_name: "Программа А",
          unit_price: 100,
          learners_count: 2,
          amount: 200,
          status: "submitted",
          desired_start: null,
          comment: "",
          invoice_id: null,
          reg_number: "",
          reg_year: null,
          registered_at: null,
          created_by: "owner-1",
          demo: false,
          created_at: "2026-12-26",
          updated_at: "2026-12-26",
        },
      ],
    } as unknown as CrmData;
    cleanup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ContractCard id={contract.id} onClose={vi.fn()} open={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: /Заявки/ }));
    expect(screen.getByText("Программа А · 2 чел.")).toBeVisible();
    expect(screen.getByText("Отправлена")).toBeVisible();
  });
  it("у контракта в «Действует» вкладка и создание есть", () => {
    show({ kind: "Контракт", status: "Действует" } as Partial<Document>);
    expect(screen.getByRole("tab", { name: /Заявки/ })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: /Заявки/ }));
    expect(screen.getByRole("button", { name: /Новая заявка/ })).toBeVisible();
  });
  it("у исполненного контракта заявки не создаются", () => {
    show({ kind: "Контракт", status: "Исполнен" } as Partial<Document>);
    fireEvent.click(screen.getByRole("tab", { name: /Заявки/ }));
    expect(screen.queryByRole("button", { name: /Новая заявка/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Заявки создаются только по контракту в статусе «Действует»."),
    ).toBeVisible();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  kind: "Договор",
  number: "7-2026/УЦ",
  date: "2026-12-17",
  contract_type: "С фиксированной стоимостью",
  status: "Черновик",
  total: 100,
  document_flow: "",
  edo_operator: "",
  edo_identifier: "",
} as Document;

function show(flow = "") {
  mocks.data = {
    documents: [{ ...contract, document_flow: flow }],
    templates: [],
    clients: [],
    contacts: [],
    employees: [],
    clientContacts: [],
    deals: [],
    directories: [],
    roles: [{ user_id: "user-1", role: "admin", facsimile: false }],
    userId: "user-1",
    documentFiles: [],
    invoices: [],
    addenda: [],
    contractFiles: [],
  } as unknown as CrmData;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ContractCard id={contract.id} onClose={vi.fn()} open={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("tab", { name: /Бухгалтерия/ }));
}

describe("документооборот в карточке договора", () => {
  it("стоит над счетами и по умолчанию ничего не выбрано", () => {
    show();
    expect(screen.getByText("Документооборот")).toBeVisible();
    expect(screen.getByLabelText("Вид документооборота")).toHaveValue("");
    // The invoices block follows the new row, so the accounting tab keeps its usual order.
    expect(screen.getByText(/Счета/)).toBeVisible();
  });

  it("на новом договоре не выдаёт пустой выбор за сохранённый", () => {
    show();
    expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Вид документооборота"), {
      target: { value: "Бумажный" },
    });
    expect(screen.getByRole("button", { name: "Сохранить" })).toBeEnabled();
  });

  it("раскрывает оператора и идентификатор только для ЭДО", () => {
    show();
    expect(screen.queryByLabelText("Оператор ЭДО *")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Вид документооборота"), { target: { value: "ЭДО" } });
    expect(screen.getByLabelText("Оператор ЭДО *")).toBeVisible();
    expect(screen.getByLabelText("Идентификатор ЭДО")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Вид документооборота"), {
      target: { value: "Бумажный" },
    });
    expect(screen.queryByLabelText("Оператор ЭДО *")).not.toBeInTheDocument();
  });

  it("не даёт сохранить ЭДО без оператора", () => {
    show();
    fireEvent.change(screen.getByLabelText("Вид документооборота"), { target: { value: "ЭДО" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Выберите оператора ЭДО");
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("отправляет выбранный вид на сервер", async () => {
    mocks.call.mockResolvedValue({
      document_flow: "ЭДО",
      edo_operator: "ТЕНЗОР",
      edo_identifier: "123",
    });
    show();
    fireEvent.change(screen.getByLabelText("Вид документооборота"), { target: { value: "ЭДО" } });
    fireEvent.change(screen.getByLabelText("Оператор ЭДО *"), { target: { value: "ТЕНЗОР" } });
    fireEvent.change(screen.getByLabelText("Идентификатор ЭДО"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith({
        data: {
          document_id: contract.id,
          document_flow: "ЭДО",
          edo_operator: "ТЕНЗОР",
          edo_identifier: "123",
        },
      }),
    );
  });
});

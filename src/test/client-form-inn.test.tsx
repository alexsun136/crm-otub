import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CrmData } from "@/lib/crm-types";
import type { Party } from "@/lib/inn";

const mocks = vi.hoisted(() => ({ data: {} as CrmData, call: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => mocks.call,
}));
vi.mock("@/components/crm/store", () => ({
  useCrm: () => ({ data: mocks.data, refresh: vi.fn() }),
}));
vi.mock("@/components/ui/dialog", () => ({
  DialogTitle: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  DialogDescription: ({ children }: { children?: unknown }) => <p>{children as never}</p>,
}));
vi.mock("@/components/crm/auth", () => ({
  useCrmAuth: () => ({ user: { id: "user-1", email: "admin@example.com" } }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children?: unknown }) => children,
}));

import { ClientForm } from "@/components/crm/client-form";

const party: Party = {
  kind: "LEGAL",
  name: 'ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО "СБЕРБАНК РОССИИ"',
  shortName: "ПАО СБЕРБАНК",
  personName: "",
  inn: "7707083893",
  kpp: "773601001",
  ogrn: "1027700132195",
  address: "г Москва, ул Вавилова, д 19",
  director: "Греф Герман Оскарович",
  position: "Президент, председатель правления",
  status: "ACTIVE",
  statusLabel: "Действует",
  actualAt: "2026-12-17",
};

beforeEach(() => {
  mocks.data = {
    clients: [],
    contacts: [],
    employees: [{ id: "emp-1", user_id: "user-1", name: "Администратор", demo: false }],
    roles: [{ user_id: "user-1", role: "admin" }],
    directories: [],
    documents: [],
    deals: [],
    tasks: [],
    profiles: [],
  } as unknown as CrmData;
  mocks.call.mockResolvedValue(party);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ClientForm onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  return screen.getByLabelText("ИНН");
}

describe("заполнение контрагента по ИНН", () => {
  it("после ввода ИНН подставляет реквизиты из ЕГРЮЛ", async () => {
    const inn = show();
    fireEvent.change(inn, { target: { value: "7707083893" } });
    fireEvent.blur(inn);
    await waitFor(() => expect(mocks.call).toHaveBeenCalledWith({ data: { inn: "7707083893" } }));
    await waitFor(() => expect(screen.getByLabelText("Полное название *")).toHaveValue(party.name));
    expect(screen.getByLabelText("Сокращённое название")).toHaveValue("ПАО СБЕРБАНК");
    expect(screen.getByLabelText("КПП")).toHaveValue("773601001");
    expect(screen.getByLabelText("ФИО руководителя")).toHaveValue("Греф Герман Оскарович");
    expect(screen.getByText(/ЕГРЮЛ на 17.12.2026/)).toBeVisible();
  });

  it("не трогает поля, заполненные вручную", async () => {
    const inn = show();
    const name = screen.getByLabelText("Полное название *");
    fireEvent.change(name, { target: { value: "Как в договоре" } });
    fireEvent.change(inn, { target: { value: "7707083893" } });
    fireEvent.blur(inn);
    await waitFor(() => expect(screen.getByLabelText("КПП")).toHaveValue("773601001"));
    expect(screen.getByLabelText("Полное название *")).toHaveValue("Как в договоре");
  });

  it("не обращается к сервису, пока ИНН неполный", async () => {
    const inn = show();
    fireEvent.change(inn, { target: { value: "7707" } });
    fireEvent.blur(inn);
    expect(mocks.call).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Найти/ })).toBeDisabled();
  });

  it("объясняет, когда сервис ничего не нашёл", async () => {
    mocks.call.mockResolvedValue(null);
    const inn = show();
    fireEvent.change(inn, { target: { value: "7707083893" } });
    fireEvent.blur(inn);
    expect(await screen.findByText("В ЕГРЮЛ и ЕГРИП не найдено — заполните вручную")).toBeVisible();
  });
});

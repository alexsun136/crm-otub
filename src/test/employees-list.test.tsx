import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CrmData } from "@/lib/crm-types";
import { Employees } from "@/components/crm/employees";

const mocks = vi.hoisted(() => ({ call: vi.fn(), storeData: null as unknown as CrmData }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => mocks.call,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const adminId = "33333333-3333-4333-8333-333333333333";
const employee = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  name: "Анна Петрова",
  email: "anna@example.com",
  job_title: "Главный бухгалтер",
  phone: "+7 (495) 123-45-67",
  extension: "214",
  birth_date: "1990-05-17",
  hired_at: "2024-09-01",
  active: true,
  demo: false,
  created_at: "2024-09-01T09:00:00Z",
};
const blocked = {
  ...employee,
  id: "44444444-4444-4444-8444-444444444444",
  user_id: "55555555-5555-4555-8555-555555555555",
  name: "Иван Смирнов",
  email: "ivan@example.com",
  job_title: "Менеджер",
  active: false,
};
const storeData = {
  employees: [employee, blocked],
  roles: [
    { user_id: adminId, role: "admin", facsimile: true },
    { user_id: employee.user_id, role: "accountant", facsimile: false },
    { user_id: blocked.user_id, role: "manager", facsimile: false },
  ],
  userId: adminId,
} as unknown as CrmData;

function showEmployees() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Employees data={storeData} />
    </QueryClientProvider>,
  );
}

vi.mock("@/components/crm/store", () => ({
  useCrm: () => ({ data: mocks.storeData, refresh: vi.fn() }),
}));

mocks.storeData = storeData;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("список сотрудников", () => {
  it("показывает таблицу с отделами, ролями и статусами", () => {
    showEmployees();
    expect(screen.getByRole("columnheader", { name: "Имя" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Отдел" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Роль доступа" })).toBeVisible();
    expect(screen.getByText("Анна Петрова")).toBeVisible();
    expect(screen.getByText("Бухгалтерия")).toBeVisible();
    expect(screen.getByText("Главный бухгалтер")).toBeVisible();
    expect(screen.getByText("Активен")).toBeVisible();
    expect(screen.getByText("Заблокирован")).toBeVisible();
  });

  it("показывает всех сотрудников без строки поиска", () => {
    showEmployees();
    expect(screen.getByText("Анна Петрова")).toBeVisible();
    expect(screen.getByText("Иван Смирнов")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: /Поиск/ })).not.toBeInTheDocument();
  });

  it("администратор задаёт новый пароль в карточке", async () => {
    mocks.call.mockResolvedValue({ success: true });
    showEmployees();
    fireEvent.click(screen.getByRole("button", { name: "Открыть карточку Анна Петрова" }));
    expect(screen.getByRole("heading", { name: "Пароль" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Новый пароль"), { target: { value: "NovyjParol123" } });
    fireEvent.change(screen.getByLabelText("Повторите пароль"), {
      target: { value: "NovyjParol123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Задать пароль" }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith({
        data: { user_id: employee.user_id, password: "NovyjParol123" },
      }),
    );
  });

  it("не отправляет несовпадающие пароли", () => {
    showEmployees();
    fireEvent.click(screen.getByRole("button", { name: "Открыть карточку Анна Петрова" }));
    fireEvent.change(screen.getByLabelText("Новый пароль"), { target: { value: "NovyjParol123" } });
    fireEvent.change(screen.getByLabelText("Повторите пароль"), {
      target: { value: "DrugojParol123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Задать пароль" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Пароли не совпадают");
    expect(mocks.call).not.toHaveBeenCalled();
  });
});

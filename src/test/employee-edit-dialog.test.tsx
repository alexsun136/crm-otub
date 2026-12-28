import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CrmData } from "@/lib/crm-types";
import { EmployeeDialog } from "@/components/crm/employees";

const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => mocks.call,
}));
vi.mock("@/components/crm/store", () => ({
  useCrm: () => ({ data: {} as CrmData, refresh: vi.fn() }),
  useStateChange: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/components/crm/forms", () => ({
  RecordDialog: () => null,
  DocumentPreview: () => null,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const employee = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  name: "Анна Петрова",
  email: "anna@example.com",
  job_title: "Менеджер",
  phone: "+7 (495) 123-45-67",
  extension: "214",
  birth_date: "1990-05-17",
  hired_at: "2024-09-01",
  active: true,
  demo: false,
  created_at: "2024-09-01T09:00:00Z",
};

function showEdit() {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EmployeeDialog employee={employee} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

describe("редактирование карточки сотрудника", () => {
  it("открывается с заполненными полями и без выбора роли", () => {
    showEdit();
    expect(screen.getByText("Карточка сотрудника")).toBeVisible();
    expect(screen.getByLabelText("Имя и фамилия *")).toHaveValue("Анна Петрова");
    expect(screen.getByLabelText("Добавочный номер")).toHaveValue("214");
    expect(screen.getByLabelText("Дата рождения")).toHaveValue("17.05.1990");
    expect(screen.getByLabelText("Дата приёма на работу")).toHaveValue("01.09.2024");
    expect(screen.queryByLabelText("Роль *")).not.toBeInTheDocument();
  });

  it("показывает почту только для чтения — вход меняется отдельно", () => {
    showEdit();
    expect(screen.getByLabelText(/Электронная почта/)).toHaveValue("anna@example.com");
    expect(screen.getByLabelText(/Электронная почта/)).toBeDisabled();
    expect(screen.getByText("Почта входа не меняется")).toBeVisible();
  });

  it("отправляет изменённые поля вместе с идентификатором", async () => {
    const onClose = showEdit();
    fireEvent.change(screen.getByLabelText("Телефон"), { target: { value: "+7 (495) 765-43-21" } });
    fireEvent.change(screen.getByLabelText("Добавочный номер"), { target: { value: "310" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: employee.id,
          phone: "+7 (495) 765-43-21",
          extension: "310",
          name: "Анна Петрова",
          birth_date: "1990-05-17",
        }),
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("не отправляет дату рождения позже даты приёма", async () => {
    showEdit();
    fireEvent.change(screen.getByLabelText("Дата приёма на работу"), {
      target: { value: "01.09.1985" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Дата рождения не может быть позже даты приёма на работу",
    );
    expect(mocks.call).not.toHaveBeenCalled();
  });
});

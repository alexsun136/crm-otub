import { describe, expect, it } from "vitest";
import { employeeEditSchema, employeeRoles, employeeSchema } from "@/lib/crm.functions";

const base = {
  name: "Анна Петрова",
  email: "anna@example.com",
  job_title: "Менеджер",
  role: "manager",
  origin: "https://crm.example.com",
};

describe("карточка сотрудника", () => {
  it("lists accountant and methodist among assignable roles", () => {
    expect(employeeRoles).toEqual(["manager", "accountant", "methodist", "leader", "admin"]);
    expect(employeeSchema.safeParse({ ...base, role: "accountant" }).success).toBe(true);
    expect(employeeSchema.safeParse({ ...base, role: "methodist" }).success).toBe(true);
  });

  it("keeps the new fields optional and empty by default", () => {
    const parsed = employeeSchema.parse(base);
    expect(parsed).toMatchObject({ phone: "", extension: "", birth_date: "", hired_at: "" });
  });

  it("takes phone, extension and both dates", () => {
    const parsed = employeeSchema.parse({
      ...base,
      phone: "+7 (495) 123-45-67",
      extension: " 214 ",
      birth_date: "1990-05-17",
      hired_at: "2024-09-01",
    });
    expect(parsed).toMatchObject({
      phone: "+7 (495) 123-45-67",
      extension: "214",
      birth_date: "1990-05-17",
      hired_at: "2024-09-01",
    });
  });

  it("refuses a birth date later than the hire date", () => {
    const result = employeeSchema.safeParse({
      ...base,
      birth_date: "2025-01-01",
      hired_at: "2024-01-01",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Дата рождения не может быть позже даты приёма на работу",
    );
  });

  it("accepts only the calendar format the form sends", () => {
    expect(employeeSchema.safeParse({ ...base, birth_date: "17.05.1990" }).success).toBe(false);
    expect(employeeSchema.safeParse({ ...base, hired_at: "2024-13-01" }).success).toBe(false);
  });

  it("limits the extension to twenty characters", () => {
    expect(employeeSchema.safeParse({ ...base, extension: "1".repeat(20) }).success).toBe(true);
    expect(employeeSchema.safeParse({ ...base, extension: "1".repeat(21) }).success).toBe(false);
  });

  it("still rejects an unknown role", () => {
    expect(employeeSchema.safeParse({ ...base, role: "бухгалтер" }).success).toBe(false);
  });
});

describe("правка карточки сотрудника", () => {
  const id = "11111111-1111-4111-8111-111111111111";

  it("не требует почту и роль — они меняются отдельно", () => {
    const parsed = employeeEditSchema.parse({
      id,
      name: "Анна Петрова",
      job_title: "Бухгалтер",
      phone: "+7 (495) 123-45-67",
      extension: "214",
      birth_date: "1990-05-17",
      hired_at: "2024-09-01",
    });
    expect(parsed).toMatchObject({
      id,
      name: "Анна Петрова",
      job_title: "Бухгалтер",
      phone: "+7 (495) 123-45-67",
      extension: "214",
      birth_date: "1990-05-17",
      hired_at: "2024-09-01",
    });
  });

  it("сохраняет пустые поля, чтобы их можно было очистить", () => {
    const parsed = employeeEditSchema.parse({
      id,
      name: "Анна Петрова",
      phone: "",
      extension: "",
      birth_date: "",
      hired_at: "",
    });
    expect(parsed).toMatchObject({ phone: "", extension: "", birth_date: "", hired_at: "" });
  });

  it("требует идентификатор сотрудника", () => {
    expect(employeeEditSchema.safeParse({ name: "Анна Петрова" }).success).toBe(false);
    expect(employeeEditSchema.safeParse({ id: "emp-1", name: "Анна Петрова" }).success).toBe(false);
  });

  it("держит дату рождения раньше даты приёма", () => {
    const result = employeeEditSchema.safeParse({
      id,
      name: "Анна Петрова",
      birth_date: "2025-01-01",
      hired_at: "2024-01-01",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Дата рождения не может быть позже даты приёма на работу",
    );
  });

  it("не даёт сохранить пустое имя", () => {
    expect(employeeEditSchema.safeParse({ id, name: "   " }).success).toBe(false);
  });
});

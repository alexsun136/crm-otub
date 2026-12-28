import { describe, expect, it, vi } from "vitest";
import { clientSchema, todayDate } from "@/lib/crm-rules";
import { dateProblem, formatRuDate, maskDate, parseRuDate } from "@/lib/dates";

describe("date field", () => {
  it("puts the dots in while the user types digits", () => {
    expect(maskDate("1")).toBe("1");
    expect(maskDate("161")).toBe("16.1");
    expect(maskDate("16122026")).toBe("16.12.2026");
    expect(maskDate("16.12.20269")).toBe("16.12.2026");
    expect(maskDate("2026-12-16")).toBe("16.12.2026");
  });
  it("turns ДД.ММ.ГГГГ into the stored date and back", () => {
    expect(parseRuDate("16.12.2026")).toBe("2026-12-16");
    expect(formatRuDate("2026-12-16")).toBe("16.12.2026");
    expect(formatRuDate(null)).toBe("");
  });
  it("takes today's date in Moscow time, not UTC", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T22:30:00Z"));
    expect(todayDate()).toBe("2026-12-28");
    vi.useRealTimers();
  });
  it("refuses unfinished and impossible dates", () => {
    expect(parseRuDate("16.12.20")).toBeNull();
    expect(parseRuDate("31.02.2024")).toBeNull();
    expect(parseRuDate("29.02.2024")).toBe("2024-02-29");
    expect(parseRuDate("01.13.2024")).toBeNull();
    expect(parseRuDate("01.01.0024")).toBeNull();
  });
  it("explains the problem next to the field", () => {
    const today = "2026-12-16";
    expect(dateProblem("", { today, future: false })).toBe("");
    expect(dateProblem("16.12", { today, future: true })).toBe("Введите дату в формате ДД.ММ.ГГГГ");
    expect(dateProblem("17.12.2026", { today, future: true })).toBe("");
    expect(dateProblem("17.12.2026", { today, future: false })).toBe(
      "Дата не может быть позже сегодняшней",
    );
    expect(dateProblem("16.12.2026", { today, future: false })).toBe("");
  });
  it("does not save a birth date or a passport issue date in the future", () => {
    const base = {
      type: "Физическое лицо",
      name: "Иванов Иван Иванович",
      employee_id: "11111111-1111-4111-8111-111111111111",
      status: "Новый",
    };
    const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    expect(
      clientSchema.safeParse({
        ...base,
        birth_date: todayDate(),
        passport_issue_date: "2015-05-20",
      }).success,
    ).toBe(true);
    expect(clientSchema.safeParse({ ...base, birth_date: tomorrow }).success).toBe(false);
    expect(clientSchema.safeParse({ ...base, passport_issue_date: tomorrow }).success).toBe(false);
  });
});

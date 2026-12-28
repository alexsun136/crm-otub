import { describe, expect, it } from "vitest";
import {
  clientContactDraftSchema,
  fullDate,
  shortDate,
  compareDocuments,
  compareProposalsCreated,
  mainContactLink,
  canAccess,
  seesAllEmployees,
  missingEmployeeCardColumns,
  directoryValues,
  directoryValueByBehavior,
  isOverdue,
  proposalTotal,
  lineSchema,
} from "@/lib/crm-rules";
describe("CRM rules", () => {
  it("calculates each position by listeners and price, not hours", () => {
    expect(
      proposalTotal([
        { quantity: 12, price: 2500 },
        { quantity: 3, price: 1500 },
      ]),
    ).toBe(34500);
  });
  it("managers only access owned records", () => {
    expect(canAccess("other", "me", "manager")).toBe(false);
    expect(canAccess("me", "me", "manager")).toBe(true);
  });
  it("leaders access all employee records", () => {
    expect(canAccess("other", "me", "leader")).toBe(true);
  });
  it("admins access all employee records", () => {
    expect(canAccess("other", "me", "admin")).toBe(true);
  });
  it("completed tasks are not overdue", () => {
    expect(isOverdue({ due_date: "2026-12-03", status: "Выполнена" }, "2026-12-04")).toBe(false);
    expect(isOverdue({ due_date: "2026-12-03", status: "В работе" }, "2026-12-04")).toBe(true);
  });
  it("uses directory order for select options", () => {
    const entries = [
      { id: "1", kind: "client_source", value: "Рекомендация", position: 30, behavior: null },
      { id: "2", kind: "client_source", value: "Сайт", position: 10, behavior: null },
      { id: "3", kind: "client_status", value: "Новый", position: 10, behavior: null },
    ];
    expect(directoryValues(entries, "client_source")).toEqual(["Сайт", "Рекомендация"]);
  });
  it("keeps a renamed completed status out of overdue tasks", () => {
    const entries = [
      { id: "1", kind: "task_status", value: "Готово", position: 30, behavior: "completed" },
    ];
    const completed = directoryValueByBehavior(entries, "task_status", "completed", "Выполнена");
    expect(completed).toBe("Готово");
    expect(isOverdue({ due_date: "2026-12-03", status: "Готово" }, "2026-12-04", completed)).toBe(
      false,
    );
  });
  it("requires a program name and a non-negative quantity", () => {
    expect(lineSchema.safeParse({ name: "", hours: 16, quantity: 1, price: 2500 }).success).toBe(
      false,
    );
    expect(
      lineSchema.safeParse({ name: "Охрана труда", hours: 16, quantity: -1, price: 2500 }).success,
    ).toBe(false);
  });
});
import { friendlyError, roleNames } from "@/lib/crm-rules";
describe("access and error rules", () => {
  it("keeps accountant and methodist at manager level until rights are assigned", () => {
    expect(seesAllEmployees("accountant")).toBe(false);
    expect(seesAllEmployees("methodist")).toBe(false);
    expect(seesAllEmployees("manager")).toBe(false);
    expect(seesAllEmployees("leader")).toBe(true);
    expect(seesAllEmployees("admin")).toBe(true);
  });
  it("tells a missing employee-card column apart from other database errors", () => {
    expect(
      missingEmployeeCardColumns({
        code: "PGRST204",
        message: "Could not find the 'birth_date' column of 'employees' in the schema cache",
      }),
    ).toBe(true);
    expect(
      missingEmployeeCardColumns({
        message: 'column "extension" of relation "employees" does not exist',
      }),
    ).toBe(true);
    expect(
      missingEmployeeCardColumns({
        code: "42501",
        message: "new row violates row-level security policy",
      }),
    ).toBe(false);
    expect(missingEmployeeCardColumns(null)).toBe(false);
  });
  it("names every role, including accountant and methodist", () => {
    expect(roleNames).toEqual({
      admin: "Администратор",
      leader: "Руководитель",
      manager: "Менеджер",
      accountant: "Бухгалтер",
      methodist: "Методист",
    });
  });
  it("explains a denied direct request instead of leaking database text", () => {
    expect(
      friendlyError({
        message: 'new row violates row-level security policy for table "clients"',
        code: "42501",
      }),
    ).toBe("Недостаточно прав для этого действия");
  });
  it("keeps the rule text raised by the database", () => {
    expect(friendlyError({ message: "Нельзя изменить собственную роль", code: "P0001" })).toBe(
      "Нельзя изменить собственную роль",
    );
  });
  it("never shows technical English text to the employee", () => {
    expect(friendlyError({ message: "TypeError: Failed to fetch" })).toBe(
      "Не удалось сохранить данные. Повторите попытку.",
    );
  });
});

import { selectableServices, serviceLine, serviceSchema } from "@/lib/crm-rules";
describe("service catalog rules", () => {
  const direction = "11111111-1111-4111-8111-111111111111";
  const training = {
    kind: "training",
    direction_id: direction,
    name: "Антитеррористическая защищенность",
    price: 2800,
    hours: 72,
    issued_documents: ["Удостоверение о повышении квалификации"],
  };
  it("rejects a negative price", () => {
    expect(serviceSchema.safeParse({ ...training, price: -1 }).success).toBe(false);
  });
  it("allows a free service with a zero price", () => {
    expect(serviceSchema.safeParse({ ...training, price: 0 }).success).toBe(true);
  });
  it("allows service names up to 1000 characters and rejects longer names", () => {
    expect(serviceSchema.safeParse({ ...training, name: "П".repeat(1000) }).success).toBe(true);
    expect(serviceSchema.safeParse({ ...training, name: "П".repeat(1001) }).success).toBe(false);
  });
  it("defaults training to rubles per person and other services to a service unit", () => {
    expect(serviceSchema.parse(training)).toMatchObject({ currency: "Рубль", unit: "Человек" });
    expect(
      serviceSchema.parse({
        kind: "other",
        direction_id: direction,
        name: "Оценка профессиональных рисков",
        price: 30000,
      }),
    ).toMatchObject({ currency: "Рубль", unit: "Услуга" });
  });
  it("requires hours and an issued document for training", () => {
    expect(serviceSchema.safeParse({ ...training, hours: 0 }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...training, issued_documents: [] }).success).toBe(false);
  });
  it("copies name, base price, currency and unit into the document with quantity left to the manager", () => {
    expect(
      serviceLine({
        name: "Оценка рисков",
        price: 30000,
        currency: "Рубль",
        unit: "Услуга",
        hours: null,
      }),
    ).toEqual({
      name: "Оценка рисков",
      doc: "",
      hours: 0,
      quantity: 1,
      price: 30000,
      unit: "Услуга",
      currency: "Рубль",
    });
  });
  it("keeps archived services and archived directions out of new documents", () => {
    const directions = [
      { id: "a", status: "active" },
      { id: "b", status: "archived" },
    ];
    const services = [
      { id: "1", direction_id: "a", status: "active" },
      { id: "2", direction_id: "a", status: "archived" },
      { id: "3", direction_id: "b", status: "active" },
    ];
    expect(selectableServices(directions, services).map((service) => service.id)).toEqual(["1"]);
  });
});
import { clientSchema, duplicateClients, formatPhone, phonePattern } from "@/lib/crm-rules";
import {
  derivedClientFields,
  genitiveName,
  genitivePosition,
  shortPersonName,
} from "@/lib/declension";
describe("client cards", () => {
  const card = (
    over: Partial<{ inn: string; kpp: string; ogrn: string; phones: string[]; email: string }>,
  ) => ({ inn: "", kpp: "", ogrn: "", phones: [], email: "", ...over });
  const probe = (
    type: "Организация" | "Индивидуальный предприниматель" | "Физическое лицо",
    over: Partial<{ inn: string; kpp: string; ogrn: string; phones: string[]; email: string }>,
  ) => ({ type, inn: "", kpp: "", ogrn: "", phones: [], email: "", ...over });
  it("warns about an organisation with the same INN, and tells branches apart by KPP", () => {
    const clients = [card({ inn: "7701234567", kpp: "770101001" })];
    expect(duplicateClients(clients, probe("Организация", { inn: "7701234567" }))).toHaveLength(1);
    expect(
      duplicateClients(clients, probe("Организация", { inn: "7701234567", kpp: "770101001" })),
    ).toHaveLength(1);
    expect(
      duplicateClients(clients, probe("Организация", { inn: "7701234567", kpp: "780201002" })),
    ).toHaveLength(0);
    expect(duplicateClients(clients, probe("Организация", { inn: "" }))).toHaveLength(0);
  });
  it("warns about an entrepreneur with the same INN or OGRNIP", () => {
    const clients = [card({ inn: "770123456789", ogrn: "304770000000001" })];
    expect(
      duplicateClients(clients, probe("Индивидуальный предприниматель", { inn: "770123456789" })),
    ).toHaveLength(1);
    expect(
      duplicateClients(
        clients,
        probe("Индивидуальный предприниматель", { ogrn: "304770000000001" }),
      ),
    ).toHaveLength(1);
    expect(
      duplicateClients(
        clients,
        probe("Индивидуальный предприниматель", { inn: "500100732259", ogrn: "304500000000002" }),
      ),
    ).toHaveLength(0);
  });
  it("warns about an individual with the same phone or e-mail", () => {
    const clients = [card({ phones: ["+7 (999) 123-45-67"], email: "info@example.ru" })];
    expect(
      duplicateClients(clients, probe("Физическое лицо", { phones: ["+7 (999) 123-45-67"] })),
    ).toHaveLength(1);
    expect(
      duplicateClients(clients, probe("Физическое лицо", { email: "INFO@example.ru" })),
    ).toHaveLength(1);
    expect(
      duplicateClients(
        clients,
        probe("Физическое лицо", { phones: ["+7 (999) 000-00-00"], email: "other@example.ru" }),
      ),
    ).toHaveLength(0);
    expect(duplicateClients(clients, probe("Физическое лицо", {}))).toHaveLength(0);
  });
  it("formats phones as +7 (000) 000-00-00 and rejects other formats", () => {
    expect(formatPhone("89991234567")).toBe("+7 (999) 123-45-67");
    expect(formatPhone("+7 999 123 45 67")).toBe("+7 (999) 123-45-67");
    expect(formatPhone("9991234567")).toBe("+7 (999) 123-45-67");
    expect(formatPhone("+7 (999) 12")).toBe("+7 (999) 12");
    expect(formatPhone("+7 (")).toBe("");
    expect(phonePattern.test("+7 (999) 123-45-67")).toBe(true);
    const base = {
      type: "Физическое лицо",
      employee_id: "11111111-1111-4111-8111-111111111111",
      status: "Новый",
      name: "Иванов Дмитрий Сергеевич",
    };
    expect(
      clientSchema.safeParse({ ...base, phones: ["+7 (999) 123-45-67", "+7 (495) 000-00-00"] })
        .success,
    ).toBe(true);
    expect(clientSchema.safeParse({ ...base, phones: ["8 999 123 45 67"] }).success).toBe(false);
    expect(clientSchema.safeParse({ ...base, phones: ["+7 (999) 123-45-6"] }).success).toBe(false);
  });
  it("asks for the fields of the chosen client type", () => {
    const base = { employee_id: "11111111-1111-4111-8111-111111111111", status: "Новый" };
    expect(
      clientSchema.safeParse({
        ...base,
        type: "Организация",
        name: "ООО «Ромашка»",
        inn: "7701234567",
      }).success,
    ).toBe(true);
    expect(
      clientSchema.safeParse({
        ...base,
        type: "Организация",
        name: "ООО «Ромашка»",
        inn: "770123456789",
      }).success,
    ).toBe(false);
    expect(
      clientSchema.safeParse({
        ...base,
        type: "Индивидуальный предприниматель",
        name: "Индивидуальный предприниматель Иванов Дмитрий Сергеевич",
      }).success,
    ).toBe(false);
    expect(
      clientSchema.safeParse({
        ...base,
        type: "Индивидуальный предприниматель",
        person_name: "Иванов Дмитрий Сергеевич",
        name: "Индивидуальный предприниматель Иванов Дмитрий Сергеевич",
        inn: "770123456789",
        ogrn: "304770000000001",
      }).success,
    ).toBe(true);
    expect(clientSchema.safeParse({ ...base, type: "Физическое лицо", name: "" }).success).toBe(
      false,
    );
  });
  it("keeps optional passport details, birth date and registration address of an individual", () => {
    const base = {
      employee_id: "11111111-1111-4111-8111-111111111111",
      status: "Новый",
      type: "Физическое лицо",
      name: "Иванов Дмитрий Сергеевич",
    };
    const passport = {
      passport_series: "4511",
      passport_number: "123456",
      passport_issued_by: "Отделом УФМС России по Московской области",
      passport_issue_date: "2020-05-15",
      passport_department_code: "500-123",
      birth_date: "1990-04-12",
      actual_address: "г. Москва, ул. Лесная, д. 10",
    };
    expect(clientSchema.parse({ ...base, ...passport })).toMatchObject(passport);
    expect(clientSchema.parse(base)).toMatchObject({
      passport_series: "",
      passport_number: "",
      passport_issue_date: null,
      birth_date: null,
    });
    expect(clientSchema.safeParse({ ...base, passport_series: "12" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...base, passport_department_code: "500123" }).success).toBe(
      false,
    );
  });
  it("keeps an entrepreneur legal address when creating and editing, and allows it to be empty", () => {
    const base = {
      employee_id: "11111111-1111-4111-8111-111111111111",
      status: "Новый",
      type: "Индивидуальный предприниматель",
      person_name: "Иванов Дмитрий Сергеевич",
      name: "ИП Иванов Дмитрий Сергеевич",
    };
    const address = "г. Москва, ул. Лесная, д. 10";
    expect(clientSchema.parse({ ...base, address })).toMatchObject({ address });
    expect(
      clientSchema.parse({ ...base, id: "22222222-2222-4222-8222-222222222222", address }),
    ).toMatchObject({ address });
    expect(clientSchema.parse(base)).toMatchObject({ address: "" });
  });
  it("suggests the genitive case for names and positions", () => {
    expect(genitiveName("Иванов Дмитрий Сергеевич")).toBe("Иванова Дмитрия Сергеевича");
    expect(genitiveName("Соловьёва Анна Петровна")).toBe("Соловьёвой Анны Петровны");
    expect(genitiveName("Тестов Пётр Ильич")).toBe("Тестова Петра Ильича");
    expect(genitivePosition("Генеральный директор")).toBe("Генерального директора");
    expect(genitivePosition("Директор по развитию")).toBe("Директора по развитию");
    expect(genitivePosition("Заместитель генерального директора")).toBe(
      "Заместителя генерального директора",
    );
    expect(genitivePosition("Заведующий складом")).toBe("Заведующего складом");
    expect(genitivePosition("Главный бухгалтер")).toBe("Главного бухгалтера");
    expect(shortPersonName("Иванов Дмитрий Сергеевич")).toBe("Иванов Д.С.");
  });
  it("requires a name for a contact person and allows only the two link statuses", () => {
    const person = {
      name: "Петров Иван Сергеевич",
      position: "Директор",
      phone: "+7 (495) 123-45-67",
      email: "petrov@example.ru",
    };
    expect(clientContactDraftSchema.parse(person).status).toBe("Действует");
    expect(clientContactDraftSchema.parse({ ...person, status: "Уволен" }).status).toBe("Уволен");
    expect(clientContactDraftSchema.safeParse({ ...person, name: " " }).success).toBe(false);
    expect(clientContactDraftSchema.safeParse({ ...person, status: "В отпуске" }).success).toBe(
      false,
    );
    expect(clientContactDraftSchema.safeParse({ ...person, phone: "84951234567" }).success).toBe(
      false,
    );
  });
  it("shows the primary contact person of a client, or the first active one when none is marked", () => {
    const link = (contact: string, is_primary: boolean, status = "Действует", client_id = "a") => ({
      client_id,
      contact,
      is_primary,
      status,
    });
    expect(
      mainContactLink(
        [link("one", false), link("two", true), link("other", true, "Действует", "b")],
        "a",
      )?.contact,
    ).toBe("two");
    expect(
      mainContactLink([link("fired", false, "Уволен"), link("active", false)], "a")?.contact,
    ).toBe("active");
    expect(mainContactLink([link("fired", false, "Уволен")], "a")).toBeUndefined();
    expect(mainContactLink([link("other", true, "Действует", "b")], "a")).toBeUndefined();
  });
  it("shows every full or formerly abbreviated date as дд.мм.гггг in Moscow time", () => {
    expect(fullDate("2026-12-08T08:45:00Z")).toBe("08.12.2026");
    expect(fullDate("2026-03-04T22:30:00Z")).toBe("05.03.2026");
    expect(shortDate("2026-12-16")).toBe("16.12.2026");
  });
  it("sorts contracts and proposals by descending year and numeric sequence, not last update", () => {
    const documents = [
      { number: "6-2026/УЦ", date: "2026-12-16" },
      { number: "10-2026/УЦ", date: "2026-12-01" },
      { number: "7-2026/УЦ", date: "2026-12-17" },
      { number: "1-2027/УЦ", date: "2027-01-10" },
    ];
    expect(documents.sort(compareDocuments).map((document) => document.number)).toEqual([
      "1-2027/УЦ",
      "10-2026/УЦ",
      "7-2026/УЦ",
      "6-2026/УЦ",
    ]);
    const proposals = [
      { number: "КП-2026/0009", date: "2026-12-16" },
      { number: "КП-2026/0010", date: "2026-12-15" },
    ];
    expect(proposals.sort(compareDocuments).map((document) => document.number)).toEqual([
      "КП-2026/0010",
      "КП-2026/0009",
    ]);
  });
  it("fills the entrepreneur names for documents from the full name", () => {
    expect(
      derivedClientFields("Индивидуальный предприниматель", {
        person_name: "Иванов Дмитрий Сергеевич",
      }),
    ).toEqual({
      name: "Индивидуальный предприниматель Иванов Дмитрий Сергеевич",
      name_genitive: "Индивидуального предпринимателя Иванова Дмитрия Сергеевича",
      short_name: "ИП Иванов Д.С.",
    });
  });
  it("puts later-created proposals first regardless of number, document date or last edit", () => {
    const proposals = [
      {
        number: "КП-2026/0010",
        date: "2026-12-17",
        created_at: "2026-12-17T08:00:00Z",
        updated_at: "2026-12-18T10:00:00Z",
      },
      {
        number: "КП-2026/0009",
        date: "2026-12-15",
        created_at: "2026-12-17T09:00:00Z",
        updated_at: "2026-12-17T09:00:00Z",
      },
      {
        number: "КП-2026/0008",
        date: "2026-12-14",
        created_at: "2026-12-17T12:30:00+03:00",
        updated_at: "2026-12-17T09:30:00Z",
      },
    ];
    expect(proposals.sort(compareProposalsCreated).map((proposal) => proposal.number)).toEqual([
      "КП-2026/0008",
      "КП-2026/0009",
      "КП-2026/0010",
    ]);
  });
});

import { directionLabel, orderedDirections, issuedDocumentOptions } from "@/lib/crm-rules";
import { parseServiceImport } from "@/lib/service-import";
describe("service sub-directions and Excel import", () => {
  const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
  const directions = [
    { id: id(1), number: 1, name: "Обучение", parent_id: null, training: true, status: "active" },
    { id: id(3), number: 3, name: "Экология", parent_id: null, training: false, status: "active" },
    { id: id(5), number: 5, name: "Экология", parent_id: id(1), training: true, status: "active" },
    {
      id: id(4),
      number: 4,
      name: "Пожарная безопасность",
      parent_id: id(1),
      training: true,
      status: "active",
    },
    { id: id(6), number: 6, name: "Старое", parent_id: null, training: false, status: "archived" },
  ];
  const head = {
    row: 1,
    cells: [
      "Направление",
      "Название",
      "Описание",
      "Цена",
      "Часы",
      "Выдаваемые документы",
      "Ед. измерения",
    ],
  };
  const run = (...cells: string[][]) =>
    parseServiceImport(
      [head, ...cells.map((row, index) => ({ row: index + 2, cells: row }))],
      directions,
      [{ direction_id: id(4), name: "Уже есть" }],
    );
  it("offers the four new issued documents", () => {
    expect(issuedDocumentOptions).toEqual(
      expect.arrayContaining([
        "Протокол проверки знания, удостоверения о допуске к работам на высоте",
        "Личная книжка (при необходимости)",
        "Свидетельство об обучении, удостоверения установленного образца (без отметок)",
        "Протокол проверки знания, удостоверения о допуске к работам в ОЗП",
      ]),
    );
    expect(issuedDocumentOptions).toHaveLength(10);
  });
  it("lists sub-directions under their main direction", () => {
    expect(orderedDirections(directions).map((d) => d.id)).toEqual([
      id(1),
      id(4),
      id(5),
      id(3),
      id(6),
    ]);
    expect(directionLabel(directions, id(4))).toBe("Обучение / Пожарная безопасность");
  });
  it("imports a training row with hours and several issued documents", () => {
    const result = run([
      "Обучение / Пожарная безопасность",
      "ПБ для руководителей",
      "",
      "3 500,50",
      "72",
      "Сертификат; Личная книжка (при необходимости)",
      "",
    ]);
    expect(result.errors).toEqual([]);
    expect(result.services).toEqual([
      expect.objectContaining({
        kind: "training",
        direction_id: id(4),
        price: 3500.5,
        hours: 72,
        issued_documents: ["Сертификат", "Личная книжка (при необходимости)"],
      }),
    ]);
  });
  it("gives issued documents only to training directions", () => {
    const result = run(
      ["Экология", "x", "", "1", "", "", ""],
      ["Обучение / Экология", "Эколог", "", "100", "", "", ""],
      ["Старое", "y", "", "1", "", "", ""],
    );
    expect(result.services).toEqual([]);
    expect(result.errors).toHaveLength(3);
    expect(result.errors[0]).toContain("несколько");
    expect(result.errors[1]).toContain("Строка 3");
    expect(result.errors[2]).toContain("в архиве");
  });
  it("ignores hours and documents outside training and skips services that already exist", () => {
    const withOther = parseServiceImport(
      [
        head,
        { row: 2, cells: ["Старое", "a", "", "1"] },
        { row: 3, cells: ["Пожарная безопасность", "уже есть", "", "1", "8", "Сертификат"] },
        { row: 4, cells: ["Пожарная безопасность", "Новая", "", "0", "8", "Нет такого"] },
      ],
      directions.map((d) => (d.id === id(6) ? { ...d, status: "active" } : d)),
      [{ direction_id: id(4), name: "Уже есть" }],
    );
    expect(withOther.services).toEqual([expect.objectContaining({ kind: "other", name: "a" })]);
    expect(withOther.skipped).toBe(1);
    expect(withOther.errors).toEqual(["Строка 4: выдаваемого документа «Нет такого» нет в списке"]);
  });
});
import { readFileSync } from "node:fs";
import { readSheet } from "@/lib/xlsx";
describe("Excel reader", () => {
  it("reads the import template the app offers for download", () => {
    const rows = readSheet(new Uint8Array(readFileSync("public/downloads/shablon-uslug.xlsx")));
    expect(rows[0]).toEqual({
      row: 1,
      cells: [
        "Направление",
        "Название",
        "Описание",
        "Цена",
        "Часы",
        "Выдаваемые документы",
        "Ед. измерения",
      ],
    });
    expect(rows).toHaveLength(4);
    expect(rows[1]?.cells[3]).toBe("3500");
    expect(rows[3]?.cells[0]).toBe("Охрана труда");
  });
});

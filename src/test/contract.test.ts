import { describe, expect, it } from "vitest";
import {
  addendumSchema,
  addendumValues,
  contractTypesFor,
  contractValues,
  frameworkLines,
  lineProblems,
  missingContractData,
  templateFits,
  type ContractSource,
} from "@/lib/contract";
import { fillDocx, fillFileName, inspectTemplate, templateVariables } from "@/lib/docx-template";
import { numberInWords, rublesInWords } from "@/lib/money-words";
import { missingMessage } from "@/lib/proposal";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const source: ContractSource = {
  number: "3-2026/УЦ",
  date: "2026-12-14",
  vat: "НДС не облагается",
  paymentTerms: "100% предоплата",
  comment: "",
  lines: [
    {
      name: "Охрана труда",
      doc: "Удостоверение",
      hours: 40,
      quantity: 3,
      price: 2200,
      unit: "Человек",
    },
    { name: "Пожарная безопасность", hours: 16, quantity: 2, price: 1500.5, unit: "Человек" },
  ],
  client: {
    type: "Организация",
    name: "Общество с ограниченной ответственностью «Ромашка»",
    short_name: "ООО «Ромашка»",
    person_name: "",
    name_genitive: "Общества с ограниченной ответственностью «Ромашка»",
    inn: "5003136305",
    kpp: "500301001",
    ogrn: "1195027022717",
    address: "г. Видное, ул. Школьная, д. 1",
    actual_address: "",
    postal_address: "",
    bank: "ПАО Сбербанк",
    account: "40702810000000000001",
    correspondent_account: "30101810400000000225",
    bik: "044525225",
    phones: ["+7 (900) 000-00-00"],
    email: "info@example.ru",
    general_director: "Иванов Иван Иванович",
    director_genitive: "Иванова Ивана Ивановича",
    director_position: "Генеральный директор",
    director_position_genitive: "Генерального директора",
    acts_on_basis: "Устава",
    poa_number: "",
    poa_date: null,
    passport_series: "",
    passport_number: "",
    passport_issued_by: "",
    passport_issue_date: null,
    passport_department_code: "",
    birth_date: null,
  },
  contact: {
    name: "Петрова Анна Сергеевна",
    phone: "+7 (900) 111-11-11",
    email: "petrova@example.ru",
    position: "Специалист по охране труда",
  },
  manager: {
    name: "Кулаков Павел Андреевич",
    job_title: "Ведущий менеджер",
    phone: "+7 (499) 500-38-60",
    email: "sale@example.ru",
  },
  proposal: { number: "КП-2026/0004", date: "2026-12-08" },
};

describe("сумма прописью", () => {
  it("пишет рубли словами, копейки цифрами", () => {
    expect(rublesInWords(9601)).toBe("Девять тысяч шестьсот один рубль 00 копеек");
    expect(rublesInWords(12500.5)).toBe("Двенадцать тысяч пятьсот рублей 50 копеек");
    expect(rublesInWords(2002)).toBe("Две тысячи два рубля 00 копеек");
    expect(rublesInWords(0)).toBe("Ноль рублей 00 копеек");
  });
  it("согласует тысячи и миллионы", () => {
    expect(numberInWords(21000)).toBe("двадцать одна тысяча");
    expect(numberInWords(1000000)).toBe("один миллион");
    expect(numberInWords(5111014)).toBe("пять миллионов сто одиннадцать тысяч четырнадцать");
  });
});

describe("переменные договора", () => {
  const { values, rows } = contractValues(source);
  it("подставляет номер, дату, стоимость и порядок оплаты", () => {
    expect(values["contract.number"]).toBe("3-2026/УЦ");
    expect(values["contract.date"]).toBe("14.12.2026");
    expect(values["contract.total"]).toBe("9 601");
    expect(values["contract.total_words"]).toBe("Девять тысяч шестьсот один рубль 00 копеек");
    expect(values["contract.payment_terms"]).toBe("100% предоплата");
  });
  it("берёт реквизиты заказчика и руководителя из карточки контрагента", () => {
    expect(values["customer.full_name"]).toBe("Общество с ограниченной ответственностью «Ромашка»");
    expect(values["customer.kpp"]).toBe("500301001");
    expect(values["customer.bank_account"]).toBe("40702810000000000001");
    expect(values["customer.postal_address"]).toBe("г. Видное, ул. Школьная, д. 1");
    expect(values["signer.full_name_genitive"]).toBe("Иванова Ивана Ивановича");
    expect(values["signer.authority_basis"]).toBe("Устава");
    expect(values["contact.email"]).toBe("petrova@example.ru");
    expect(values["kp.number"]).toBe("КП-2026/0004");
  });
  it("даёт по строке на услугу с единицей измерения и суммой", () => {
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      "poz.number": "2",
      "poz.ed": "Человек",
      "poz.cena": "1 500,50",
      "poz.kolichestvo": "2",
      "poz.summa": "3 001",
    });
  });
  it.each([
    ["Иванов Иван Иванович", "И. И. Иванов"],
    ["  Солнцев   Александр  Олегович  ", "А. О. Солнцев"],
    ["Петрова Анна", "А. Петрова"],
    ["Иванов И. И.", "И. И. Иванов"],
    ["Салтыков-Щедрин Михаил Евграфович", "М. Е. Салтыков-Щедрин"],
    ["Иванов", "Иванов"],
    ["   ", ""],
  ])("сокращает ФИО «%s» в подпись «%s»", (name, expected) => {
    expect(
      contractValues({ ...source, client: { ...source.client!, general_director: name } }).values[
        "signer.short_name"
      ],
    ).toBe(expected);
  });
  it("показывает новую переменную в каталоге и подставляет её в DOCX и имя файла", () => {
    expect(templateVariables).toContainEqual({
      key: "signer.short_name",
      label: "Сокращённое ФИО руководителя заказчика (И. О. Фамилия)",
      group: "Подписант заказчика",
    });
    const file = zipSync({
      "word/document.xml": strToU8(
        "<w:document><w:body><w:p><w:r><w:t>Подпись: {{signer.short_name}}</w:t></w:r></w:p></w:body></w:document>",
      ),
    });
    expect(inspectTemplate(file)).toMatchObject({
      ok: true,
      variables: ["signer.short_name"],
      unknown: [],
    });
    const result = unzipSync(fillDocx(file, values, rows));
    const xml = strFromU8(result["word/document.xml"]!);
    expect(xml).toContain("Подпись: И. И. Иванов");
    expect(xml).not.toContain("{{signer.short_name}}");
    expect(fillFileName("Договор {{signer.short_name}}", values, "Договор")).toBe(
      "Договор И. И. Иванов",
    );
  });
  it("для физического лица подписант — сам заказчик", () => {
    const person = contractValues({
      ...source,
      client: {
        ...source.client!,
        type: "Физическое лицо",
        name: "Сидоров Пётр Ильич",
        name_genitive: "Сидорова Петра Ильича",
        general_director: "",
        director_genitive: "",
      },
    }).values;
    expect(person["customer.person_name"]).toBe("Сидоров Пётр Ильич");
    expect(person["signer.full_name"]).toBe("Сидоров Пётр Ильич");
    expect(person["signer.full_name_genitive"]).toBe("Сидорова Петра Ильича");
    expect(person["signer.short_name"]).toBe("П. И. Сидоров");
  });
  it("подставляет паспортные данные, дату рождения и адрес регистрации физического лица", () => {
    const personSource: ContractSource = {
      ...source,
      client: {
        ...source.client!,
        type: "Физическое лицо",
        name: "Сидоров Пётр Ильич",
        passport_series: "4511",
        passport_number: "123456",
        passport_issued_by: "Отделом УФМС России по Московской области",
        passport_issue_date: "2020-05-15",
        passport_department_code: "500-123",
        birth_date: "1990-04-12",
        actual_address: "г. Москва, ул. Лесная, д. 10",
      },
    };
    const filled = contractValues(personSource);
    expect(filled.values).toMatchObject({
      "customer.passport_series": "4511",
      "customer.passport_number": "123456",
      "customer.passport_issued_by": "Отделом УФМС России по Московской области",
      "customer.passport_issue_date": "15.05.2020",
      "customer.passport_department_code": "500-123",
      "customer.birth_date": "12.04.1990",
      "customer.registration_address": "г. Москва, ул. Лесная, д. 10",
    });
    const xml =
      "<w:document><w:body><w:p><w:r><w:t>Паспорт {{customer.passport_series}} {{customer.passport_number}}, выдан {{customer.passport_issued_by}} {{customer.passport_issue_date}}, код {{customer.passport_department_code}}; дата рождения {{customer.birth_date}}; адрес {{customer.registration_address}}</w:t></w:r></w:p></w:body></w:document>";
    const file = zipSync({ "word/document.xml": strToU8(xml) });
    expect(inspectTemplate(file)).toMatchObject({ ok: true, unknown: [] });
    const result = strFromU8(
      unzipSync(fillDocx(file, filled.values, filled.rows))["word/document.xml"]!,
    );
    expect(result).toContain(
      "Паспорт 4511 123456, выдан Отделом УФМС России по Московской области 15.05.2020, код 500-123; дата рождения 12.04.1990; адрес г. Москва, ул. Лесная, д. 10",
    );
  });
  it("не подставляет паспортные данные организации или ИП, даже если пришли старые значения", () => {
    const filled = contractValues({
      ...source,
      client: {
        ...source.client!,
        passport_series: "4511",
        passport_number: "123456",
        birth_date: "1990-04-12",
        actual_address: "Старый адрес",
      },
    }).values;
    expect(filled).toMatchObject({
      "customer.passport_series": "",
      "customer.passport_number": "",
      "customer.birth_date": "",
      "customer.registration_address": "",
    });
  });
  it("не оставляет в тексте переменные других документов", () => {
    expect(values["agreement.number"]).toBe("");
    expect(values["kp.srok"]).toBe("");
  });
  it("шаблон с переменными договора проходит проверку", () => {
    const xml =
      "<w:document><w:body><w:p><w:r><w:t>Договор {{contract.number}} от {{contract.date}}, {{customer.full_name}}, {{signer.position_genitive}}, {{agreement.changes}}</w:t></w:r></w:p></w:body></w:document>";
    expect(inspectTemplate(zipSync({ "word/document.xml": strToU8(xml) }))).toMatchObject({
      ok: true,
      unknown: [],
    });
  });
});

describe("дополнительное соглашение", () => {
  it("берёт данные договора и добавляет свои номер, дату и изменения", () => {
    const { values } = addendumValues(source, {
      number: 2,
      date: "2027-01-20",
      changes: "Срок оказания услуг продлён",
      total: 15000,
    });
    expect(values["agreement.number"]).toBe("2");
    expect(values["agreement.date"]).toBe("20.01.2027");
    expect(values["agreement.changes"]).toBe("Срок оказания услуг продлён");
    expect(values["agreement.total_words"]).toBe("Пятнадцать тысяч рублей 00 копеек");
    expect(values["contract.number"]).toBe("3-2026/УЦ");
    expect(values["signer.short_name"]).toBe("И. И. Иванов");
  });
  it("пустая стоимость в форме остаётся пустой, а не нулём", () => {
    const base = { document_id: "11111111-2222-4333-8444-555555555555", date: "2027-01-20" };
    expect(addendumSchema.parse({ ...base, total: null }).total).toBeNull();
    expect(addendumSchema.parse({ ...base, total: "1500.50" }).total).toBe(1500.5);
    expect(addendumSchema.safeParse({ ...base, total: "-1" }).success).toBe(false);
  });
  it("без новой стоимости оставляет её пустой", () => {
    expect(
      addendumValues(source, { number: 1, date: "2027-01-20", changes: "", total: null }).values[
        "agreement.total"
      ],
    ).toBe("");
  });
});

describe("выбор шаблона и проверка перед формированием", () => {
  const template = {
    status: "active",
    category: "Договор",
    domains: ["training"],
    client_types: ["Физическое лицо"],
  };
  it("шаблон для физлиц не предлагается организации", () => {
    expect(
      templateFits(template, {
        category: "Договор",
        domain: "training",
        clientType: "Организация",
      }),
    ).toBe(false);
    expect(
      templateFits(template, {
        category: "Договор",
        domain: "training",
        clientType: "Физическое лицо",
      }),
    ).toBe(true);
  });
  it("шаблон без отметок подходит любому заказчику, но только своей категории, разделу и в статусе «Активен»", () => {
    const any = { ...template, client_types: [] };
    expect(
      templateFits(any, { category: "Договор", domain: "training", clientType: "Организация" }),
    ).toBe(true);
    expect(
      templateFits(any, {
        category: "Допсоглашение",
        domain: "training",
        clientType: "Организация",
      }),
    ).toBe(false);
    expect(
      templateFits(any, { category: "Договор", domain: "safety", clientType: "Организация" }),
    ).toBe(false);
    expect(
      templateFits({ ...any, status: "draft" }, { category: "Договор", domain: "training" }),
    ).toBe(false);
  });
  it("называет недостающие обязательные данные", () => {
    const missing = missingContractData(
      { ...source, contact: null, client: { ...source.client!, account: "" } },
      ["contact.full_name", "customer.bank_account", "customer.inn"],
    );
    expect(missing).toEqual(["контактное лицо", "расчётный счёт заказчика"]);
    expect(missingMessage(missing, "договор")).toBe(
      "Невозможно сформировать договор: не указаны контактное лицо и расчётный счёт заказчика.",
    );
  });
  it("для соглашения требует описание изменений, если оно обязательно в шаблоне", () => {
    const filled = addendumValues(source, {
      number: 1,
      date: "2027-01-20",
      changes: "",
      total: null,
    });
    expect(missingContractData(source, ["agreement.changes"], filled)).toEqual([
      "описание изменений",
    ]);
    expect(missingContractData(source, ["contract.number", "poz.ed"])).toEqual([]);
  });
});

describe("вид договора", () => {
  it("рамочный доступен организации и ИП, физическому лицу — только с фиксированной стоимостью", () => {
    expect(contractTypesFor("Организация")).toEqual(["Рамочный", "С фиксированной стоимостью"]);
    expect(contractTypesFor("Индивидуальный предприниматель")).toEqual([
      "Рамочный",
      "С фиксированной стоимостью",
    ]);
    expect(contractTypesFor("Физическое лицо")).toEqual(["С фиксированной стоимостью"]);
  });
  it("в рамочный договор переносятся наименования и цена без количества и суммы", () => {
    const lines = frameworkLines(source.lines);
    expect(lines.map((line) => [line.name, line.price, line.quantity])).toEqual([
      ["Охрана труда", 2200, 0],
      ["Пожарная безопасность", 1500.5, 0],
    ]);
    const filled = contractValues({ ...source, contractType: "Рамочный", lines });
    expect(filled.values["contract.type"]).toBe("Рамочный");
    expect(filled.values["contract.total"]).toBe("");
    expect(filled.values["contract.total_words"]).toBe("");
    expect(filled.rows[1]).toMatchObject({
      "poz.name": "Охрана труда",
      "poz.cena": "2 200",
      "poz.kolichestvo": "",
      "poz.summa": "",
    });
  });
  it("рамочный договор формируется без услуг и без суммы, с фиксированной стоимостью — нет", () => {
    expect(
      missingContractData({ ...source, contractType: "Рамочный", lines: [] }, [
        "contract.total",
        "contract.total_words",
      ]),
    ).toEqual([]);
    expect(
      missingContractData({ ...source, contractType: "С фиксированной стоимостью", lines: [] }, []),
    ).toContain("хотя бы одна услуга");
  });
  it("количество обязательно везде, кроме рамочного договора", () => {
    expect(lineProblems(false, [{ quantity: 0 }])).toEqual([
      "Количество в позиции № 1 — не меньше 1",
    ]);
    expect(lineProblems(false, [])).toEqual(["Добавьте хотя бы одну услугу"]);
    expect(lineProblems(true, [])).toEqual([]);
    expect(lineProblems(true, [{ quantity: 0 }])).toEqual([]);
  });
  it("шаблон предлагается только для своего вида договора", () => {
    const template = {
      status: "active",
      category: "Договор",
      domains: ["training"],
      client_types: [],
      contract_types: ["Рамочный"],
    };
    expect(
      templateFits(template, { category: "Договор", domain: "training", contractType: "Рамочный" }),
    ).toBe(true);
    expect(
      templateFits(template, {
        category: "Договор",
        domain: "training",
        contractType: "С фиксированной стоимостью",
      }),
    ).toBe(false);
    expect(
      templateFits(
        { ...template, contract_types: [] },
        { category: "Договор", domain: "training", contractType: "С фиксированной стоимостью" },
      ),
    ).toBe(true);
  });
});

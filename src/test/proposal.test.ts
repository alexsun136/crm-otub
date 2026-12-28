import { describe, expect, it } from "vitest";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import {
  fillXml,
  findVariables,
  inspectTemplate,
  fillDocx,
  fillFileName,
} from "@/lib/docx-template";
import {
  documentAccount,
  documentLicense,
  organizationValues,
  accountSchema,
} from "@/lib/organization";
import {
  proposalValues,
  missingProposalData,
  missingMessage,
  validityText,
  type ProposalSource,
} from "@/lib/proposal";

const p = (...runs: string[]) =>
  `<w:p><w:pPr/>${runs.map((t) => `<w:r><w:t>${t}</w:t></w:r>`).join("")}</w:p>`;
const row = (...cells: string[]) =>
  `<w:tr>${cells.map((c) => `<w:tc><w:tcPr/>${c}</w:tc>`).join("")}</w:tr>`;
const body = (inner: string) => `<w:document><w:body>${inner}</w:body></w:document>`;
const source: ProposalSource = {
  number: "КП-2026/0001",
  date: "2026-12-08",
  validDays: 60,
  vat: "в том числе НДС 5%",
  extra: "",
  lines: [
    { name: "Охрана труда", doc: "Удостоверение", hours: 40, quantity: 3, price: 2200 },
    { name: "Пожарная безопасность", doc: "Удостоверение", hours: 16, quantity: 2, price: 1500.5 },
  ],
  client: {
    name: "Общество с ограниченной ответственностью «Ромашка»",
    short_name: "ООО «Ромашка»",
    inn: "5003136305",
  },
  contact: {
    name: "Иванов Иван Иванович",
    phone: "+7 (900) 000-00-00",
    email: "ivanov@example.ru",
    position: "Директор",
  },
  manager: {
    name: "Кулаков Павел Андреевич",
    job_title: "Ведущий менеджер",
    phone: "+7 (499) 500-38-60",
    email: "sale@example.ru",
  },
};

describe("единица измерения в КП", () => {
  it("подставляет единицу измерения позиции, а без неё оставляет пусто", () => {
    const rows = proposalValues({
      ...source,
      lines: [
        { name: "Охрана труда", hours: 40, quantity: 3, price: 2200, unit: "Человек" },
        { name: "Аудит", hours: 0, quantity: 1, price: 100 },
      ],
    }).rows;
    expect(rows.map((r) => r["poz.ed"])).toEqual(["Человек", ""]);
  });
});

describe("переменные шаблона Word", () => {
  it("находит переменную, разбитую Word на несколько фрагментов, и с пробелами внутри", () => {
    expect(
      findVariables(body(p("Получатель: {{", "org.", "name}}") + p("{{ manager. dolzhnost }}"))),
    ).toEqual(["org.name", "manager.dolzhnost"]);
  });
  it("подставляет значение и экранирует спецсимволы", () => {
    const out = fillXml(
      body(p("N {{kp.", "number}} от ", "{{kp.date}}")),
      { "kp.number": "КП-1 <&>", "kp.date": "08.12.2026" },
      [],
    );
    expect(out.replace(/<[^>]+>/g, "")).toBe("N КП-1 &lt;&amp;&gt; от 08.12.2026");
  });
  it("повторяет строку таблицы для каждой позиции", () => {
    const xml = body(
      `<w:tbl>${row(p("Программа"), p("Сумма"))}${row(p("{{poz.number}}. {{poz.name}}"), p("{{poz.summa}}"))}${row(p("Итого"), p("{{kp.itogo}}"))}</w:tbl>`,
    );
    const { values, rows } = proposalValues(source);
    const out = fillXml(xml, values, rows);
    expect(out.match(/<w:tr>/g)).toHaveLength(4);
    expect(out.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")).toBe(
      "|Программа|Сумма|1. Охрана труда|6 600|2. Пожарная безопасность|3 001|Итого|9 601|",
    );
  });
  it("скрывает абзац, в котором была только пустая необязательная переменная, но не единственный абзац ячейки", () => {
    const out = fillXml(
      body(p("Текст") + p("{{kp.dop}}") + `<w:tbl>${row(p("{{cont.tel}}"))}</w:tbl>`),
      { "kp.dop": "", "cont.tel": "" },
      [],
    );
    expect(out.match(/<w:p>/g)).toHaveLength(2);
  });
  it("сообщает о неизвестной переменной при загрузке", () => {
    const file = zipSync({ "word/document.xml": strToU8(body(p("{{cont.name}} {{org.name}}"))) });
    const check = inspectTemplate(file);
    expect(check.ok).toBe(false);
    expect(check.error).toBe("Переменная {{cont.name}} не найдена");
    expect(inspectTemplate(strToU8("не архив")).ok).toBe(false);
  });
  it("заполняет файл целиком и не трогает остальные части", () => {
    const file = zipSync({
      "word/document.xml": strToU8(body(p("{{org.name}}"))),
      "word/media/a.png": new Uint8Array([1, 2, 3]),
    });
    const parts = unzipSync(fillDocx(file, { "org.name": "ООО «Ромашка»" }, []));
    expect(strFromU8(parts["word/document.xml"]!)).toContain("ООО «Ромашка»");
    expect([...parts["word/media/a.png"]!]).toEqual([1, 2, 3]);
  });
  it("собирает имя файла без запрещённых символов", () => {
    expect(
      fillFileName(
        "{{kp.number}} {{org.name}}",
        { "kp.number": "КП-2026/0001", "org.name": 'ООО "Ромашка"' },
        "КП",
      ),
    ).toBe("КП-2026-0001 ООО -Ромашка-");
  });
});

describe("данные коммерческого предложения", () => {
  it("сумма позиции = цена × слушатели, итог = сумма позиций", () => {
    const { values, rows } = proposalValues(source);
    expect(rows[0]?.["poz.summa"]).toBe("6 600");
    expect(rows[1]?.["poz.summa"]).toBe("3 001");
    expect(values["kp.itogo"]).toBe("9 601");
  });
  it("подставляет сокращённое наименование, дату дд.мм.гггг и срок действия", () => {
    const { values } = proposalValues(source);
    expect(values["org.name"]).toBe("ООО «Ромашка»");
    expect(values["kp.date"]).toBe("08.12.2026");
    expect(values["kp.srok"]).toBe("60 календарных дней");
    expect(validityText(1)).toBe("1 календарный день");
    expect(validityText(32)).toBe("32 календарных дня");
  });
  it("подставляет паспортные данные физического лица и в шаблон КП", () => {
    const { values } = proposalValues({
      ...source,
      client: {
        name: "Сидоров Пётр Ильич",
        short_name: "Сидоров П.И.",
        inn: "",
        type: "Физическое лицо",
        passport_series: "4511",
        passport_number: "123456",
        passport_issued_by: "Отделом УФМС России",
        passport_issue_date: "2020-05-15",
        passport_department_code: "500-123",
        birth_date: "1990-04-12",
        actual_address: "г. Москва, ул. Лесная, д. 10",
      },
    });
    expect(values).toMatchObject({
      "customer.passport_series": "4511",
      "customer.passport_number": "123456",
      "customer.passport_issue_date": "15.05.2020",
      "customer.birth_date": "12.04.1990",
      "customer.registration_address": "г. Москва, ул. Лесная, д. 10",
    });
  });
  it("перечисляет недостающие данные понятным текстом", () => {
    const broken: ProposalSource = {
      ...source,
      contact: null,
      manager: { ...source.manager!, phone: "" },
      lines: [source.lines[0]!, { ...source.lines[1]!, quantity: 0 }],
    };
    const missing = missingProposalData(broken, ["cont.fio", "poz.kolichestvo", "manager.tel"]);
    expect(missingMessage(missing)).toBe(
      "Невозможно сформировать КП: не указаны количество слушателей в позиции № 2, получатель (контактное лицо) и телефон менеджера.",
    );
  });
  it("требует хотя бы одну программу и пропускает полные данные", () => {
    expect(missingProposalData({ ...source, lines: [] }, [])).toEqual(["хотя бы одна программа"]);
    expect(missingProposalData(source, ["cont.fio", "manager.tel", "poz.chas", "poz.doc"])).toEqual(
      [],
    );
  });
});

describe("карточка организации в документах", () => {
  const account = (bank: string, is_primary: boolean, status: string) => ({
    bank,
    bik: "044525225",
    account: "40702810000000000001",
    correspondent_account: "",
    is_primary,
    status,
  });
  const license = (number: string, is_default: boolean, status: string) => ({
    number,
    issued_on: "2021-03-05",
    authority: "Министерство образования",
    status,
    is_default,
  });
  it("в документы идёт основной действующий счёт, архивный не подставляется", () => {
    expect(
      documentAccount([account("А", false, "active"), account("Б", true, "active")])?.bank,
    ).toBe("Б");
    expect(
      documentAccount([account("А", true, "archived"), account("Б", false, "active")])?.bank,
    ).toBe("Б");
    expect(documentAccount([account("А", true, "archived")])).toBeUndefined();
  });
  it("в документы идёт лицензия по умолчанию, только пока она действует", () => {
    expect(
      documentLicense([license("1", false, "Действует"), license("2", true, "Действует")])?.number,
    ).toBe("2");
    expect(
      documentLicense([license("1", true, "Прекращена"), license("2", false, "Действует")])?.number,
    ).toBe("2");
  });
  it("подставляет данные организации в переменные uc.*", () => {
    const organization = {
      full_name: "Общество с ограниченной ответственностью «Управление Безопасности»",
      short_name: "ООО «Управление Безопасности»",
      inn: "5003136305",
      kpp: "500301001",
      ogrn: "1195027022717",
      legal_address: "г. Видное",
      actual_address: "",
      postal_address: "",
      phone: "",
      email: "",
      website: "",
      director_position: "Генеральный директор",
      director_name: "Иванов Иван Иванович",
      director_position_genitive: "Генерального директора",
      director_genitive: "Иванова Ивана Ивановича",
      acts_on_basis: "Устава",
    };
    const values = proposalValues({
      ...source,
      organization: {
        organization,
        accounts: [account("ПАО Сбербанк", true, "active")],
        licenses: [license("Л035-01255", true, "Действует")],
      },
    }).values;
    expect(values["uc.name"]).toBe("ООО «Управление Безопасности»");
    expect(values["uc.fact_address"]).toBe("г. Видное");
    expect(values["uc.director_rod"]).toBe("Иванова Ивана Ивановича");
    expect(values["uc.bank"]).toBe("ПАО Сбербанк");
    expect(values["uc.license"]).toBe("Л035-01255");
    expect(values["uc.license_date"]).toBe("05.03.2021");
    expect(organizationValues(null)["uc.name"]).toBe("");
  });
  it("счёт принимает только 20 цифр и БИК из 9 цифр", () => {
    expect(
      accountSchema.safeParse({ bank: "Банк", bik: "044525225", account: "40702810000000000001" })
        .success,
    ).toBe(true);
    expect(
      accountSchema.safeParse({ bank: "Банк", bik: "0445", account: "40702810000000000001" })
        .success,
    ).toBe(false);
    expect(accountSchema.safeParse({ bank: "Банк", bik: "044525225", account: "" }).success).toBe(
      false,
    );
  });
});

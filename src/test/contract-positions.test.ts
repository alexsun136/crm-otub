import { describe, expect, it } from "vitest";
import {
  addendumRows,
  addendumSchema,
  addendumValues,
  missingContractData,
  paymentModeLabel,
  paymentModes,
  type ContractSource,
} from "@/lib/contract";
import { lineSchema } from "@/lib/crm-rules";
import { fillDocx, inspectTemplate, isRowVariable, rowNamespace } from "@/lib/docx-template";
import { copyProposalLines } from "@/components/crm/forms";
import { saveSchema } from "@/lib/crm.functions";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const UID = "11111111-1111-4111-8111-111111111111";
const base: ContractSource = {
  number: "5-2026/УЦ",
  date: "2026-12-20",
  vat: "НДС не облагается",
  paymentTerms: "100% предоплата",
  comment: "",
  contractType: "С фиксированной стоимостью",
  lines: [
    {
      item_id: "aaaaaaaa-0000-0000-0000-000000000001",
      name: "Охрана труда",
      doc: "Удостоверение",
      hours: 40,
      quantity: 3,
      price: 2200,
      unit: "Человек",
    },
    {
      item_id: "aaaaaaaa-0000-0000-0000-000000000002",
      name: "Пожарная безопасность",
      hours: 16,
      quantity: 2,
      price: 1500,
      unit: "Человек",
    },
  ],
  client: null,
  contact: null,
  manager: null,
};

describe("режим оплаты", () => {
  it("перечисляет четыре режима и даёт русские названия", () => {
    expect(paymentModes).toEqual(["prepay", "postpay_request", "postpay_month", "postpay_quarter"]);
    expect(paymentModeLabel("prepay")).toBe("Предоплата");
    expect(paymentModeLabel("postpay_request")).toBe("Постоплата по заявке");
    expect(paymentModeLabel("postpay_month")).toBe("Постоплата за месяц");
    expect(paymentModeLabel("postpay_quarter")).toBe("Постоплата за квартал");
  });
  it("пустой или неизвестный режим — «Не указан»", () => {
    expect(paymentModeLabel(null)).toBe("Не указан");
    expect(paymentModeLabel(undefined)).toBe("Не указан");
    expect(paymentModeLabel("")).toBe("Не указан");
    expect(paymentModeLabel("whatever")).toBe("Не указан");
  });
});

describe("item_id позиций", () => {
  it("сохраняется при разборе позиций", () => {
    const parsed = lineSchema
      .array()
      .parse([{ item_id: UID, name: "Услуга", quantity: 1, price: 100 }]);
    expect(parsed[0]?.item_id).toBe(UID);
  });
  it("сбрасывается при копировании КП в новый договор", () => {
    const copied = copyProposalLines([
      {
        item_id: UID,
        name: "Услуга",
        doc: "",
        hours: 0,
        quantity: 2,
        price: 100,
        unit: "Человек",
        currency: "Рубль",
      },
    ]);
    expect(copied[0]?.item_id).toBeUndefined();
    expect(copied[0]?.name).toBe("Услуга");
  });
});

describe("позиции соглашения", () => {
  it("новая позиция получает вид «Новая позиция» и свою сумму", () => {
    const rows = addendumRows(base, [
      {
        name: "Первая помощь",
        doc: "Сертификат",
        hours: 8,
        quantity: 5,
        price: 1000,
        unit: "Человек",
        currency: "Рубль",
      },
    ]);
    expect(rows[0]).toMatchObject({
      "dpz.number": "1",
      "dpz.vid": "Новая позиция",
      "dpz.name": "Первая помощь",
      "dpz.cena": "1 000",
      "dpz.kolichestvo": "5",
      "dpz.summa": "5 000",
      "dpz.ed": "Человек",
    });
  });
  it("изменение цены ссылается на позицию договора и берёт её наименование", () => {
    const rows = addendumRows(base, [
      { item_id: "aaaaaaaa-0000-0000-0000-000000000001", price: 3000, quantity: 0 },
    ]);
    expect(rows[0]).toMatchObject({
      "dpz.vid": "Изменение",
      "dpz.name": "Охрана труда",
      "dpz.cena": "3 000",
      "dpz.kolichestvo": "0",
      "dpz.doc": "Удостоверение",
    });
  });
  it("добавление количества без цены сохраняет текущую цену и считает сумму добавленного", () => {
    const rows = addendumRows(base, [
      { item_id: "aaaaaaaa-0000-0000-0000-000000000002", price: null, quantity: 4 },
    ]);
    expect(rows[0]).toMatchObject({
      "dpz.vid": "Изменение",
      "dpz.name": "Пожарная безопасность",
      "dpz.cena": "1 500",
      "dpz.kolichestvo": "4",
      "dpz.summa": "6 000",
    });
  });
  it("соглашение сохраняет таблицу договора и добавляет свою", () => {
    const filled = addendumValues(base, {
      number: 1,
      date: "2026-12-25",
      changes: "Добавить программу",
      total: 5000,
      items: [
        {
          name: "Первая помощь",
          hours: 8,
          quantity: 5,
          price: 1000,
          unit: "Человек",
          currency: "Рубль",
        },
      ],
    });
    expect(filled.values["agreement.number"]).toBe("1");
    expect(filled.values["agreement.changes"]).toBe("Добавить программу");
    expect(filled.rows).toHaveLength(2);
    expect(filled.rows[0]).toMatchObject({ "poz.name": "Охрана труда" });
    expect(filled.dpzRows).toHaveLength(1);
    expect(filled.dpzRows[0]).toMatchObject({ "dpz.name": "Первая помощь" });
  });
  it("схема соглашения принимает позиции и по умолчанию пуста", () => {
    expect(addendumSchema.parse({ document_id: UID, date: "2026-12-25" }).items).toEqual([]);
    const parsed = addendumSchema.parse({
      document_id: UID,
      date: "2026-12-25",
      items: [
        { item_id: UID, price: 3000 },
        { name: "Новая", quantity: 2, price: 100 },
      ],
    });
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]?.price).toBe(3000);
  });
});

describe("недостающие данные соглашения", () => {
  it("требует заполненный выдаваемый документ в позициях соглашения", () => {
    const filled = addendumValues(base, {
      number: 1,
      date: "2026-12-25",
      changes: "x",
      total: null,
      items: [
        {
          name: "Первая помощь",
          hours: 8,
          quantity: 5,
          price: 1000,
          unit: "Человек",
          currency: "Рубль",
          doc: "",
        },
      ],
    });
    expect(missingContractData(base, ["dpz.doc"], filled)).toContain(
      "выдаваемый документ в позиции соглашения № 1",
    );
    const ok = addendumValues(base, {
      number: 1,
      date: "2026-12-25",
      changes: "x",
      total: null,
      items: [
        {
          name: "Первая помощь",
          hours: 8,
          quantity: 5,
          price: 1000,
          unit: "Человек",
          currency: "Рубль",
          doc: "Сертификат",
        },
      ],
    });
    expect(missingContractData(base, ["dpz.doc"], ok)).not.toContain(
      "выдаваемый документ в позиции соглашения № 1",
    );
  });
});

describe("таблица dpz в Word", () => {
  const twoTables = zipSync({
    "word/document.xml": strToU8(
      "<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{poz.name}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{dpz.vid}}: {{dpz.name}} {{dpz.cena}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
    ),
  });
  it("распознаёт обе строковые таблицы", () => {
    expect(isRowVariable("poz.name")).toBe(true);
    expect(isRowVariable("dpz.name")).toBe(true);
    expect(rowNamespace("dpz.cena")).toBe("dpz");
    expect(inspectTemplate(twoTables)).toMatchObject({ ok: true, unknown: [] });
  });
  it("заполняет каждую таблицу своим набором строк", () => {
    const contract = {
      values: { "contract.number": "5-2026/УЦ" },
      rows: [{ "poz.name": "Охрана труда" }, { "poz.name": "Пожарная безопасность" }],
    };
    const dpzRows = [
      { "dpz.vid": "Новая позиция", "dpz.name": "Первая помощь", "dpz.cena": "1 000" },
    ];
    const xml = strFromU8(
      unzipSync(fillDocx(twoTables, contract.values, contract.rows, [], { dpz: dpzRows }))[
        "word/document.xml"
      ]!,
    );
    expect(xml).toContain("Охрана труда");
    expect(xml).toContain("Пожарная безопасность");
    expect(xml).toContain("Новая позиция: Первая помощь 1 000");
    expect(xml).not.toContain("{{poz.");
    expect(xml).not.toContain("{{dpz.");
  });
  it("старый шаблон только с poz не меняется без dpz-строк", () => {
    const old = zipSync({
      "word/document.xml": strToU8(
        "<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{poz.name}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
      ),
    });
    const xml = strFromU8(
      unzipSync(fillDocx(old, {}, [{ "poz.name": "Охрана труда" }]))["word/document.xml"]!,
    );
    expect(xml).toContain("Охрана труда");
    expect(xml).not.toContain("{{poz.");
  });
  it("пустая таблица dpz убирает строку шаблона", () => {
    const dpzOnly = zipSync({
      "word/document.xml": strToU8(
        "<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{dpz.name}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
      ),
    });
    const xml = strFromU8(
      unzipSync(fillDocx(dpzOnly, {}, [], [], { dpz: [] }))["word/document.xml"]!,
    );
    expect(xml).not.toContain("{{dpz.");
  });
});

describe("режим оплаты обязателен перед подписанием", () => {
  const doc = {
    entity: "document" as const,
    employee_id: UID,
    client_id: UID,
    deal_id: null,
    kind: "Договор" as const,
    domain: "training" as const,
    date: "2026-12-26",
    status: "Подписан",
    contract_type: "С фиксированной стоимостью" as const,
    payment_terms: "100% предоплата",
    items: [
      { name: "Услуга", hours: 0, quantity: 1, price: 100, unit: "Человек", currency: "Рубль" },
    ],
  };
  it("без режима перевод в «Подписан» отклоняется", () => {
    expect(() => saveSchema.parse({ ...doc, payment_mode: "" })).toThrow(/режим оплаты/);
  });
  it("с режимом договор подписывается", () => {
    const parsed = saveSchema.parse({ ...doc, payment_mode: "prepay" });
    expect(parsed.entity).toBe("document");
  });
  it("черновик без режима допустим", () => {
    expect(() => saveSchema.parse({ ...doc, status: "Черновик", payment_mode: "" })).not.toThrow();
  });
});

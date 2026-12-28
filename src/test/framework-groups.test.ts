import { describe, expect, it } from "vitest";
import { frameworkGroups } from "@/lib/framework-groups";
import { contractValues, missingContractData, type ContractSource } from "@/lib/contract";
import { fillXml } from "@/lib/docx-template";
import { saveSchema } from "@/lib/crm.functions";
const line = (name: string, direction: string, order: number, serviceOrder: number) => ({
  name,
  direction_id: direction,
  direction_name: direction,
  direction_order: order,
  service_order: serviceOrder,
  hours: 16,
  quantity: 0,
  price: 1600,
});
const source: ContractSource = {
  number: "1-2026/УЦ",
  date: "2026-12-16",
  vat: "",
  paymentTerms: "",
  comment: "",
  client: null,
  contact: null,
  manager: null,
  contractType: "Рамочный",
  lines: [
    line("Высота 2", "Высота", 2, 2),
    line("ОТ 2", "Охрана труда", 1, 2),
    line("Высота 1", "Высота", 2, 1),
    line("ОТ 1", "Охрана труда", 1, 1),
  ],
};
describe("framework service groups", () => {
  it("groups interleaved services once and sorts by catalog direction and service order", () => {
    expect(
      frameworkGroups(source.lines).map((group) => [
        group.name,
        group.lines.map((item) => item.name),
      ]),
    ).toEqual([
      ["Охрана труда", ["ОТ 1", "ОТ 2"]],
      ["Высота", ["Высота 1", "Высота 2"]],
    ]);
  });
  it("numbers headings and services as in the supplied sample, without prices on headings", () => {
    const rows = contractValues(source).rows;
    expect(rows.map((row) => row["poz.number"])).toEqual(["1", "1.1", "1.2", "2", "2.1", "2.2"]);
    expect(
      rows.filter((row) => row["__direction"] === "true").map((row) => row["poz.name"]),
    ).toEqual(["Охрана труда:", "Высота:"]);
    expect(rows[0]?.["poz.cena"]).toBe("");
    expect(rows[1]?.["poz.cena"]).toBe("1 600");
  });
  it("does not group fixed-price contracts", () => {
    expect(
      contractValues({ ...source, contractType: "С фиксированной стоимостью" }).rows.map(
        (row) => row["poz.number"],
      ),
    ).toEqual(["1", "2", "3", "4"]);
  });
  it("requires a direction for manually entered framework services", () => {
    expect(
      missingContractData(
        { ...source, lines: [{ name: "Ручная", hours: 16, quantity: 0, price: 1600 }] },
        [],
      ),
    ).toContain("направление в позиции № 1 (кнопка «Изменить»)");
  });
  it("refuses saving a framework service without a direction, while other document kinds need none", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const draft = {
      entity: "document",
      employee_id: id,
      client_id: id,
      deal_id: null,
      kind: "Договор",
      domain: "training",
      date: "2026-12-16",
      status: "Черновик",
      contract_type: "Рамочный",
      items: [{ name: "Ручная", hours: 16, quantity: 0, price: 1600 }],
    };
    expect(saveSchema.safeParse(draft).success).toBe(false);
    expect(
      saveSchema.safeParse({ ...draft, items: [{ ...draft.items[0], direction_id: id }] }).success,
    ).toBe(true);
    expect(
      saveSchema.safeParse({
        ...draft,
        kind: "Предложение",
        contract_type: "",
        items: [{ ...draft.items[0], quantity: 1 }],
      }).success,
    ).toBe(true);
  });
  it("fills Word with one highlighted heading per direction and separate service rows", () => {
    const xml =
      "<w:tbl><w:tr><w:tc><w:tcPr></w:tcPr><w:p><w:r><w:t>{{poz.number}}</w:t></w:r></w:p></w:tc><w:tc><w:tcPr></w:tcPr><w:p><w:r><w:t>{{poz.name}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>";
    const result = fillXml(xml, {}, contractValues(source).rows);
    expect(result.match(/Охрана труда:/g)).toHaveLength(1);
    expect(result.match(/Высота:/g)).toHaveLength(1);
    expect(result).toContain("1.1");
    expect(result).toContain("FFF2CC");
    expect(result.match(/<w:tr>/g)).toHaveLength(6);
  });
});

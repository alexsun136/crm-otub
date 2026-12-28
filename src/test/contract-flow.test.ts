import { describe, expect, it } from "vitest";
import { contractFlowSchema, documentFlows, edoOperators } from "@/lib/contract";

const contract = { document_id: "2f5a2b8e-9c4f-4a3e-8f5b-1c2d3e4f5a6b" };
const problem = (input: Record<string, unknown>) => {
  const parsed = contractFlowSchema.safeParse({ ...contract, ...input });
  return parsed.success ? "" : parsed.error.issues.map((issue) => issue.message).join("; ");
};

describe("вид документооборота по договору", () => {
  it("оставляет договор без значения, пока его не выбрали", () => {
    expect(problem({ document_flow: "" })).toBe("");
  });

  it("принимает бумажный обмен без реквизитов ЭДО", () => {
    expect(problem({ document_flow: "Бумажный" })).toBe("");
  });

  it("требует оператора, если выбран ЭДО", () => {
    expect(problem({ document_flow: "ЭДО" })).toBe("Выберите оператора ЭДО");
  });

  it("принимает ЭДО с оператором и идентификатором", () => {
    expect(
      problem({
        document_flow: "ЭДО",
        edo_operator: "КОНТУР ДИАЛОГ",
        edo_identifier: "2BM-7701234567-2024010100000000001",
      }),
    ).toBe("");
  });

  it("не принимает оператора вне списка", () => {
    expect(problem({ document_flow: "ЭДО", edo_operator: "СБИС" })).not.toBe("");
  });

  it("ограничивает идентификатор двумястами символами", () => {
    expect(
      problem({ document_flow: "ЭДО", edo_operator: "ТЕНЗОР", edo_identifier: "x".repeat(201) }),
    ).toBe("Идентификатор ЭДО — не длиннее 200 символов");
    expect(
      problem({ document_flow: "ЭДО", edo_operator: "ТЕНЗОР", edo_identifier: "x".repeat(200) }),
    ).toBe("");
  });

  it("хранит ровно те операторы, которые согласованы с владельцем", () => {
    expect([...documentFlows]).toEqual(["Бумажный", "ЭДО"]);
    expect([...edoOperators]).toEqual([
      "КОНТУР ДИАЛОГ",
      "ТЕНЗОР",
      "КАЛУГА АСТРАЛ",
      "ТАКСКОМ",
      "ДРУГОЕ",
    ]);
  });
});

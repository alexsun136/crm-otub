import { describe, expect, it } from "vitest";
import { saveSchema } from "@/lib/crm.functions";
import { documentStatusKind, tenderStatuses } from "@/lib/tender";
import { proposalTotal } from "@/lib/crm-rules";

const id = "11111111-1111-4111-8111-111111111111";
const draft = {
  entity: "document",
  employee_id: id,
  client_id: id,
  deal_id: null,
  kind: "Контракт",
  domain: "training",
  number: "Зак-123/26",
  date: "2026-12-21",
  status: "Действует",
  service_start: "2026-12-21",
  service_end: "2027-03-31",
  items: [{ name: "Обучение", hours: 16, quantity: 3, price: 1600 }],
};

describe("Procurement contracts", () => {
  it("saves the customer number and procurement details without a generated agreement type", () => {
    const parsed = saveSchema.parse({
      ...draft,
      purchase_number: "  123456  ",
      purchase_url: "https://example.org/purchase/1",
      purchase_subject: " Обучение ",
    });
    expect(parsed).toMatchObject({
      kind: "Контракт",
      number: "Зак-123/26",
      contract_type: "",
      purchase_number: "123456",
      purchase_subject: "Обучение",
    });
  });
  it("requires a manually entered customer number", () => {
    expect(saveSchema.safeParse({ ...draft, number: "" }).success).toBe(false);
  });
  it("allows only training contracts", () => {
    expect(saveSchema.safeParse({ ...draft, domain: "safety" }).success).toBe(false);
  });
  it("uses two statuses, separately from proposals and agreements", () => {
    expect(tenderStatuses).toEqual(["Действует", "Исполнен"]);
    expect(documentStatusKind("Контракт")).toBe("tender_status");
    expect(documentStatusKind("Договор")).toBe("contract_status");
    expect(documentStatusKind("Предложение")).toBe("document_status");
    expect(saveSchema.safeParse({ ...draft, status: "Исполнен" }).success).toBe(true);
    expect(saveSchema.safeParse({ ...draft, status: "Черновик" }).success).toBe(false);
  });
  it("requires both service dates and refuses an end before the start", () => {
    expect(saveSchema.safeParse({ ...draft, service_start: null }).success).toBe(false);
    expect(saveSchema.safeParse({ ...draft, service_end: null }).success).toBe(false);
    expect(saveSchema.safeParse({ ...draft, service_end: "2026-12-20" }).success).toBe(false);
    expect(saveSchema.safeParse({ ...draft, service_end: draft.service_start }).success).toBe(true);
    expect(saveSchema.safeParse({ ...draft, service_end: "2027-02-31" }).success).toBe(false);
  });
  it("calculates total from quantity and price, requiring at least one service", () => {
    expect(
      proposalTotal([...draft.items, { name: "Высота", hours: 16, quantity: 2, price: 2500 }]),
    ).toBe(9800);
    expect(saveSchema.safeParse({ ...draft, items: [] }).success).toBe(false);
    expect(
      saveSchema.safeParse({ ...draft, items: [{ ...draft.items[0], quantity: 0 }] }).success,
    ).toBe(false);
  });
  it("requires http or https procurement links", () => {
    expect(saveSchema.safeParse({ ...draft, purchase_url: "javascript:alert(1)" }).success).toBe(
      false,
    );
  });
  it("refuses templates and a source proposal for the customer contract", () => {
    expect(saveSchema.safeParse({ ...draft, template_id: id }).success).toBe(false);
    expect(saveSchema.safeParse({ ...draft, proposal_id: id }).success).toBe(false);
  });
});

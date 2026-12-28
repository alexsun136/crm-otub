import { describe, expect, it } from "vitest";
import {
  addedServiceIds,
  appendServices,
  branchIds,
  type SelectionService,
} from "@/lib/service-selection";
import { selectableServices, serviceLine } from "@/lib/crm-rules";

const service = (id: string, direction = "child"): SelectionService => ({
  id,
  direction_id: direction,
  name: `Услуга ${id}`,
  price: 2500,
  hours: 16,
  issued_documents: ["Удостоверение"],
  unit: "Человек",
  currency: "Рубль",
});
describe("bulk document service selection", () => {
  it("includes all descendants but not another branch", () => {
    expect([
      ...branchIds(
        [
          { id: "root", parent_id: null },
          { id: "child", parent_id: "root" },
          { id: "leaf", parent_id: "child" },
          { id: "other", parent_id: null },
        ],
        "root",
      ),
    ]).toEqual(["root", "child", "leaf"]);
  });
  it("adds more than 50 services with names and catalog prices to a framework contract, without quantities or totals", () => {
    const services = Array.from({ length: 60 }, (_, i) => service(String(i)));
    const lines = appendServices([], services, true);
    expect(lines).toHaveLength(60);
    expect(
      lines.every(
        (line) => line.quantity === 0 && line.price === 2500 && line.quantity * line.price === 0,
      ),
    ).toBe(true);
    expect(lines[59]?.name).toBe("Услуга 59");
  });
  it("uses quantity one in proposals and fixed-price contracts", () => {
    expect(appendServices([], [service("1")], false)[0]).toEqual({
      ...serviceLine(service("1")),
      service_id: "1",
      service_order: 2147483647,
    });
  });
  it("does not repeat existing services or overwrite locally edited price and quantity", () => {
    const original = { ...serviceLine(service("1")), price: 3100, quantity: 12 };
    expect([...addedServiceIds([service("1"), service("2")], [original])]).toEqual(["1"]);
    expect(appendServices([original], [service("1"), service("2"), service("2")], false)).toEqual([
      original,
      { ...serviceLine(service("2")), service_id: "2", service_order: 2147483647 },
    ]);
  });
  it("replaces the empty initial position and retains manually entered services", () => {
    const blank = { ...serviceLine(service("0")), name: "" };
    const manual = { ...serviceLine(service("9")), name: "Разовая услуга" };
    expect(appendServices([blank, manual], [service("1")], true)).toEqual([
      manual,
      { ...serviceLine(service("1")), quantity: 0, service_id: "1", service_order: 2147483647 },
    ]);
  });
  it("excludes archived services and services in archived subdirections from a selected branch", () => {
    const directions = [
      { id: "root", parent_id: null, status: "active" },
      { id: "child", parent_id: "root", status: "active" },
      { id: "closed", parent_id: "root", status: "archived" },
    ];
    const all = [
      { ...service("1"), status: "active" },
      { ...service("2"), status: "archived" },
      { ...service("3", "closed"), status: "active" },
    ];
    const branch = branchIds(directions, "root");
    expect(
      selectableServices(directions, all)
        .filter((s) => branch.has(s.direction_id))
        .map((s) => s.id),
    ).toEqual(["1"]);
  });
});

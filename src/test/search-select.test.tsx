import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SearchSelect } from "@/components/crm/search-select";
import { filterOptions } from "@/lib/search-select";

afterEach(() => cleanup());

const clients = [
  { value: "1", label: "ООО «Ромашка»", hint: "ИНН 7701234567" },
  { value: "2", label: "ИП Иванов Иван Иванович", hint: "ИНН 500100200300" },
  { value: "3", label: "АО «Вектор»" },
];

describe("filterOptions", () => {
  it("returns every option until the user types", () => {
    expect(filterOptions(clients, "")).toHaveLength(3);
    expect(filterOptions(clients, "   ")).toHaveLength(3);
  });

  it("finds a client by a part of the name regardless of case", () => {
    expect(filterOptions(clients, "ромаш").map((o) => o.value)).toEqual(["1"]);
    expect(filterOptions(clients, "ВЕКТОР").map((o) => o.value)).toEqual(["3"]);
  });

  it("finds a client by ИНН, not only by name", () => {
    expect(filterOptions(clients, "500100200300").map((o) => o.value)).toEqual(["2"]);
  });

  it("matches every word across the name and the hint", () => {
    expect(filterOptions(clients, "иванов 500100").map((o) => o.value)).toEqual(["2"]);
    expect(filterOptions(clients, "иванов ромашка")).toEqual([]);
  });

  it("reports no options instead of a partial match", () => {
    expect(filterOptions(clients, "нет такого")).toEqual([]);
  });
});

describe("SearchSelect", () => {
  it("shows the chosen client and the required mark", () => {
    render(
      <SearchSelect label="Контрагент" value="2" onChange={vi.fn()} options={clients} required />,
    );
    expect(screen.getByText("Контрагент *")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Контрагент/ })).toHaveTextContent(
      "ИП Иванов Иван Иванович",
    );
  });

  it("narrows the list while typing and reports the picked client", () => {
    const onChange = vi.fn();
    render(
      <SearchSelect label="Контрагент" value="" onChange={onChange} options={clients} required />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Контрагент/ }));
    expect(screen.getByRole("option", { name: /Ромашка/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Поиск: Контрагент" }), {
      target: { value: "ромаш" },
    });
    expect(screen.queryByRole("option", { name: /Вектор/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Ромашка/ }));
    expect(onChange).toHaveBeenCalledWith("1");
  });

  it("puts the cursor into the search as soon as the list opens", () => {
    render(
      <SearchSelect label="Контрагент" value="" onChange={vi.fn()} options={clients} required />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Контрагент/ }));
    expect(screen.getByRole("textbox", { name: "Поиск: Контрагент" })).toHaveFocus();
  });

  it("hides the empty row while the user is searching", () => {
    const onChange = vi.fn();
    render(<SearchSelect label="Контрагент" value="1" onChange={onChange} options={clients} />);
    fireEvent.click(screen.getByRole("button", { name: /Контрагент/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Поиск: Контрагент" }), {
      target: { value: "вектор" },
    });
    expect(screen.queryByRole("option", { name: "Не выбрано" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Вектор/ })).toBeInTheDocument();
  });

  it("never lets Enter in the search save the form", () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <SearchSelect label="Контрагент" value="" onChange={onChange} options={clients} required />
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Контрагент/ }));
    const search = screen.getByRole("textbox", { name: "Поиск: Контрагент" });
    fireEvent.change(search, { target: { value: "вектор" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("3");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

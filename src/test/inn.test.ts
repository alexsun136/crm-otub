import { describe, expect, it } from "vitest";
import { applyClientPatch } from "@/lib/declension";
import { emptyOnly, innValid, normalizeParty, partyFields } from "@/lib/inn";

const legalPayload = {
  suggestions: [
    {
      value: "ПАО СБЕРБАНК",
      data: {
        inn: "7707083893",
        kpp: "773601001",
        ogrn: "1027700132195",
        type: "LEGAL",
        name: {
          full_with_opf: 'ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО "СБЕРБАНК РОССИИ"',
          short_with_opf: "ПАО СБЕРБАНК",
        },
        address: { value: "г Москва, ул Вавилова, д 19" },
        management: { name: "Греф Герман Оскарович", post: "президент, председатель правления" },
        state: { status: "ACTIVE", actuality_date: Date.UTC(2026, 11, 17) },
      },
    },
  ],
};

const individualPayload = {
  suggestions: [
    {
      data: {
        inn: "500100732259",
        ogrn: "304500116000157",
        type: "INDIVIDUAL",
        name: {
          full_with_opf: "Индивидуальный предприниматель Иванов Иван Иванович",
          short_with_opf: "ИП Иванов Иван Иванович",
        },
        address: { value: "Московская обл, г Подольск" },
        state: { status: "ACTIVE", actuality_date: Date.UTC(2026, 11, 17) },
      },
    },
  ],
};

describe("проверка ИНН", () => {
  it("принимает 10-значный ИНН с верной контрольной суммой", () => {
    expect(innValid("7707083893")).toBe(true);
    expect(innValid("7736050003")).toBe(true);
  });

  it("отбрасывает неверную контрольную сумму", () => {
    expect(innValid("7707083894")).toBe(false);
    expect(innValid("7813599819")).toBe(false);
  });

  it("проверяет 12-значный ИНН по двум разрядам", () => {
    expect(innValid("500100732259")).toBe(true);
    expect(innValid("500100732258")).toBe(false);
  });

  it("не пропускает мусор и обрезает пробелы", () => {
    expect(innValid("")).toBe(false);
    expect(innValid("12345")).toBe(false);
    expect(innValid("77O7083893")).toBe(false);
    expect(innValid(" 7707083893 ")).toBe(true);
  });
});

describe("разбор ответа ЕГРЮЛ", () => {
  it("собирает юридическое лицо", () => {
    const party = normalizeParty(legalPayload);
    expect(party).toMatchObject({
      kind: "LEGAL",
      name: 'Публичное акционерное общество "Сбербанк России"',
      shortName: "ПАО Сбербанк",
      kpp: "773601001",
      ogrn: "1027700132195",
      address: "г Москва, ул Вавилова, д 19",
      director: "Греф Герман Оскарович",
      position: "Президент, председатель правления",
      statusLabel: "Действует",
      actualAt: "2026-12-17",
    });
  });

  it("у ИП отделяет ФИО от наименования", () => {
    const party = normalizeParty(individualPayload);
    expect(party).toMatchObject({
      kind: "INDIVIDUAL",
      personName: "Иванов Иван Иванович",
      ogrn: "304500116000157",
      address: "Московская обл, г Подольск",
    });
  });

  it("переводит капс из ЕГРЮЛ в обычный регистр", () => {
    const party = normalizeParty({
      suggestions: [
        {
          data: {
            inn: "5047199849",
            type: "LEGAL",
            name: {
              full_with_opf: 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "ГК "СЕВЕРТРАНС""',
              short_with_opf: 'ООО "ГК "СЕВЕРТРАНС""',
            },
            management: { name: "ГУЕВИЧ ИГОРЬ ЕВГЕНЬЕВИЧ", post: "ГЕНЕРАЛЬНЫЙ ДИРЕКТОР" },
          },
        },
      ],
    });
    expect(party?.name).toBe('Общество с ограниченной ответственностью "ГК "Севертранс""');
    expect(party?.shortName).toBe('ООО "ГК "Севертранс""');
    expect(party?.director).toBe("Гуевич Игорь Евгеньевич");
    expect(party?.position).toBe("Генеральный директор");
  });

  it("возвращает null, когда в ЕГРЮЛ ничего нет", () => {
    expect(normalizeParty({ suggestions: [] })).toBeNull();
    expect(normalizeParty({})).toBeNull();
    expect(normalizeParty(null)).toBeNull();
  });

  it("переводит статусы, которые важны менеджеру", () => {
    const liquidated = normalizeParty({
      suggestions: [
        { data: { inn: "7707083893", type: "LEGAL", state: { status: "LIQUIDATED" } } },
      ],
    });
    expect(liquidated?.statusLabel).toBe("Ликвидирована");
  });
});

describe("подстановка в карточку контрагента", () => {
  it("юрлицу заполняет название, реквизиты, адрес и руководителя", () => {
    const party = normalizeParty(legalPayload)!;
    expect(partyFields(party)).toMatchObject({
      name: 'Публичное акционерное общество "Сбербанк России"',
      short_name: "ПАО Сбербанк",
      kpp: "773601001",
      ogrn: "1027700132195",
      address: "г Москва, ул Вавилова, д 19",
      general_director: "Греф Герман Оскарович",
    });
  });

  it("ИП получает ФИО, ОГРНИП и адрес, а наименование форма выводит сама", () => {
    const party = normalizeParty(individualPayload)!;
    const fields = applyClientPatch("Индивидуальный предприниматель", {}, partyFields(party));
    expect(fields["person_name"]).toBe("Иванов Иван Иванович");
    expect(fields["name"]).toBe("Индивидуальный предприниматель Иванов Иван Иванович");
    expect(fields["short_name"]).toBe("ИП Иванов И.И.");
    expect(fields["name_genitive"]).toBe("Индивидуального предпринимателя Иванова Ивана Ивановича");
    expect(fields["ogrn"]).toBe("304500116000157");
  });

  it("не перетирает то, что уже введено вручную", () => {
    const party = normalizeParty(legalPayload)!;
    const values = { name: "Наше название из договора", address: "" };
    const filled = applyClientPatch("Организация", values, emptyOnly(values, partyFields(party)));
    expect(filled["name"]).toBe("Наше название из договора");
    expect(filled["address"]).toBe("г Москва, ул Вавилова, д 19");
  });

  it("держит ручную правку производного поля при смене источника", () => {
    const first = applyClientPatch("Организация", {}, { general_director: "Иванов Иван Иванович" });
    expect(first["director_genitive"]).toContain("Иванова");
    const corrected = { ...first, director_genitive: "Иванова Ивана Ивановича (вручную)" };
    const next = applyClientPatch("Организация", corrected, {
      general_director: "Петров Пётр Петрович",
    });
    expect(next["director_genitive"]).toBe("Иванова Ивана Ивановича (вручную)");
  });

  it("оставляет пустые значения, если сервис ничего не вернул", () => {
    expect(emptyOnly({ name: "" }, { name: "", kpp: "" })).toEqual({});
  });
});

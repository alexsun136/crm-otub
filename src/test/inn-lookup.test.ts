import { afterEach, describe, expect, it, vi } from "vitest";
import { findParty } from "@/lib/inn.server";

const url = "https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party";
const payload = {
  suggestions: [
    {
      data: {
        inn: "7707083893",
        type: "LEGAL",
        name: { full_with_opf: "ПАО Сбербанк", short_with_opf: "ПАО Сбербанк" },
        state: { status: "ACTIVE" },
      },
    },
  ],
};

const respond = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("запрос в DaData", () => {
  it("без ключа объясняет, что сервис не настроен", async () => {
    vi.stubEnv("DADATA_API_KEY", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn());
    await expect(findParty("7707083893")).rejects.toThrow("Проверка по ИНН не настроена");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("отправляет ключ, ИНН и просит головную организацию", async () => {
    vi.stubEnv("DADATA_API_KEY", "test-key");
    const call = respond(payload);
    vi.stubGlobal("fetch", call);
    const party = await findParty("7707083893");
    expect(party?.shortName).toBe("ПАО Сбербанк");
    const [target, init] = call.mock.calls[0] as [string, RequestInit];
    expect(target).toBe(url);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Token test-key");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({ query: "7707083893", branch_type: "MAIN" });
  });

  it("пустой ответ сервиса — это не найденный контрагент, а не ошибка", async () => {
    vi.stubEnv("DADATA_API_KEY", "test-key");
    vi.stubGlobal("fetch", respond({ suggestions: [] }));
    await expect(findParty("7707083893")).resolves.toBeNull();
  });

  it("неверный ключ показывает понятную причину", async () => {
    vi.stubEnv("DADATA_API_KEY", "bad-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", respond({ message: "Unauthorized" }, 401));
    await expect(findParty("7707083893")).rejects.toThrow(
      "Ключ сервиса проверки ИНН недействителен",
    );
  });

  it("исчерпанный лимит просит подождать", async () => {
    vi.stubEnv("DADATA_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", respond({ message: "Too many requests" }, 429));
    await expect(findParty("7707083893")).rejects.toThrow(
      "Слишком много запросов к сервису проверки. Подождите минуту",
    );
  });

  it("падение сервиса не выглядит как отсутствие контрагента", async () => {
    vi.stubEnv("DADATA_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", respond({ message: "Internal error" }, 500));
    await expect(findParty("7707083893")).rejects.toThrow(
      "Сервис проверки ИНН временно недоступен",
    );
  });

  it("обрыв сети объясняется отдельно", async () => {
    vi.stubEnv("DADATA_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(findParty("7707083893")).rejects.toThrow(
      "Сервис проверки ИНН не отвечает. Попробуйте позже",
    );
  });
});

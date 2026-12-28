import { normalizeParty, type Party } from "./inn";

const endpoint = "https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party";

/**
 * Ищет организацию или ИП по ИНН в ЕГРЮЛ/ЕГРИП через DaData.
 * Ключ DADATA_API_KEY живёт только в переменных окружениях сервера: в браузер он не попадает.
 */
export async function findParty(inn: string): Promise<Party | null> {
  const key = process.env["DADATA_API_KEY"];
  if (!key) {
    console.error("[crm] DADATA_API_KEY is not set");
    throw new Error("Проверка по ИНН не настроена: добавьте DADATA_API_KEY в переменные окружения");
  }
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Token ${key}`,
      },
      // branch_type: MAIN — головная организация, а не обособленное подразделение с тем же ИНН.
      body: JSON.stringify({ query: inn, branch_type: "MAIN" }),
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw new Error("Сервис проверки ИНН не отвечает. Попробуйте позже");
  }
  if (!response.ok) {
    console.error("[crm] dadata failed", response.status, (await response.text()).slice(0, 300));
    if (response.status === 401 || response.status === 403)
      throw new Error("Ключ сервиса проверки ИНН недействителен");
    if (response.status === 429)
      throw new Error("Слишком много запросов к сервису проверки. Подождите минуту");
    throw new Error("Сервис проверки ИНН временно недоступен");
  }
  return normalizeParty(await response.json());
}

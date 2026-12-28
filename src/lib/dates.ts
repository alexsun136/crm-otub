/** Date typing rules shared by every date field: the user types ДД.ММ.ГГГГ, the app stores ГГГГ-ММ-ДД. */

const iso = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Keeps only digits and puts the dots in, so "16122026" becomes "16.12.2026"; a pasted ГГГГ-ММ-ДД is turned round. */
export function maskDate(text: string): string {
  const pasted = iso.exec(text.trim());
  if (pasted) return `${pasted[3]}.${pasted[2]}.${pasted[1]}`;
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

/** "16.12.2026" → "2026-12-16"; null for an unfinished or impossible date (31.02, year outside 1900–2100). */
export function parseRuDate(text: string): string | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text.trim());
  if (!match) return null;
  const day = Number(match[1]),
    month = Number(match[2]),
    year = Number(match[3]);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/** "2026-12-16" → "16.12.2026"; an empty or foreign value gives an empty string. */
export function formatRuDate(value: string | null | undefined): string {
  const match = iso.exec(value ?? "");
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

/** What is wrong with the typed text, in the user's words; an empty string when it can be saved. */
export function dateProblem(text: string, options: { today: string; future: boolean }): string {
  if (text.trim() === "") return "";
  const value = parseRuDate(text);
  if (!value) return "Введите дату в формате ДД.ММ.ГГГГ";
  if (!options.future && value > options.today) return "Дата не может быть позже сегодняшней";
  return "";
}

/** Local-time Date for the calendar from a stored ГГГГ-ММ-ДД, and back. */
export function isoToDate(value: string): Date | undefined {
  const match = iso.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : undefined;
}
export function dateToIso(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

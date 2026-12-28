/**
 * ЕГРЮЛ хранит названия и должности капсом: «ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "ГК "СЕВЕРТРАНС""»,
 * «ГЕНЕРАЛЬНЫЙ ДИРЕКТОР». Здесь они приводятся к обычному виду: первая буква заглавная, остальное строчными,
 * аббревиатуры (ООО, ПАО, ГК, ИП) остаются заглавными, а название в кавычках пишется с большой буквы каждое слово.
 * Уже нормально написанный текст не трогаем — иначе пострадают «Сбербанк», «Давидюк Андрей Павлович» и адреса.
 */

const abbreviations = new Set([
  "ООО",
  "ОАО",
  "ЗАО",
  "ПАО",
  "АО",
  "ИП",
  "НКО",
  "АНО",
  "ОАНО",
  "ГК",
  "ГУП",
  "МУП",
  "ФГУП",
  "ФГБУ",
  "ФГАУ",
  "ФГБОУ",
  "ФГАОУ",
  "ГБУ",
  "ГАУ",
  "ГБОУ",
  "ГКОУ",
  "МБУ",
  "МАОУ",
  "МБОУ",
  "МКОУ",
  "МДОУ",
  "КФХ",
  "ТСЖ",
  "ЖСК",
  "СНТ",
  "ДНП",
  "ПК",
  "НП",
  "ОП",
  "ЧУ",
  "УП",
]);

const letter = /\p{L}/u;
const lower = /[а-яёa-z]/;

/** Строка целиком капсом и содержит хотя бы две буквы: только такие и переписываем. */
export const shouty = (value: string) =>
  (value.match(/[А-ЯЁA-Z]/g) ?? []).length > 1 && !lower.test(value);

const capitalize = (word: string) => word.charAt(0).toLocaleUpperCase("ru-RU") + word.slice(1);

function convert(value: string, everyWord = false) {
  const parts = value.split(/(\p{L}+)/u);
  const result: string[] = [];
  let start = true;
  let quoted = false;
  for (const part of parts) {
    if (!part) continue;
    if (!letter.test(part)) {
      for (const char of part) {
        if (char === '"') quoted = !quoted;
        else if (char === "«" || char === "„" || char === "“") quoted = true;
        else if (char === "»" || char === "”") quoted = false;
        if ("([\"«„“'—–-/".includes(char)) start = true;
      }
      result.push(part);
      continue;
    }
    const upper = part.toLocaleUpperCase("ru-RU");
    // «ПАО СБЕРБАНК»: аббревиатура не завершает сегмент — следующее слово тоже с большой буквы.
    if (abbreviations.has(upper)) {
      result.push(upper);
      continue;
    }
    const word = part.toLocaleLowerCase("ru-RU");
    result.push(everyWord || quoted || start ? capitalize(word) : word);
    start = false;
  }
  return result.join("");
}

/** Название организации: «ОБЩЕСТВО … "ГК "СЕВЕРТРАНС""» → «Общество … "ГК "Севертранс""». */
export const humanizeOrg = (value: string) => (shouty(value) ? convert(value) : value);

/** Должность: «ГЕНЕРАЛЬНЫЙ ДИРЕКТОР» → «Генеральный директор»; строчную первую букву тоже поднимаем. */
export function humanizePosition(value: string) {
  const text = value.trim();
  if (!text) return "";
  return shouty(text) ? convert(text) : capitalize(text);
}

/** ФИО: «ИВАНОВ ИВАН ИВАНОВИЧ» → «Иванов Иван Иванович», каждое слово с большой буквы. */
export const humanizePerson = (value: string) => (shouty(value) ? convert(value, true) : value);

/** «ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ ИВАНОВ ИВАН ИВАНОВИЧ» → «Индивидуальный предприниматель Иванов Иван Иванович». */
export function humanizeIndividual(value: string) {
  if (!shouty(value)) return value;
  const match = value.match(/^(индивидуальный предприниматель|ип)\s+(.+)$/i);
  if (!match) return humanizePerson(value);
  const [, prefix = "", rest = ""] = match;
  const head = prefix.toLocaleLowerCase("ru-RU") === "ип" ? "ИП" : "Индивидуальный предприниматель";
  return `${head} ${humanizePerson(rest)}`;
}

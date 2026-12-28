import petrovich from "@/vendor/petrovich.js";

/** Keeps the capitalisation style of the source word on the new ending. */
function withEnding(word: string, cut: number, ending: string) {
  const upper = word.length > 1 && word === word.toUpperCase();
  return word.slice(0, word.length - cut) + (upper ? ending.toUpperCase() : ending);
}
/** petrovich mishandles «ё»: inflect the «е» spelling, then put «ё» back where it was («Пётр» → «Петра» is the one name that loses it). */
function restoreYo(source: string, inflected: string) {
  let result = "";
  for (let i = 0; i < inflected.length; i += 1) {
    const original = source[i];
    const current = inflected[i] ?? "";
    result +=
      original === "ё" && current === "е"
        ? "ё"
        : original === "Ё" && current === "Е"
          ? "Ё"
          : current;
  }
  return result;
}
const plain = (value: string) => value.replace(/ё/g, "е").replace(/Ё/g, "Е");

/** «Иванов Дмитрий Сергеевич» → «Иванова Дмитрия Сергеевича». The result is a suggestion the employee can correct. */
export function genitiveName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const last = parts[0];
  if (!last) return "";
  const first = parts[1];
  const middle = parts.length > 2 ? parts.slice(2).join(" ") : undefined;
  try {
    const gender = middle ? petrovich.detect_gender(plain(middle)) : "androgynous";
    const person = petrovich(
      {
        last: plain(last),
        ...(first ? { first: plain(first) } : {}),
        ...(middle ? { middle: plain(middle) } : {}),
        gender,
      },
      "genitive",
    );
    return [
      restoreYo(last, person.last ?? last),
      first
        ? first.toLowerCase() === "пётр"
          ? withEnding(first, 3, "етра")
          : restoreYo(first, person.first ?? first)
        : "",
      middle ? restoreYo(middle, person.middle ?? middle) : "",
    ]
      .filter(Boolean)
      .join(" ");
  } catch {
    return fullName.trim();
  }
}
/** «Иванов Дмитрий Сергеевич» → «Иванов Д.С.» */
export function shortPersonName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const last = parts[0];
  if (!last) return "";
  const initials = parts
    .slice(1)
    .map((part) => `${part.charAt(0).toUpperCase()}.`)
    .join("");
  return initials ? `${last} ${initials}` : last;
}

const hushing = "жшчщ";
const velar = "гкх";
function adjectiveGenitive(word: string): string | null {
  const lower = word.toLowerCase();
  const before = lower.charAt(lower.length - 3);
  if (lower.endsWith("ый") || lower.endsWith("ой")) return withEnding(word, 2, "ого");
  if (lower.endsWith("ий")) return withEnding(word, 2, velar.includes(before) ? "ого" : "его");
  if (lower.endsWith("ая")) return withEnding(word, 2, hushing.includes(before) ? "ей" : "ой");
  if (lower.endsWith("яя")) return withEnding(word, 2, "ей");
  return null;
}
function nounGenitive(word: string) {
  const lower = word.toLowerCase();
  const last = lower.charAt(lower.length - 1);
  const before = lower.charAt(lower.length - 2);
  if (last === "ь" || last === "й") return withEnding(word, 1, "я");
  if (last === "а") return withEnding(word, 1, (hushing + velar).includes(before) ? "и" : "ы");
  if (last === "я") return withEnding(word, 1, "и");
  if (/[бвгджзклмнпрстфхцчшщ]/.test(last)) return withEnding(word, 0, "а");
  return word;
}
/**
 * «Генеральный директор» → «Генерального директора». Declines the leading adjectives and the first noun;
 * the words after it are already dependent («директор по развитию») and stay as they are.
 */
export function genitivePosition(position: string) {
  const words = position.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.some((word) => word.includes("."))) return words.join(" ");
  const result: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    const next = words[index + 1]?.toLowerCase() ?? "";
    const adjective = adjectiveGenitive(word);
    if (adjective) {
      result.push(adjective);
      // «заведующий складом», «управляющий делами»: the participle is the head word.
      const head = /ющ(ий|ая)$/i.test(word) && /(ом|ем|ой|ей|ами|ями)$/.test(next);
      if (head || index === words.length - 1) {
        result.push(...words.slice(index + 1));
        break;
      }
      continue;
    }
    result.push(word.split("-").map(nounGenitive).join("-"), ...words.slice(index + 1));
    break;
  }
  return result.join(" ");
}
/** Values the form fills in by itself for each client type; every one of them stays editable. */
export function derivedClientFields(
  type: string,
  values: Record<string, string>,
): Record<string, string> {
  if (type === "Организация")
    return {
      director_genitive: genitiveName(values["general_director"] ?? ""),
      director_position_genitive: genitivePosition(values["director_position"] ?? ""),
    };
  if (type === "Индивидуальный предприниматель") {
    const person = (values["person_name"] ?? "").trim();
    return person
      ? {
          name: `Индивидуальный предприниматель ${person}`,
          name_genitive: `Индивидуального предпринимателя ${genitiveName(person)}`,
          short_name: `ИП ${shortPersonName(person)}`,
        }
      : { name: "", name_genitive: "", short_name: "" };
  }
  const person = values["name"] ?? "";
  return { name_genitive: genitiveName(person), short_name: shortPersonName(person) };
}
/**
 * Накладывает значения на форму и пересчитывает зависимые поля.
 * Зависимое поле перезаписывается, только если оно пустое или хранит прежний автоматический расчёт,
 * поэтому ручные правки не теряются.
 */
export function applyClientPatch(
  type: string,
  previous: Record<string, string>,
  patch: Record<string, string>,
) {
  const before = derivedClientFields(type, previous);
  const next = { ...previous, ...patch };
  const after = derivedClientFields(type, next);
  for (const [key, suggestion] of Object.entries(after)) {
    if (key in patch) continue;
    if ((previous[key] ?? "") === "" || previous[key] === before[key]) next[key] = suggestion;
  }
  return next;
}

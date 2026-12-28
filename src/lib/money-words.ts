// An amount of money written out in Russian words, as contracts require: «Двенадцать тысяч пятьсот рублей 00 копеек».
const ones = [
  "",
  "один",
  "два",
  "три",
  "четыре",
  "пять",
  "шесть",
  "семь",
  "восемь",
  "девять",
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const tens = [
  "",
  "",
  "двадцать",
  "тридцать",
  "сорок",
  "пятьдесят",
  "шестьдесят",
  "семьдесят",
  "восемьдесят",
  "девяносто",
];
const hundreds = [
  "",
  "сто",
  "двести",
  "триста",
  "четыреста",
  "пятьсот",
  "шестьсот",
  "семьсот",
  "восемьсот",
  "девятьсот",
];
const scales: readonly (readonly [string, string, string, boolean])[] = [
  ["", "", "", false],
  ["тысяча", "тысячи", "тысяч", true],
  ["миллион", "миллиона", "миллионов", false],
  ["миллиард", "миллиарда", "миллиардов", false],
];
const form = (count: number, one: string, few: string, many: string) => {
  const n = count % 100;
  const d = n % 10;
  return n > 10 && n < 20 ? many : d === 1 ? one : d >= 2 && d <= 4 ? few : many;
};
function triple(value: number, feminine: boolean): string[] {
  const words: string[] = [];
  const rest = value % 100;
  const h = hundreds[Math.floor(value / 100)];
  if (h) words.push(h);
  if (rest < 20) {
    const word = feminine && rest === 1 ? "одна" : feminine && rest === 2 ? "две" : ones[rest];
    if (word) words.push(word);
  } else {
    const t = tens[Math.floor(rest / 10)];
    if (t) words.push(t);
    const unit = rest % 10;
    const word = feminine && unit === 1 ? "одна" : feminine && unit === 2 ? "две" : ones[unit];
    if (word) words.push(word);
  }
  return words;
}
/** Whole number in words, lower case: 2001 → «две тысячи один». */
export function numberInWords(value: number): string {
  let rest = Math.floor(Math.abs(value));
  if (rest === 0) return "ноль";
  const parts: string[] = [];
  for (let index = 0; rest > 0 && index < scales.length; index++, rest = Math.floor(rest / 1000)) {
    const group = rest % 1000;
    if (!group) continue;
    const scale = scales[index];
    if (!scale) break;
    const words = triple(group, scale[3]);
    if (index > 0) words.push(form(group, scale[0], scale[1], scale[2]));
    parts.unshift(words.join(" "));
  }
  return parts.join(" ");
}
/** Roubles in words with kopecks in digits, first letter capital. */
export function rublesInWords(value: number): string {
  const kopecks = Math.round(Math.abs(value) * 100);
  const rubles = Math.floor(kopecks / 100);
  const text = numberInWords(rubles);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${form(rubles, "рубль", "рубля", "рублей")} ${String(kopecks % 100).padStart(2, "0")} ${form(kopecks % 100, "копейка", "копейки", "копеек")}`;
}

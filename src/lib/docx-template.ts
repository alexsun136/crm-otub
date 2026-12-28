// Fills a Word (.docx) template: {{variables}} in text, and one table row repeated per position ({{poz.*}}).
// Pure and dependency-light (fflate only) so the browser can check a template and the server can fill it with the same code.
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

export type TemplateVariable = {
  key: string;
  label: string;
  group: string;
  row?: boolean;
  image?: boolean;
};
export const templateVariables: TemplateVariable[] = [
  { key: "org.name", label: "Сокращённое наименование контрагента", group: "Получатель" },
  { key: "org.inn", label: "ИНН контрагента", group: "Получатель" },
  { key: "cont.fio", label: "ФИО контактного лица", group: "Получатель" },
  { key: "cont.dolzhnost", label: "Должность контактного лица", group: "Получатель" },
  { key: "cont.tel", label: "Телефон контактного лица", group: "Получатель" },
  { key: "cont.email", label: "Электронная почта контактного лица", group: "Получатель" },
  { key: "kp.number", label: "Номер КП", group: "Коммерческое предложение" },
  { key: "kp.date", label: "Дата КП", group: "Коммерческое предложение" },
  {
    key: "kp.srok",
    label: "Срок действия, например «60 календарных дней»",
    group: "Коммерческое предложение",
  },
  { key: "kp.itogo", label: "Итоговая стоимость всех позиций", group: "Коммерческое предложение" },
  { key: "kp.nds", label: "Текст об НДС", group: "Коммерческое предложение" },
  { key: "kp.dop", label: "Дополнительный текст менеджера", group: "Коммерческое предложение" },
  { key: "manager.fio", label: "ФИО ответственного менеджера", group: "Менеджер" },
  { key: "manager.dolzhnost", label: "Должность менеджера", group: "Менеджер" },
  { key: "manager.tel", label: "Телефон менеджера", group: "Менеджер" },
  { key: "manager.email", label: "Электронная почта менеджера", group: "Менеджер" },
  { key: "uc.name", label: "Краткое наименование нашей организации", group: "Наша организация" },
  { key: "uc.fullname", label: "Полное наименование нашей организации", group: "Наша организация" },
  { key: "uc.inn", label: "ИНН нашей организации", group: "Наша организация" },
  { key: "uc.kpp", label: "КПП нашей организации", group: "Наша организация" },
  { key: "uc.ogrn", label: "ОГРН нашей организации", group: "Наша организация" },
  { key: "uc.address", label: "Юридический адрес нашей организации", group: "Наша организация" },
  {
    key: "uc.fact_address",
    label: "Фактический адрес нашей организации",
    group: "Наша организация",
  },
  { key: "uc.post_address", label: "Почтовый адрес нашей организации", group: "Наша организация" },
  { key: "uc.tel", label: "Основной телефон нашей организации", group: "Наша организация" },
  {
    key: "uc.email",
    label: "Основная электронная почта нашей организации",
    group: "Наша организация",
  },
  { key: "uc.site", label: "Сайт нашей организации", group: "Наша организация" },
  { key: "uc.director", label: "ФИО руководителя нашей организации", group: "Наша организация" },
  {
    key: "uc.director_dolzhnost",
    label: "Должность руководителя нашей организации",
    group: "Наша организация",
  },
  {
    key: "uc.director_rod",
    label: "ФИО руководителя в родительном падеже",
    group: "Наша организация",
  },
  {
    key: "uc.director_dolzhnost_rod",
    label: "Должность руководителя в родительном падеже",
    group: "Наша организация",
  },
  {
    key: "uc.osnovanie",
    label: "На основании чего действует руководитель",
    group: "Наша организация",
  },
  { key: "uc.bank", label: "Банк основного счёта", group: "Наша организация" },
  { key: "uc.bik", label: "БИК основного счёта", group: "Наша организация" },
  { key: "uc.rs", label: "Расчётный счёт (основной)", group: "Наша организация" },
  { key: "uc.ks", label: "Корреспондентский счёт (основной)", group: "Наша организация" },
  { key: "uc.license", label: "Номер лицензии", group: "Наша организация" },
  { key: "uc.license_date", label: "Дата выдачи лицензии", group: "Наша организация" },
  { key: "uc.license_organ", label: "Лицензирующий орган", group: "Наша организация" },
  {
    key: "uc.signature",
    label:
      "Подпись руководителя — изображение; появляется только при формировании с подписью и печатью",
    group: "Подпись и печать",
    image: true,
  },
  {
    key: "uc.stamp",
    label:
      "Печать организации — изображение; появляется только при формировании с подписью и печатью",
    group: "Подпись и печать",
    image: true,
  },
  { key: "contract.number", label: "Номер договора", group: "Договор" },
  { key: "contract.date", label: "Дата договора", group: "Договор" },
  { key: "contract.total", label: "Общая стоимость договора", group: "Договор" },
  { key: "contract.total_words", label: "Общая стоимость прописью", group: "Договор" },
  { key: "contract.payment_terms", label: "Порядок оплаты", group: "Договор" },
  { key: "contract.vat", label: "Текст об НДС в договоре", group: "Договор" },
  { key: "contract.comment", label: "Дополнительные условия договора", group: "Договор" },
  { key: "contract.type", label: "Вид договора", group: "Договор" },
  { key: "customer.full_name", label: "Полное наименование заказчика или ФИО", group: "Заказчик" },
  { key: "customer.short_name", label: "Сокращённое наименование заказчика", group: "Заказчик" },
  {
    key: "customer.full_name_genitive",
    label: "Наименование заказчика в родительном падеже",
    group: "Заказчик",
  },
  { key: "customer.inn", label: "ИНН заказчика", group: "Заказчик" },
  { key: "customer.kpp", label: "КПП заказчика", group: "Заказчик" },
  { key: "customer.ogrn", label: "ОГРН или ОГРНИП заказчика", group: "Заказчик" },
  { key: "customer.legal_address", label: "Юридический адрес заказчика", group: "Заказчик" },
  { key: "customer.postal_address", label: "Почтовый адрес заказчика", group: "Заказчик" },
  { key: "customer.bank_name", label: "Банк заказчика", group: "Заказчик" },
  { key: "customer.bank_account", label: "Расчётный счёт заказчика", group: "Заказчик" },
  {
    key: "customer.bank_corr_account",
    label: "Корреспондентский счёт заказчика",
    group: "Заказчик",
  },
  { key: "customer.bank_bik", label: "БИК банка заказчика", group: "Заказчик" },
  {
    key: "customer.person_name",
    label: "ФИО заказчика — физического лица или ИП",
    group: "Заказчик",
  },
  { key: "customer.phone", label: "Телефон заказчика", group: "Заказчик" },
  { key: "customer.email", label: "Электронная почта заказчика", group: "Заказчик" },
  { key: "customer.address", label: "Адрес заказчика", group: "Заказчик" },
  {
    key: "customer.passport_series",
    label: "Серия паспорта заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.passport_number",
    label: "Номер паспорта заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.passport_issued_by",
    label: "Кем выдан паспорт заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.passport_issue_date",
    label: "Дата выдачи паспорта заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.passport_department_code",
    label: "Код подразделения, выдавшего паспорт заказчика",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.birth_date",
    label: "Дата рождения заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "customer.registration_address",
    label: "Адрес регистрации заказчика — физического лица",
    group: "Паспортные данные заказчика",
  },
  {
    key: "contact.full_name",
    label: "ФИО контактного лица заказчика",
    group: "Контактное лицо заказчика",
  },
  {
    key: "contact.position",
    label: "Должность контактного лица заказчика",
    group: "Контактное лицо заказчика",
  },
  {
    key: "contact.phone",
    label: "Телефон контактного лица заказчика",
    group: "Контактное лицо заказчика",
  },
  {
    key: "contact.email",
    label: "Электронная почта контактного лица заказчика",
    group: "Контактное лицо заказчика",
  },
  { key: "signer.full_name", label: "ФИО руководителя заказчика", group: "Подписант заказчика" },
  {
    key: "signer.short_name",
    label: "Сокращённое ФИО руководителя заказчика (И. О. Фамилия)",
    group: "Подписант заказчика",
  },
  {
    key: "signer.full_name_genitive",
    label: "ФИО руководителя заказчика в родительном падеже",
    group: "Подписант заказчика",
  },
  {
    key: "signer.position",
    label: "Должность руководителя заказчика",
    group: "Подписант заказчика",
  },
  {
    key: "signer.position_genitive",
    label: "Должность руководителя заказчика в родительном падеже",
    group: "Подписант заказчика",
  },
  {
    key: "signer.authority_basis",
    label: "Основание полномочий руководителя заказчика",
    group: "Подписант заказчика",
  },
  {
    key: "signer.power_of_attorney",
    label: "Реквизиты доверенности заказчика",
    group: "Подписант заказчика",
  },
  {
    key: "agreement.number",
    label: "Номер дополнительного соглашения",
    group: "Дополнительное соглашение",
  },
  {
    key: "agreement.date",
    label: "Дата дополнительного соглашения",
    group: "Дополнительное соглашение",
  },
  { key: "agreement.changes", label: "Описание изменений", group: "Дополнительное соглашение" },
  {
    key: "agreement.total",
    label: "Новая или дополнительная стоимость",
    group: "Дополнительное соглашение",
  },
  {
    key: "agreement.total_words",
    label: "Новая или дополнительная стоимость прописью",
    group: "Дополнительное соглашение",
  },
  {
    key: "poz.number",
    label: "Номер строки по порядку",
    group: "Строка таблицы программ",
    row: true,
  },
  {
    key: "poz.name",
    label: "Наименование программы обучения",
    group: "Строка таблицы программ",
    row: true,
  },
  { key: "poz.doc", label: "Выдаваемый документ", group: "Строка таблицы программ", row: true },
  { key: "poz.chas", label: "Количество часов", group: "Строка таблицы программ", row: true },
  { key: "poz.ed", label: "Единица измерения", group: "Строка таблицы программ", row: true },
  {
    key: "poz.cena",
    label: "Стоимость за одного слушателя",
    group: "Строка таблицы программ",
    row: true,
  },
  {
    key: "poz.kolichestvo",
    label: "Количество слушателей",
    group: "Строка таблицы программ",
    row: true,
  },
  {
    key: "poz.summa",
    label: "Общая стоимость позиции",
    group: "Строка таблицы программ",
    row: true,
  },
  {
    key: "dpz.number",
    label: "Номер строки по порядку",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  {
    key: "dpz.vid",
    label: "Вид изменения: «Новая позиция» или «Изменение»",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  {
    key: "dpz.name",
    label: "Наименование услуги",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  {
    key: "dpz.doc",
    label: "Выдаваемый документ",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  { key: "dpz.chas", label: "Количество часов", group: "Строка таблицы допсоглашения", row: true },
  { key: "dpz.ed", label: "Единица измерения", group: "Строка таблицы допсоглашения", row: true },
  {
    key: "dpz.cena",
    label: "Новая цена позиции",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  {
    key: "dpz.kolichestvo",
    label: "Добавленное количество",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
  {
    key: "dpz.summa",
    label: "Стоимость добавленного количества",
    group: "Строка таблицы допсоглашения",
    row: true,
  },
];
const known = new Set(templateVariables.map((v) => v.key));
export const variableLabel = (key: string) =>
  templateVariables.find((v) => v.key === key)?.label ?? key;
export const isRowVariable = (key: string) => key.startsWith("poz.") || key.startsWith("dpz.");
/** Пространство строковой таблицы: poz — позиции договора, dpz — позиции допсоглашения. */
export const rowNamespace = (key: string) => key.split(".")[0] ?? "";
/** Variables replaced by a picture (signature, stamp) instead of text. */
export const imageVariables = templateVariables.filter((v) => v.image).map((v) => v.key);
export const isImageVariable = (key: string) => imageVariables.includes(key);

const variablePattern = /\{\{([^{}]*)\}\}/g;
// Word may put spaces inside the braces or after a dot; «{{ manager. dolzhnost }}» means manager.dolzhnost.
const normalizeKey = (raw: string) => raw.replace(/\s+/g, "").toLowerCase();
const tokenPattern = /<w:p(?=[ >/])[^>]*>|<\/w:p>|<w:t(?=[ >])[^>]*>([^<]*)<\/w:t>/g;
const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
type TextNode = { start: number; end: number; text: string };
type Paragraph = { start: number; end: number; nodes: TextNode[] };

// Word splits one phrase into several runs, so a variable is searched in the joined text of its paragraph.
function paragraphs(xml: string): Paragraph[] {
  const stack: Paragraph[] = [];
  const done: Paragraph[] = [];
  const loose: Paragraph = { start: -1, end: -1, nodes: [] };
  for (const match of xml.matchAll(tokenPattern)) {
    const token = match[0];
    const at = match.index;
    if (token === "</w:p>") {
      const p = stack.pop();
      if (p) {
        p.end = at + token.length;
        done.push(p);
      }
    } else if (token.startsWith("<w:t"))
      (stack[stack.length - 1] ?? loose).nodes.push({
        start: at,
        end: at + token.length,
        text: match[1] ?? "",
      });
    else if (!token.endsWith("/>")) stack.push({ start: at, end: -1, nodes: [] });
  }
  if (loose.nodes.length) done.push(loose);
  return done;
}
export function findVariables(xml: string): string[] {
  const found = new Set<string>();
  for (const p of paragraphs(xml))
    for (const m of p.nodes
      .map((n) => n.text)
      .join("")
      .matchAll(variablePattern))
      found.add(normalizeKey(m[1] ?? ""));
  return [...found];
}
// `raw` holds ready Word XML (a picture) put in place of a variable instead of text.
type Fill = {
  values: Record<string, string>;
  only?: (key: string) => boolean;
  hideEmpty?: boolean;
  raw?: Record<string, string>;
};
function fillText(xml: string, { values, only, hideEmpty, raw = {} }: Fill): string {
  const edits: { start: number; end: number; text: string }[] = [];
  for (const p of paragraphs(xml)) {
    const texts = p.nodes.map((n) => n.text);
    const offsets: number[] = [];
    let total = 0;
    for (const t of texts) {
      offsets.push(total);
      total += t.length;
    }
    const full = texts.join("");
    const spans = [...full.matchAll(variablePattern)].filter((m) => {
      const key = normalizeKey(m[1] ?? "");
      return (key in values || key in raw) && (!only || only(key));
    });
    if (!spans.length) continue;
    let picture = false;
    for (const m of spans.reverse()) {
      const a = m.index;
      const b = a + m[0].length;
      let first = true;
      const key = normalizeKey(m[1] ?? "");
      const drawing = raw[key];
      // The place of a picture keeps its paragraph, so the page looks the same with and without the signature and stamp.
      if (isImageVariable(key)) picture = true;
      const value = drawing
        ? `</w:t>${drawing}<w:t xml:space="preserve">`
        : escapeXml(values[key] ?? "").replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
      p.nodes.forEach((node, i) => {
        const from = offsets[i] ?? 0;
        const lo = Math.max(a, from);
        const hi = Math.min(b, from + node.text.length);
        if (lo >= hi) return;
        const current = texts[i] ?? "";
        texts[i] = current.slice(0, lo - from) + (first ? value : "") + current.slice(hi - from);
        first = false;
      });
    }
    const left = texts
      .join("")
      .replace(/<[^>]*>/g, "")
      .trim();
    // A paragraph that held only optional variables disappears when they are empty, unless it is the single paragraph of a table cell.
    if (
      hideEmpty &&
      !left &&
      !picture &&
      p.start >= 0 &&
      p.end > 0 &&
      !(
        /(<w:tc>|<\/w:tcPr>|<w:tcPr\/>)$/.test(xml.slice(0, p.start)) &&
        xml.startsWith("</w:tc>", p.end)
      ) &&
      !xml.slice(p.start, p.end).includes("<w:sectPr") &&
      !/<w:drawing|<w:pict|<w:object/.test(xml.slice(p.start, p.end))
    ) {
      edits.push({ start: p.start, end: p.end, text: "" });
      continue;
    }
    p.nodes.forEach((node, i) => {
      if (texts[i] !== node.text)
        edits.push({
          start: node.start,
          end: node.end,
          text: `<w:t xml:space="preserve">${texts[i] ?? ""}</w:t>`,
        });
    });
  }
  // Outer edits (a removed paragraph) swallow inner ones; apply from the end so earlier offsets stay valid.
  edits.sort((x, y) => y.start - x.start || y.end - x.end);
  let out = xml;
  let limit = Infinity;
  for (const e of edits) {
    if (e.end > limit) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    limit = e.start;
  }
  return out;
}
// Innermost table rows only: a row that contains another table is never the repeated one.
function tableRows(xml: string): { start: number; end: number }[] {
  const rows: { start: number; end: number }[] = [];
  const stack: { start: number; nested: boolean }[] = [];
  for (const m of xml.matchAll(/<w:tr(?=[ >])[^>]*>|<\/w:tr>/g)) {
    if (m[0] === "</w:tr>") {
      const row = stack.pop();
      if (row && !row.nested) rows.push({ start: row.start, end: m.index + m[0].length });
    } else {
      const parent = stack[stack.length - 1];
      if (parent) parent.nested = true;
      stack.push({ start: m.index, nested: false });
    }
  }
  return rows;
}
export function fillXml(
  xml: string,
  values: Record<string, string>,
  rows: Record<string, string>[],
  raw: Record<string, string> = {},
  extraRows: Record<string, Record<string, string>[]> = {},
): string {
  let out = xml;
  for (const row of tableRows(xml).reverse()) {
    const source = xml.slice(row.start, row.end);
    const vars = findVariables(source);
    if (!vars.some(isRowVariable)) continue;
    // Каждая строковая таблица заполняется своим набором: poz — позиции договора, dpz — позиции соглашения.
    const ns = rowNamespace(vars.find(isRowVariable) ?? "poz.");
    const blockRows = ns === "poz" ? rows : (extraRows[ns] ?? []);
    out =
      out.slice(0, row.start) +
      blockRows
        .map((r) => {
          let filled = fillText(source, { values: r, only: isRowVariable });
          if (r["__direction"] === "true") {
            filled = filled
              .replace(/<w:shd\b[^>]*\/>/g, "")
              .replace(/<w:tcPr>/g, '<w:tcPr><w:shd w:fill="FFF2CC"/>');
            filled = filled
              .replace(/<w:rPr>/g, "<w:rPr><w:b/>")
              .replace(/<w:r>(?!<w:rPr>)/g, "<w:r><w:rPr><w:b/></w:rPr>");
          }
          return filled;
        })
        .join("") +
      out.slice(row.end);
  }
  return fillText(out, { values, hideEmpty: true, raw });
}
const isBodyPart = (name: string) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(name);
export type TemplateCheck = { ok: boolean; variables: string[]; unknown: string[]; error: string };
export function inspectTemplate(file: Uint8Array): TemplateCheck {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(file, { filter: (f) => isBodyPart(f.name) });
  } catch {
    return {
      ok: false,
      variables: [],
      unknown: [],
      error: "Файл не удалось прочитать. Загрузите документ Word в формате .docx.",
    };
  }
  if (!parts["word/document.xml"])
    return { ok: false, variables: [], unknown: [], error: "Это не документ Word (.docx)." };
  const variables = [
    ...new Set(Object.values(parts).flatMap((part) => findVariables(strFromU8(part)))),
  ];
  const unknown = variables.filter((v) => !known.has(v));
  const document = strFromU8(parts["word/document.xml"]);
  const rowsInTable = tableRows(document).some((r) =>
    findVariables(document.slice(r.start, r.end)).some(isRowVariable),
  );
  const error = unknown.length
    ? unknown.map((v) => `Переменная {{${v}}} не найдена`).join("; ")
    : !variables.length
      ? "В документе нет ни одной переменной"
      : variables.some(isRowVariable) && !rowsInTable
        ? "Переменные позиции ({{poz…}} / {{dpz…}}) должны стоять в строке таблицы"
        : "";
  return { ok: !error, variables, unknown, error };
}
/** `rise` is the share of the picture's height that stands above the top of its line: 0.5 centres it on the line. */
export type TemplateImage = { key: string; data: Uint8Array; widthMm: number; rise?: number };
/** Width and height of a PNG picture in pixels, or null when the bytes are not a PNG. */
export function pngSize(data: Uint8Array): { width: number; height: number } | null {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 24 || head.some((byte, index) => data[index] !== byte)) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** A whole PNG file: header first, picture data, end mark last, every block intact. pngSize alone accepts a cut-off file. */
export function isCompletePng(data: Uint8Array): boolean {
  if (!pngSize(data)) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 8;
  let first = true;
  let pixels = false;
  while (at + 12 <= data.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > data.length) return false;
    const type = String.fromCharCode(...data.subarray(at + 4, at + 8));
    if (first && (type !== "IHDR" || length !== 13)) return false;
    if (crc32(data.subarray(at + 4, at + 8 + length)) !== view.getUint32(at + 8 + length))
      return false;
    if (type === "IDAT") pixels = true;
    if (type === "IEND") return pixels && end === data.length;
    first = false;
    at = end;
  }
  return false;
}
const emuPerMm = 36000;
const docPrMark = "CRM_PICTURE_ID";
// A picture floating in front of the text: it starts where the variable stood, so the text around it does not move.
function pictureXml(
  relId: string,
  name: string,
  widthMm: number,
  size: { width: number; height: number },
  rise = 0.5,
): string {
  const cx = Math.round(widthMm * emuPerMm);
  const cy = Math.round((cx * size.height) / size.width);
  return `<w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251900000" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="character"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>${-Math.round(cy * rise)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${docPrMark}" name="${name}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing>`;
}
const imageRelation = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
/** Fills the template. `images` are put in place of picture variables; without them those variables leave nothing behind. */
export function fillDocx(
  file: Uint8Array,
  values: Record<string, string>,
  rows: Record<string, string>[],
  images: TemplateImage[] = [],
  extraRows: Record<string, Record<string, string>[]> = {},
): Uint8Array {
  const parts = unzipSync(file);
  let pictureId = 970000;
  let stored = false;
  const blank = Object.fromEntries(imageVariables.map((key) => [key, ""]));
  for (const name of Object.keys(parts)) {
    const part = parts[name];
    if (!part || !isBodyPart(name)) continue;
    const xml = strFromU8(part);
    const present = findVariables(xml);
    const raw: Record<string, string> = {};
    const relations: string[] = [];
    images.forEach((image, index) => {
      const size = pngSize(image.data);
      if (!size || !present.includes(image.key)) return;
      const media = `crm-picture-${index + 1}.png`;
      parts[`word/media/${media}`] = new Uint8Array(image.data);
      stored = true;
      relations.push(
        `<Relationship Id="rIdCrmPicture${index + 1}" Type="${imageRelation}" Target="media/${media}"/>`,
      );
      raw[image.key] = pictureXml(
        `rIdCrmPicture${index + 1}`,
        media,
        image.widthMm,
        size,
        image.rise,
      );
    });
    if (relations.length) {
      const relsName = name.replace(/^word\//, "word/_rels/") + ".rels";
      const rels = parts[relsName];
      parts[relsName] = strToU8(
        rels
          ? strFromU8(rels).replace("</Relationships>", `${relations.join("")}</Relationships>`)
          : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relations.join("")}</Relationships>`,
      );
    }
    parts[name] = strToU8(
      fillXml(xml, { ...blank, ...values }, rows, raw, extraRows).replaceAll(docPrMark, () =>
        String(pictureId++),
      ),
    );
  }
  const types = parts["[Content_Types].xml"];
  if (stored && types && !/Extension="png"/i.test(strFromU8(types)))
    parts["[Content_Types].xml"] = strToU8(
      strFromU8(types).replace(
        /<Types[^>]*>/,
        (open) => `${open}<Default Extension="png" ContentType="image/png"/>`,
      ),
    );
  return zipSync(parts, { level: 6 });
}
// File-name pattern: the same variables, then characters a file system rejects are dropped.
export function fillFileName(
  pattern: string,
  values: Record<string, string>,
  fallback: string,
): string {
  const name = pattern
    .replace(variablePattern, (_m, raw: string) => values[normalizeKey(raw)] ?? "")
    .replace(/[\\/:*?"<>|\r\n\t]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
  return name || fallback;
}

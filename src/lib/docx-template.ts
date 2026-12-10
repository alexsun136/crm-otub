// Fills a Word (.docx) template: {{variables}} in text, and one table row repeated per position ({{poz.*}}).
// Pure and dependency-light (fflate only) so the browser can check a template and the server can fill it with the same code.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

export type TemplateVariable = { key: string; label: string; group: string; row?: boolean };
export const templateVariables: TemplateVariable[] = [
  { key: 'org.name', label: 'Сокращённое наименование контрагента', group: 'Получатель' },
  { key: 'org.inn', label: 'ИНН контрагента', group: 'Получатель' },
  { key: 'cont.fio', label: 'ФИО контактного лица', group: 'Получатель' },
  { key: 'cont.dolzhnost', label: 'Должность контактного лица', group: 'Получатель' },
  { key: 'cont.tel', label: 'Телефон контактного лица', group: 'Получатель' },
  { key: 'cont.email', label: 'Электронная почта контактного лица', group: 'Получатель' },
  { key: 'kp.number', label: 'Номер КП', group: 'Коммерческое предложение' },
  { key: 'kp.date', label: 'Дата КП', group: 'Коммерческое предложение' },
  { key: 'kp.srok', label: 'Срок действия, например «60 календарных дней»', group: 'Коммерческое предложение' },
  { key: 'kp.itogo', label: 'Итоговая стоимость всех позиций', group: 'Коммерческое предложение' },
  { key: 'kp.nds', label: 'Текст об НДС', group: 'Коммерческое предложение' },
  { key: 'kp.dop', label: 'Дополнительный текст менеджера', group: 'Коммерческое предложение' },
  { key: 'manager.fio', label: 'ФИО ответственного менеджера', group: 'Менеджер' },
  { key: 'manager.dolzhnost', label: 'Должность менеджера', group: 'Менеджер' },
  { key: 'manager.tel', label: 'Телефон менеджера', group: 'Менеджер' },
  { key: 'manager.email', label: 'Электронная почта менеджера', group: 'Менеджер' },
  { key: 'uc.name', label: 'Краткое наименование нашей организации', group: 'Наша организация' },
  { key: 'uc.fullname', label: 'Полное наименование нашей организации', group: 'Наша организация' },
  { key: 'uc.inn', label: 'ИНН нашей организации', group: 'Наша организация' },
  { key: 'uc.kpp', label: 'КПП нашей организации', group: 'Наша организация' },
  { key: 'uc.ogrn', label: 'ОГРН нашей организации', group: 'Наша организация' },
  { key: 'uc.address', label: 'Юридический адрес нашей организации', group: 'Наша организация' },
  { key: 'uc.fact_address', label: 'Фактический адрес нашей организации', group: 'Наша организация' },
  { key: 'uc.post_address', label: 'Почтовый адрес нашей организации', group: 'Наша организация' },
  { key: 'uc.tel', label: 'Основной телефон нашей организации', group: 'Наша организация' },
  { key: 'uc.email', label: 'Основная электронная почта нашей организации', group: 'Наша организация' },
  { key: 'uc.site', label: 'Сайт нашей организации', group: 'Наша организация' },
  { key: 'uc.director', label: 'ФИО руководителя нашей организации', group: 'Наша организация' },
  { key: 'uc.director_dolzhnost', label: 'Должность руководителя нашей организации', group: 'Наша организация' },
  { key: 'uc.director_rod', label: 'ФИО руководителя в родительном падеже', group: 'Наша организация' },
  { key: 'uc.director_dolzhnost_rod', label: 'Должность руководителя в родительном падеже', group: 'Наша организация' },
  { key: 'uc.osnovanie', label: 'На основании чего действует руководитель', group: 'Наша организация' },
  { key: 'uc.bank', label: 'Банк основного счёта', group: 'Наша организация' },
  { key: 'uc.bik', label: 'БИК основного счёта', group: 'Наша организация' },
  { key: 'uc.rs', label: 'Расчётный счёт (основной)', group: 'Наша организация' },
  { key: 'uc.ks', label: 'Корреспондентский счёт (основной)', group: 'Наша организация' },
  { key: 'uc.license', label: 'Номер лицензии', group: 'Наша организация' },
  { key: 'uc.license_date', label: 'Дата выдачи лицензии', group: 'Наша организация' },
  { key: 'uc.license_organ', label: 'Лицензирующий орган', group: 'Наша организация' },
  { key: 'poz.number', label: 'Номер строки по порядку', group: 'Строка таблицы программ', row: true },
  { key: 'poz.name', label: 'Наименование программы обучения', group: 'Строка таблицы программ', row: true },
  { key: 'poz.doc', label: 'Выдаваемый документ', group: 'Строка таблицы программ', row: true },
  { key: 'poz.chas', label: 'Количество часов', group: 'Строка таблицы программ', row: true },
  { key: 'poz.cena', label: 'Стоимость за одного слушателя', group: 'Строка таблицы программ', row: true },
  { key: 'poz.kolichestvo', label: 'Количество слушателей', group: 'Строка таблицы программ', row: true },
  { key: 'poz.summa', label: 'Общая стоимость позиции', group: 'Строка таблицы программ', row: true },
];
const known = new Set(templateVariables.map(v => v.key));
export const variableLabel = (key: string) => templateVariables.find(v => v.key === key)?.label ?? key;
export const isRowVariable = (key: string) => key.startsWith('poz.');

const variablePattern = /\{\{([^{}]*)\}\}/g;
// Word may put spaces inside the braces or after a dot; «{{ manager. dolzhnost }}» means manager.dolzhnost.
const normalizeKey = (raw: string) => raw.replace(/\s+/g, '').toLowerCase();
const tokenPattern = /<w:p(?=[ >/])[^>]*>|<\/w:p>|<w:t(?=[ >])[^>]*>([^<]*)<\/w:t>/g;
const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
type TextNode = { start: number; end: number; text: string };
type Paragraph = { start: number; end: number; nodes: TextNode[] };

// Word splits one phrase into several runs, so a variable is searched in the joined text of its paragraph.
function paragraphs(xml: string): Paragraph[] {
  const stack: Paragraph[] = []; const done: Paragraph[] = []; const loose: Paragraph = { start: -1, end: -1, nodes: [] };
  for (const match of xml.matchAll(tokenPattern)) {
    const token = match[0]; const at = match.index;
    if (token === '</w:p>') { const p = stack.pop(); if (p) { p.end = at + token.length; done.push(p); } }
    else if (token.startsWith('<w:t')) (stack[stack.length - 1] ?? loose).nodes.push({ start: at, end: at + token.length, text: match[1] ?? '' });
    else if (!token.endsWith('/>')) stack.push({ start: at, end: -1, nodes: [] });
  }
  if (loose.nodes.length) done.push(loose);
  return done;
}
export function findVariables(xml: string): string[] {
  const found = new Set<string>();
  for (const p of paragraphs(xml)) for (const m of p.nodes.map(n => n.text).join('').matchAll(variablePattern)) found.add(normalizeKey(m[1] ?? ''));
  return [...found];
}
type Fill = { values: Record<string, string>; only?: (key: string) => boolean; hideEmpty?: boolean };
function fillText(xml: string, { values, only, hideEmpty }: Fill): string {
  const edits: { start: number; end: number; text: string }[] = [];
  for (const p of paragraphs(xml)) {
    const texts = p.nodes.map(n => n.text); const offsets: number[] = []; let total = 0;
    for (const t of texts) { offsets.push(total); total += t.length; }
    const full = texts.join(''); const spans = [...full.matchAll(variablePattern)].filter(m => { const key = normalizeKey(m[1] ?? ''); return key in values && (!only || only(key)); });
    if (!spans.length) continue;
    for (const m of spans.reverse()) {
      const a = m.index; const b = a + m[0].length; let first = true;
      const value = escapeXml(values[normalizeKey(m[1] ?? '')] ?? '').replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
      p.nodes.forEach((node, i) => {
        const from = offsets[i] ?? 0; const lo = Math.max(a, from); const hi = Math.min(b, from + node.text.length); if (lo >= hi) return;
        const current = texts[i] ?? ''; texts[i] = current.slice(0, lo - from) + (first ? value : '') + current.slice(hi - from); first = false;
      });
    }
    const left = texts.join('').replace(/<[^>]*>/g, '').trim();
    // A paragraph that held only optional variables disappears when they are empty, unless it is the single paragraph of a table cell.
    if (hideEmpty && !left && p.start >= 0 && p.end > 0 && !(/(<w:tc>|<\/w:tcPr>|<w:tcPr\/>)$/.test(xml.slice(0, p.start)) && xml.startsWith('</w:tc>', p.end)) && !xml.slice(p.start, p.end).includes('<w:sectPr') && !/<w:drawing|<w:pict|<w:object/.test(xml.slice(p.start, p.end))) { edits.push({ start: p.start, end: p.end, text: '' }); continue; }
    p.nodes.forEach((node, i) => { if (texts[i] !== node.text) edits.push({ start: node.start, end: node.end, text: `<w:t xml:space="preserve">${texts[i] ?? ''}</w:t>` }); });
  }
  // Outer edits (a removed paragraph) swallow inner ones; apply from the end so earlier offsets stay valid.
  edits.sort((x, y) => y.start - x.start || y.end - x.end);
  let out = xml; let limit = Infinity;
  for (const e of edits) { if (e.end > limit) continue; out = out.slice(0, e.start) + e.text + out.slice(e.end); limit = e.start; }
  return out;
}
// Innermost table rows only: a row that contains another table is never the repeated one.
function tableRows(xml: string): { start: number; end: number }[] {
  const rows: { start: number; end: number }[] = []; const stack: { start: number; nested: boolean }[] = [];
  for (const m of xml.matchAll(/<w:tr(?=[ >])[^>]*>|<\/w:tr>/g)) {
    if (m[0] === '</w:tr>') { const row = stack.pop(); if (row && !row.nested) rows.push({ start: row.start, end: m.index + m[0].length }); }
    else { const parent = stack[stack.length - 1]; if (parent) parent.nested = true; stack.push({ start: m.index, nested: false }); }
  }
  return rows;
}
export function fillXml(xml: string, values: Record<string, string>, rows: Record<string, string>[]): string {
  let out = xml;
  for (const row of tableRows(xml).reverse()) {
    const source = xml.slice(row.start, row.end); if (!findVariables(source).some(isRowVariable)) continue;
    out = out.slice(0, row.start) + rows.map(r => fillText(source, { values: r, only: isRowVariable })).join('') + out.slice(row.end);
  }
  return fillText(out, { values, hideEmpty: true });
}
const isBodyPart = (name: string) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(name);
export type TemplateCheck = { ok: boolean; variables: string[]; unknown: string[]; error: string };
export function inspectTemplate(file: Uint8Array): TemplateCheck {
  let parts: Record<string, Uint8Array>;
  try { parts = unzipSync(file, { filter: f => isBodyPart(f.name) }); } catch { return { ok: false, variables: [], unknown: [], error: 'Файл не удалось прочитать. Загрузите документ Word в формате .docx.' }; }
  if (!parts['word/document.xml']) return { ok: false, variables: [], unknown: [], error: 'Это не документ Word (.docx).' };
  const variables = [...new Set(Object.values(parts).flatMap(part => findVariables(strFromU8(part))))];
  const unknown = variables.filter(v => !known.has(v));
  const document = strFromU8(parts['word/document.xml']);
  const rowsInTable = tableRows(document).some(r => findVariables(document.slice(r.start, r.end)).some(isRowVariable));
  const error = unknown.length ? unknown.map(v => `Переменная {{${v}}} не найдена`).join('; ') : !variables.length ? 'В документе нет ни одной переменной' : variables.some(isRowVariable) && !rowsInTable ? 'Переменные позиции ({{poz…}}) должны стоять в строке таблицы' : '';
  return { ok: !error, variables, unknown, error };
}
export function fillDocx(file: Uint8Array, values: Record<string, string>, rows: Record<string, string>[]): Uint8Array {
  const parts = unzipSync(file);
  for (const name of Object.keys(parts)) { const part = parts[name]; if (part && isBodyPart(name)) parts[name] = strToU8(fillXml(strFromU8(part), values, rows)); }
  return zipSync(parts, { level: 6 });
}
// File-name pattern: the same variables, then characters a file system rejects are dropped.
export function fillFileName(pattern: string, values: Record<string, string>, fallback: string): string {
  const name = pattern.replace(variablePattern, (_m, raw: string) => values[normalizeKey(raw)] ?? '').replace(/[\\/:*?"<>|\r\n\t]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 150);
  return name || fallback;
}

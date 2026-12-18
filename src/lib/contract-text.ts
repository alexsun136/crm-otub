import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';

export const clauseEditsSchema = z.record(z.string().regex(/^p\d+$/), z.string().max(12000).refine(text => !/[\u0000-\u001f]|{{|}}/.test(text), 'Внутри пункта используйте обычный текст без переносов строки и переменных шаблона')).refine(edits => Object.keys(edits).length <= 500 && JSON.stringify(edits).length <= 250000, 'Слишком большой объём правок');
export type ClauseEdits = z.infer<typeof clauseEditsSchema>;
const storedSchema = z.object({ templateId: z.uuid(), templateVersion: z.number().int(), edits: clauseEditsSchema });
export function storedClauseEdits(value: unknown, templateId: string, templateVersion: number): { edits: ClauseEdits; stale: boolean } {
  const parsed = storedSchema.safeParse(value);
  if (!parsed.success) {
    if (value && typeof value === 'object' && Object.keys(value).length) throw new Error('Не удалось прочитать сохранённые правки договора. Обратитесь к администратору.');
    return { edits: {}, stale: false };
  }
  const stale = parsed.data.templateId !== templateId || parsed.data.templateVersion !== templateVersion;
  return { edits: parsed.data.edits, stale: stale && Object.keys(parsed.data.edits).length > 0 };
}
const decode = (text: string) => text.replace(/&#x([\da-f]+);|&#(\d+);|&(amp|lt|gt|quot|apos);/gi, (_all, hex: string | undefined, dec: string | undefined, name: string | undefined) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name?.toLowerCase() ?? ''] ?? ''));
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export type Clause = { id: string; text: string };
/** Only numbered body paragraphs of the original template qualify. Tables, fields, pictures,
 * hyperlinks and paragraphs containing substituted values remain completely locked. */
function walk(xml: string, visit: (paragraph: string, id: string, text: string, editable: boolean) => string): string {
  let depth = 0; let index = 0;
  return xml.replace(/<w:tbl\b[^>]*>|<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, token => {
    if (token.startsWith('<w:tbl')) { depth++; return token; }
    if (token === '</w:tbl>') { depth--; return token; }
    const id = `p${index++}`;
    const text = [...token.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(match => decode(match[1] ?? '')).join('');
    const numbered = /^\s*\d+(?:\.\d+)*[.)]\s*\S/.test(text) || /<w:numPr\b/.test(token);
    const editable = depth === 0 && numbered && !!text.trim() && !/{{|}}|<w:(?:drawing|pict|fldChar|instrText|hyperlink|sdt|del|ins|tab|br)\b/.test(token);
    return visit(token, id, text, editable);
  });
}
export function templateClauses(file: Uint8Array): Clause[] {
  const xml = unzipSync(file)['word/document.xml'];
  if (!xml) throw new Error('Не удалось прочитать текст шаблона договора');
  const clauses: Clause[] = [];
  walk(strFromU8(xml), (paragraph, id, text, editable) => { if (editable) clauses.push({ id, text }); return paragraph; });
  return clauses;
}
export function validateClauseEdits(file: Uint8Array, edits: ClauseEdits): void {
  clauseEditsSchema.parse(edits);
  const allowed = new Set(templateClauses(file).map(clause => clause.id));
  if (Object.keys(edits).some(id => !allowed.has(id))) throw new Error('Можно менять только текст доступных пунктов. Реквизиты и услуги меняются через карточку договора.');
}
/** Keep the unchanged prefix/suffix in their original Word runs; new text inherits the
 * formatting at the insertion point. No HTML from the browser enters the Word XML. */
function replaceText(paragraph: string, original: string, next: string): string {
  let prefix = 0; while (prefix < original.length && prefix < next.length && original[prefix] === next[prefix]) prefix++;
  let suffix = 0; while (suffix < original.length - prefix && suffix < next.length - prefix && original[original.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const end = original.length - suffix; const insert = next.slice(prefix, next.length - suffix);
  let offset = 0; let inserted = false;
  return paragraph.replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g, (_node, encoded: string) => {
    const text = decode(encoded); const start = offset; offset += text.length;
    let result = text.slice(0, Math.max(0, Math.min(text.length, prefix - start)));
    if (!inserted && prefix <= offset) { result += insert; inserted = true; }
    result += text.slice(Math.max(0, Math.min(text.length, end - start)));
    return `<w:t xml:space="preserve">${escape(result)}</w:t>`;
  });
}
export function applyClauseEditsXml(xml: string, edits: ClauseEdits, annotate = false): string {
  return walk(xml, (paragraph, id, text, editable) => {
    if (!editable) return paragraph;
    const next = edits[id];
    const changed = next === undefined || next === text ? paragraph : replaceText(paragraph, text, next);
    return annotate ? changed.replace(/^<w:p\b/, `<w:p data-crm-clause="${id}"`) : changed;
  });
}
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { applyClauseEditsXml, clauseEditsSchema, storedClauseEdits, templateClauses, validateClauseEdits } from '@/lib/contract-text';
import { fillDocx } from '@/lib/docx-template';

const p = (text: string) => `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r></w:p>`;
const body = `<w:document><w:body>${p('Договор № {{contract.number}}')}${p('1.1. Срок обучения составляет десять дней.')}${p('1.2. Оплата {{contract.payment_terms}}')}<w:tbl><w:tr><w:tc>${p('2.1. Услуга')}</w:tc></w:tr></w:tbl>${p('2.1. Ответственность сторон.')}<w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Автоматическая нумерация</w:t></w:r></w:p></w:body></w:document>`;
const file = zipSync({ 'word/document.xml': strToU8(body) });
describe('individual contract clause edits', () => {
  it('offers only numbered body clauses, never substituted data or table cells', () => {
    expect(templateClauses(file).map(clause => clause.id)).toEqual(['p1', 'p4', 'p5']);
    expect(() => validateClauseEdits(file, { p0: 'Другой номер' })).toThrow('Можно менять только');
    expect(() => validateClauseEdits(file, { p2: 'Другая оплата' })).toThrow('Можно менять только');
    expect(() => validateClauseEdits(file, { p3: 'Другая услуга' })).toThrow('Можно менять только');
  });
  it('includes saved clause text in Word without changing template, data or table', () => {
    const edited = fillDocx(file, { 'contract.number': '7-2026/УЦ', 'contract.payment_terms': '100% предоплата' }, [], [], { edits: { p1: '1.1. Срок обучения составляет двадцать дней.' } });
    const xml = strFromU8(unzipSync(edited)['word/document.xml']!);
    expect(xml).toContain('двадцать'); expect(xml).toContain('7-2026/УЦ'); expect(xml).toContain('100% предоплата'); expect(xml).toContain('2.1. Услуга');
    expect(xml).not.toContain('data-crm-clause'); expect(strFromU8(unzipSync(file)['word/document.xml']!)).toBe(body);
  });
  it('keeps run formatting and escapes plain text rather than accepting XML', () => {
    const xml = `<w:document>${p('1.1. Первый ')}<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>2.1. Начало </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>конец.</w:t></w:r></w:p></w:document>`;
    const result = applyClauseEditsXml(xml, { p1: '2.1. Начало & <новое> конец.' }, true);
    expect(result).toContain('data-crm-clause="p1"'); expect(result).toContain('&amp; &lt;новое&gt;'); expect(result).toContain('<w:i/>'); expect(result).toContain('конец.');
  });
  it('supports clearing a clause and inserting at the end', () => {
    expect(applyClauseEditsXml(p('1.1. Текст'), { p0: '' })).not.toContain('1.1. Текст');
    expect(applyClauseEditsXml(p('1.1. Текст'), { p0: '1.1. Текст дополнен' })).toContain('Текст дополнен');
  });
  it('binds edits to template identity and version, never silently applying them to another template', () => {
    const id = '11111111-1111-4111-8111-111111111111'; const value = { templateId: id, templateVersion: 1, edits: { p1: 'Правка' } };
    expect(storedClauseEdits(value, id, 1).stale).toBe(false);
    expect(storedClauseEdits(value, id, 2).stale).toBe(true);
    expect(storedClauseEdits(value, '22222222-2222-4222-8222-222222222222', 1).stale).toBe(true);
    expect(storedClauseEdits({}, id, 1).edits).toEqual({});
  });
  it('refuses template variables, control characters and oversized edits', () => {
    expect(clauseEditsSchema.safeParse({ p1: '{{contract.number}}' }).success).toBe(false);
    expect(clauseEditsSchema.safeParse({ p1: 'Строка\nстрока' }).success).toBe(false);
    expect(clauseEditsSchema.safeParse({ p1: 'x'.repeat(12001) }).success).toBe(false);
  });
});
import { describe, expect, it } from 'vitest';
import { canAccess, directoryValues, directoryValueByBehavior, duplicateClients, isOverdue, proposalTotal, lineSchema } from '@/lib/crm-rules';
describe('CRM rules', () => {
  it('calculates each position by listeners and price, not hours', () => { expect(proposalTotal([{ quantity: 12, price: 2500 }, { quantity: 3, price: 1500 }])).toBe(34500); });
  it('managers only access owned records', () => { expect(canAccess('other', 'me', 'manager')).toBe(false); expect(canAccess('me', 'me', 'manager')).toBe(true); });
  it('leaders access all employee records', () => { expect(canAccess('other', 'me', 'leader')).toBe(true); });
  it('admins access all employee records', () => { expect(canAccess('other', 'me', 'admin')).toBe(true); });
  it('completed tasks are not overdue', () => { expect(isOverdue({ due_date: '2026-12-03', status: 'Выполнена' }, '2026-12-04')).toBe(false); expect(isOverdue({ due_date: '2026-12-03', status: 'В работе' }, '2026-12-04')).toBe(true); });
  it('uses directory order for select options', () => { const entries = [{ id: '1', kind: 'client_source', value: 'Рекомендация', position: 30, behavior: null }, { id: '2', kind: 'client_source', value: 'Сайт', position: 10, behavior: null }, { id: '3', kind: 'client_status', value: 'Новый', position: 10, behavior: null }]; expect(directoryValues(entries, 'client_source')).toEqual(['Сайт', 'Рекомендация']); });
  it('keeps a renamed completed status out of overdue tasks', () => { const entries = [{ id: '1', kind: 'task_status', value: 'Готово', position: 30, behavior: 'completed' }]; const completed = directoryValueByBehavior(entries, 'task_status', 'completed', 'Выполнена'); expect(completed).toBe('Готово'); expect(isOverdue({ due_date: '2026-12-03', status: 'Готово' }, '2026-12-04', completed)).toBe(false); });
  it('warns about matching normalized phone or email', () => { const clients = [{ phone: '+7 (999) 123-45-67', email: 'info@example.ru' }]; expect(duplicateClients(clients, '+79991234567', '')).toHaveLength(1); expect(duplicateClients(clients, '', 'INFO@example.ru')).toHaveLength(1); expect(duplicateClients(clients, '', '')).toHaveLength(0); });
  it('requires a program and at least one listener', () => { expect(lineSchema.safeParse({ name: 'Охрана труда', hours: 16, quantity: 0, price: 2500 }).success).toBe(false); });
});import { friendlyError, roleNames } from '@/lib/crm-rules';
describe('access and error rules', () => {
  it('has exactly three roles', () => { expect(roleNames).toEqual({ admin: 'Администратор', leader: 'Руководитель', manager: 'Менеджер' }); });
  it('explains a denied direct request instead of leaking database text', () => { expect(friendlyError({ message: 'new row violates row-level security policy for table "clients"', code: '42501' })).toBe('Недостаточно прав для этого действия'); });
  it('keeps the rule text raised by the database', () => { expect(friendlyError({ message: 'Нельзя изменить собственную роль', code: 'P0001' })).toBe('Нельзя изменить собственную роль'); });
  it('never shows technical English text to the employee', () => { expect(friendlyError({ message: 'TypeError: Failed to fetch' })).toBe('Не удалось сохранить данные. Повторите попытку.'); });
});

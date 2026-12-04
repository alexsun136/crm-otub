import { describe, expect, it } from 'vitest';
import { canAccess, duplicateClients, isOverdue, proposalTotal, lineSchema } from '@/lib/crm-rules';
describe('CRM rules', () => {
  it('calculates each position by listeners and price, not hours', () => { expect(proposalTotal([{ quantity: 12, price: 2500 }, { quantity: 3, price: 1500 }])).toBe(34500); });
  it('managers only access owned records', () => { expect(canAccess('other', 'me', 'manager')).toBe(false); expect(canAccess('me', 'me', 'manager')).toBe(true); });
  it('leaders access all employee records', () => { expect(canAccess('other', 'me', 'leader')).toBe(true); });
  it('admins access all employee records', () => { expect(canAccess('other', 'me', 'admin')).toBe(true); });
  it('completed tasks are not overdue', () => { expect(isOverdue({ due_date: '2026-12-03', status: 'Выполнена' }, '2026-12-04')).toBe(false); expect(isOverdue({ due_date: '2026-12-03', status: 'В работе' }, '2026-12-04')).toBe(true); });
  it('warns about matching normalized phone or email', () => { const clients = [{ phone: '+7 (999) 123-45-67', email: 'info@example.ru' }]; expect(duplicateClients(clients, '+79991234567', '')).toHaveLength(1); expect(duplicateClients(clients, '', 'INFO@example.ru')).toHaveLength(1); expect(duplicateClients(clients, '', '')).toHaveLength(0); });
  it('requires a program and at least one listener', () => { expect(lineSchema.safeParse({ name: 'Охрана труда', hours: 16, quantity: 0, price: 2500 }).success).toBe(false); });
});
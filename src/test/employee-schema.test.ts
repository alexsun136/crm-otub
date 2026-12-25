import { describe, expect, it } from 'vitest';
import { employeeRoles, employeeSchema } from '@/lib/crm.functions';

const base = { name: 'Анна Петрова', email: 'anna@example.com', job_title: 'Менеджер', role: 'manager', origin: 'https://crm.example.com' };

describe('карточка сотрудника', () => {
  it('lists accountant and methodist among assignable roles', () => {
    expect(employeeRoles).toEqual(['manager', 'accountant', 'methodist', 'leader', 'admin']);
    expect(employeeSchema.safeParse({ ...base, role: 'accountant' }).success).toBe(true);
    expect(employeeSchema.safeParse({ ...base, role: 'methodist' }).success).toBe(true);
  });

  it('keeps the new fields optional and empty by default', () => {
    const parsed = employeeSchema.parse(base);
    expect(parsed).toMatchObject({ phone: '', extension: '', birth_date: '', hired_at: '' });
  });

  it('takes phone, extension and both dates', () => {
    const parsed = employeeSchema.parse({ ...base, phone: '+7 (495) 123-45-67', extension: ' 214 ', birth_date: '1990-05-17', hired_at: '2024-09-01' });
    expect(parsed).toMatchObject({ phone: '+7 (495) 123-45-67', extension: '214', birth_date: '1990-05-17', hired_at: '2024-09-01' });
  });

  it('refuses a birth date later than the hire date', () => {
    const result = employeeSchema.safeParse({ ...base, birth_date: '2025-01-01', hired_at: '2024-01-01' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Дата рождения не может быть позже даты приёма на работу');
  });

  it('accepts only the calendar format the form sends', () => {
    expect(employeeSchema.safeParse({ ...base, birth_date: '17.05.1990' }).success).toBe(false);
    expect(employeeSchema.safeParse({ ...base, hired_at: '2024-13-01' }).success).toBe(false);
  });

  it('limits the extension to twenty characters', () => {
    expect(employeeSchema.safeParse({ ...base, extension: '1'.repeat(20) }).success).toBe(true);
    expect(employeeSchema.safeParse({ ...base, extension: '1'.repeat(21) }).success).toBe(false);
  });

  it('still rejects an unknown role', () => {
    expect(employeeSchema.safeParse({ ...base, role: 'бухгалтер' }).success).toBe(false);
  });
});

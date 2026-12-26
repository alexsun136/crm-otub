import { describe, expect, it } from 'vitest';
import { canAccess, isInvoiceFile, managesContractFiles, managesInvoices } from '@/lib/crm-rules';

// Права совпадают с политиками RLS (deploy/migrations/2026-12-26_contract_access_roles.sql)
// и с проверками серверных функций: интерфейс лишь прячет то, что база всё равно запретит.
describe('счета договора', () => {
  it('ведёт только бухгалтер и администратор', () => {
    expect(managesInvoices('accountant')).toBe(true);
    expect(managesInvoices('admin')).toBe(true);
    expect(managesInvoices('manager')).toBe(false);
    expect(managesInvoices('leader')).toBe(false);
    expect(managesInvoices('methodist')).toBe(false);
    expect(managesInvoices(undefined)).toBe(false);
  });
});

describe('файлы договора кроме счетов', () => {
  it('загружает владелец договора при любой роли', () => {
    expect(managesContractFiles('owner', 'owner', 'manager')).toBe(true);
    expect(managesContractFiles('owner', 'owner', 'methodist')).toBe(true);
    expect(managesContractFiles('owner', 'owner', 'accountant')).toBe(true);
  });
  it('администратор загружает в любой договор', () => {
    expect(managesContractFiles('other', 'me', 'admin')).toBe(true);
  });
  it('руководитель загружает файлы в любой договор', () => {
    expect(managesContractFiles('other', 'me', 'leader')).toBe(true);
  });
  it('бухгалтер и менеджер чужие файлы не загружают', () => {
    expect(managesContractFiles('other', 'me', 'accountant')).toBe(false);
    expect(managesContractFiles('other', 'me', 'manager')).toBe(false);
  });
  it('без пользователя или владельца доступа нет (кроме администратора)', () => {
    expect(managesContractFiles(null, 'me', 'manager')).toBe(false);
    expect(managesContractFiles('owner', null, 'manager')).toBe(false);
    expect(managesContractFiles(null, null, undefined)).toBe(false);
    expect(managesContractFiles(null, null, 'admin')).toBe(true);
  });
});

describe('признак файла счёта', () => {
  it('ссылка на счёт делает файл счётным при любом виде', () => {
    expect(isInvoiceFile({ invoice_id: 'a', kind: 'scan' })).toBe(true);
    expect(isInvoiceFile({ invoice_id: 'a', kind: 'other' })).toBe(true);
  });
  it('вид invoice закрывает файл и без ссылки на счёт', () => {
    expect(isInvoiceFile({ invoice_id: null, kind: 'invoice' })).toBe(true);
  });
  it('прочие файлы не счётные', () => {
    expect(isInvoiceFile({ invoice_id: null, kind: 'scan' })).toBe(false);
    expect(isInvoiceFile({ invoice_id: null, kind: 'act' })).toBe(false);
    expect(isInvoiceFile({ invoice_id: null, kind: 'edited' })).toBe(false);
    expect(isInvoiceFile({ invoice_id: null, kind: 'purchase' })).toBe(false);
    expect(isInvoiceFile({ invoice_id: null, kind: 'other' })).toBe(false);
  });
});

describe('правка договора и допсоглашений', () => {
  it('владелец, руководитель и администратор меняют; бухгалтер и методист — только своё', () => {
    expect(canAccess('me', 'me', 'manager')).toBe(true);
    expect(canAccess('other', 'me', 'leader')).toBe(true);
    expect(canAccess('other', 'me', 'admin')).toBe(true);
    expect(canAccess('other', 'me', 'accountant')).toBe(false);
    expect(canAccess('other', 'me', 'methodist')).toBe(false);
    expect(canAccess('me', 'me', 'accountant')).toBe(true);
  });
});

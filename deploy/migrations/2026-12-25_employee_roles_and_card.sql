-- ============================================================
--  Роли «Бухгалтер» и «Методист» + поля карточки сотрудника.
--  Новые роли пока без прав: все проверки доступа смотрят на
--  admin/leader, поэтому бухгалтер и методист работают как менеджеры.
--  Запускать в Supabase → SQL Editor → Run.
-- ============================================================

alter type public.app_role add value if not exists 'accountant';
alter type public.app_role add value if not exists 'methodist';

alter table public.employees
  add column if not exists birth_date date,
  add column if not exists hired_at date,
  add column if not exists extension text not null default ''
    check (length(extension) <= 20);

-- Сотрудник не может родиться позже, чем принят на работу: проверка держит карточку непротиворечивой.
alter table public.employees
  drop constraint if exists employees_birth_before_hire;
alter table public.employees
  add constraint employees_birth_before_hire check (
    birth_date is null or hired_at is null or birth_date <= hired_at
  );

-- Проверка результата. Значения enum читаем из каталога: использовать новые метки
-- в той же транзакции, где они добавлены, PostgreSQL не разрешает.
select e.enumlabel as role
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role'
 order by e.enumsortorder;
select column_name, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'employees'
   and column_name in ('birth_date', 'hired_at', 'extension')
 order by column_name;

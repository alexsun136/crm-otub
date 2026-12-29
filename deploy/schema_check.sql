-- ============================================================
--  Проверка: применены ли все миграции deploy/migrations/ (по 2026-12-29).
--  Только чтение — можно запускать на боевом проекте:
--    Supabase → SQL Editor → New query → вставить целиком → Run.
--  Результат: одна строка «все проверки пройдены (N)» — всё на месте;
--  иначе — список отсутствующих объектов.
-- ============================================================
with checks(name, ok) as (
  values
    ('таблица public.requests',
     to_regclass('public.requests') is not null),
    ('таблица public.request_services',
     to_regclass('public.request_services') is not null),
    ('колонка documents.payment_mode',
     exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'documents' and column_name = 'payment_mode')),
    ('колонка contract_addenda.items',
     exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'contract_addenda' and column_name = 'items')),
    ('колонка contract_addenda.signed_at',
     exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'contract_addenda' and column_name = 'signed_at')),
    ('колонка contract_files.request_id',
     exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'contract_files' and column_name = 'request_id')),
    ('роль accountant в enum app_role',
     exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = 'app_role' and e.enumlabel = 'accountant')),
    ('роль methodist в enum app_role',
     exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = 'app_role' and e.enumlabel = 'methodist')),
    ('функция contract_positions(uuid)',
     to_regprocedure('public.contract_positions(uuid)') is not null),
    ('функция crm_request_position(uuid, uuid)',
     to_regprocedure('public.crm_request_position(uuid, uuid)') is not null),
    ('функция register_request(uuid, text, integer)',
     to_regprocedure('public.register_request(uuid, text, integer)') is not null),
    ('функция methodist_requests()',
     to_regprocedure('public.methodist_requests()') is not null),
    ('заявки: INSERT только draft/cancelled (миграция 2026-12-28)',
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'crm_request_fill'
                and p.prosrc like '%Новую заявку можно создать только черновиком%')),
    ('заявки: матрица переходов (миграция 2026-12-28)',
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'crm_request_fill'
                and p.prosrc like '%Нельзя перевести заявку из статуса%')),
    ('заявки: заморозка регистрационных полей (миграция 2026-12-28)',
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'crm_request_fill'
                and p.prosrc like '%Регистрационные данные заявки меняет только регистрация%')),
    ('триггер request_fill на public.requests',
     exists (select 1 from pg_trigger
              where tgname = 'request_fill' and tgrelid = to_regclass('public.requests') and not tgisinternal)),
    ('триггер request_service_fill на public.request_services',
     exists (select 1 from pg_trigger
              where tgname = 'request_service_fill'
                and tgrelid = to_regclass('public.request_services') and not tgisinternal)),
    ('триггер request_recalc на public.request_services',
     exists (select 1 from pg_trigger
              where tgname = 'request_recalc'
                and tgrelid = to_regclass('public.request_services') and not tgisinternal)),
    ('RLS-политика requests_read',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_read')),
    ('RLS-политика requests_insert',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_insert')),
    ('RLS-политика requests_update',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_update')),
    ('RLS-политика requests_delete',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_delete')),
    ('RLS-политика request_services_write',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'request_services' and policyname = 'request_services_write')),
    ('RLS: бухгалтер читает договоры (documents_read)',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'documents' and policyname = 'documents_read'
                and coalesce(qual, '') like '%accountant%')),
    ('RLS: бухгалтер ведёт счета (contract_invoices_insert)',
     exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'contract_invoices'
                and policyname = 'contract_invoices_insert'
                and coalesce(with_check, '') like '%accountant%')),
    ('RLS: restrictive-политики активных сотрудников (*_active_staff)',
     (select count(*) >= 25 from pg_policies
       where schemaname = 'public' and permissive = 'RESTRICTIVE' and policyname like '%\_active\_staff')),
    ('функция crm_list_clients(text, text, uuid, integer, integer) — SECURITY INVOKER (этап 2.2)',
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public'
                and p.oid = to_regprocedure('public.crm_list_clients(text, text, uuid, integer, integer)')
                and not p.prosecdef)),
    ('функция crm_list_match(text, text) (этап 2.2)',
     to_regprocedure('public.crm_list_match(text, text)') is not null),
    ('функция crm_list_documents(text, text, text, text, integer, integer) — SECURITY INVOKER (этап 2.2)',
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public'
                and p.oid = to_regprocedure('public.crm_list_documents(text, text, text, text, integer, integer)')
                and not p.prosecdef)))
select name, 'НЕТ — миграция не применена' as action
  from checks
 where not ok
union all
select 'все проверки пройдены (' || count(*) || ')', ''
  from checks
 having bool_and(ok);

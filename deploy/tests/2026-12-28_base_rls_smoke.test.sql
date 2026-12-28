-- ============================================================
--  Базовый SQL-тест схемы: RLS, роли, доступ к данным.
--  (смоук-набор для deploy/supabase_setup.sql; расширять по мере надобности)
--
--  Что проверяем:
--   1. RLS включён на всех таблицах public, у всех есть политики.
--   2. anon не читает и не создаёт рабочие данные (доступ только к app_settings).
--   3. Менеджер видит и правит только своё; чужого ответственного назначить нельзя.
--   4. Неактивный сотрудник (active = false) не видит ничего.
--   5. Бухгалтер читает клиентов/документы, но не меняет и не удаляет.
--   6. Повысить себе роль (user_roles) через API нельзя.
--   7. contract_positions() возвращает позиции договора (после исправления 42702).
--
--  Запуск:
--    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-28_base_rls_smoke.test.sql
--    или целиком вставить в Supabase → SQL Editor → Run (на тестовом проекте).
--  Скрипт идёт в одной транзакции и заканчивается ROLLBACK — данные не остаются.
--  Нужна схема из deploy/supabase_setup.sql. В ней есть демо-данные (clients, deals,
--  tasks, documents, employees с demo = true), поэтому проверки считают не-демо строки.
-- ============================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Помощники для проверок (живут до ROLLBACK) и ключи фикстур.
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.expect_error_any(p_sql text, p_label text) RETURNS void
LANGUAGE plpgsql AS $f$
DECLARE err text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    err := SQLERRM;
  END;
  IF err IS NULL THEN
    RAISE EXCEPTION 'ПРОВАЛ: запрос должен был упасть, но прошёл: %', p_sql;
  END IF;
  RAISE NOTICE 'ок: запрос отклонён (% — %)', p_label, err;
END $f$;

CREATE FUNCTION pg_temp.expect_error(p_sql text, p_message text) RETURNS void
LANGUAGE plpgsql AS $f$
DECLARE err text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    err := SQLERRM;
  END;
  IF err IS NULL THEN
    RAISE EXCEPTION 'ПРОВАЛ: ожидалась ошибка «%», а запрос прошёл: %', p_message, p_sql;
  END IF;
  IF position(p_message IN err) = 0 THEN
    RAISE EXCEPTION 'ПРОВАЛ: ожидалась ошибка «%», пришла «%» из запроса: %', p_message, err, p_sql;
  END IF;
  RAISE NOTICE 'ок: ошибка «%»', p_message;
END $f$;

CREATE FUNCTION pg_temp.expect_ok(p_sql text, p_label text) RETURNS void
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RAISE NOTICE 'ок: %', p_label;
END $f$;

CREATE FUNCTION pg_temp.expect_rows(p_sql text, p_expected integer, p_label text) RETURNS void
LANGUAGE plpgsql AS $f$
DECLARE n integer;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> p_expected THEN
    RAISE EXCEPTION 'ПРОВАЛ: % — затронуто строк %, ожидалось %', p_label, n, p_expected;
  END IF;
  RAISE NOTICE 'ок: % (строк: %)', p_label, n;
END $f$;

CREATE FUNCTION pg_temp.assert_true(p_cond boolean, p_label text) RETURNS void
LANGUAGE plpgsql AS $f$
BEGIN
  IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'ПРОВАЛ: %', p_label; END IF;
  RAISE NOTICE 'ок: %', p_label;
END $f$;

-- ---------------------------------------------------------------------------
-- 1. Структура: RLS и политики.
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity),
  'RLS включён на всех таблицах public');

SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname)
      AND c.relname NOT IN ('document_counters', 'contract_counters')),
  'у каждой таблицы с RLS есть политики (кроме служебных счётчиков)');

-- ---------------------------------------------------------------------------
-- 2. Фикстуры: два менеджера и бухгалтер. Триггер auth.users создаёт
--    профиль, роль manager и сотрудника.
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'manager1@test.local'),
  ('a0000000-0000-4000-8000-000000000002', 'manager2@test.local'),
  ('a0000000-0000-4000-8000-000000000003', 'accountant@test.local');

UPDATE public.user_roles SET role = 'accountant' WHERE user_id = 'a0000000-0000-4000-8000-000000000003';

-- id сотрудника менеджера 2: менеджер 1 его не видит (RLS), поэтому передаём через настройку.
SELECT set_config('test.emp_manager2',
  (SELECT id::text FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000002'), true);

-- ---------------------------------------------------------------------------
-- 3. anon: ничего не видит и не создаёт.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('request.jwt.claim.sub', '', true);

SELECT pg_temp.expect_error_any($q$
  SELECT count(*) FROM public.clients
$q$, 'anon не может читать клиентов');
SELECT pg_temp.expect_error_any($q$
  SELECT count(*) FROM public.documents
$q$, 'anon не может читать документы');
SELECT pg_temp.expect_ok($q$
  SELECT count(*) FROM public.app_settings
$q$, 'anon читает только app_settings');

SELECT pg_temp.expect_error_any($q$
  INSERT INTO public.clients (employee_id, name)
  VALUES ('a0000000-0000-4000-8000-000000000001', 'Взлом')
$q$, 'anon не может создать клиента');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 4. Менеджер 1: создаёт своё, чужое не трогает.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.clients (id, employee_id, name)
  VALUES ('c0000000-0000-4000-8000-000000000001',
          (SELECT id FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
          'ООО «Клиент М1»')
$q$, 'менеджер создал клиента');

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.documents (id, employee_id, client_id, kind, status, contract_type, payment_mode, items)
  VALUES ('d0000000-0000-4000-8000-000000000001',
          (SELECT id FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
          'c0000000-0000-4000-8000-000000000001',
          'Договор', 'Подписан', 'С фиксированной стоимостью', 'prepay',
          jsonb_build_array(
            jsonb_build_object('item_id', 'e0000000-0000-4000-8000-000000000001', 'name', 'Программа А',
                               'hours', 16, 'quantity', 10, 'price', 5000, 'unit', 'Человек', 'currency', 'Рубль'),
            jsonb_build_object('item_id', 'e0000000-0000-4000-8000-000000000002', 'name', 'Услуга Б',
                               'hours', 0, 'quantity', 5, 'price', 1000, 'unit', 'Штука', 'currency', 'Рубль')
          ))
$q$, 'менеджер создал договор');

SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.clients WHERE NOT demo), 'менеджер видит своего клиента');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.documents WHERE NOT demo), 'менеджер видит свой договор');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.profiles), 'менеджер видит только свой профиль');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.employees WHERE NOT demo), 'менеджер видит только своего сотрудника');

SELECT pg_temp.expect_error($q$
  INSERT INTO public.clients (employee_id, name)
  VALUES (current_setting('test.emp_manager2')::uuid, 'Чужой')
$q$, 'Менеджер может назначить ответственным только себя');

SELECT pg_temp.expect_rows($q$
  UPDATE public.clients SET comment = 'звонок' WHERE id = 'c0000000-0000-4000-8000-000000000001'
$q$, 1, 'менеджер правит своего клиента');

SELECT pg_temp.assert_true(
  (SELECT count(*) = 2 FROM public.contract_positions('d0000000-0000-4000-8000-000000000001')),
  'contract_positions() возвращает две позиции договора');

-- ---------------------------------------------------------------------------
-- 5. Менеджер 2: чужое не видит и не меняет.
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);

SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.clients WHERE NOT demo), 'менеджер 2 не видит клиента менеджера 1');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.documents WHERE NOT demo), 'менеджер 2 не видит договор менеджера 1');
SELECT pg_temp.expect_rows($q$
  UPDATE public.clients SET comment = 'чужое' WHERE id = 'c0000000-0000-4000-8000-000000000001'
$q$, 0, 'менеджер 2 не может править чужого клиента');
SELECT pg_temp.expect_rows($q$
  DELETE FROM public.documents WHERE id = 'd0000000-0000-4000-8000-000000000001'
$q$, 0, 'менеджер 2 не может удалить чужой договор');

-- ---------------------------------------------------------------------------
-- 6. Повышение роли через API запрещено.
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.expect_error_any($q$
  INSERT INTO public.user_roles (user_id, role)
  VALUES ('a0000000-0000-4000-8000-000000000001', 'admin')
$q$, 'нельзя добавить себе роль');

SELECT pg_temp.expect_rows($q$
  UPDATE public.user_roles SET role = 'admin' WHERE user_id = 'a0000000-0000-4000-8000-000000000001'
$q$, 0, 'нельзя сменить свою роль');

SELECT pg_temp.assert_true(
  (SELECT role = 'manager' FROM public.user_roles WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
  'роль менеджера осталась manager');

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 7. Неактивный сотрудник ничего не видит (restrictive-политики *_active_staff).
-- ---------------------------------------------------------------------------
UPDATE public.employees SET active = false WHERE user_id = 'a0000000-0000-4000-8000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.assert_true((SELECT NOT public.crm_is_active()), 'crm_is_active() = false у заблокированного');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.clients), 'неактивный менеджер не видит даже своего клиента');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.documents), 'неактивный менеджер не видит даже своего договора');

RESET ROLE;
UPDATE public.employees SET active = true WHERE user_id = 'a0000000-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------------------
-- 8. Бухгалтер: читает клиентов и договоры, но не меняет и не создаёт.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000003', true);

SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.clients WHERE NOT demo), 'бухгалтер видит клиента менеджера');
SELECT pg_temp.assert_true(
  (SELECT count(*) = 1 FROM public.documents WHERE NOT demo), 'бухгалтер видит договор менеджера');
SELECT pg_temp.expect_rows($q$
  UPDATE public.clients SET comment = 'правка' WHERE id = 'c0000000-0000-4000-8000-000000000001'
$q$, 0, 'бухгалтер не может править клиента');
SELECT pg_temp.expect_rows($q$
  DELETE FROM public.documents WHERE id = 'd0000000-0000-4000-8000-000000000001'
$q$, 0, 'бухгалтер не может удалить договор');

RESET ROLE;
ROLLBACK;  -- данные теста не остаются в базе

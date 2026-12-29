-- ============================================================
--  SQL-тест RPC crm_list_clients / crm_list_match (2026-12-29_list_clients.sql).
--
--  Что проверяем:
--   1. RLS: менеджер видит только своих контрагентов (+ демо), чужой не попадает
--      в выдачу; total равен числу видимых строк (RLS применяется и к total).
--   2. anon не может вызвать crm_list_clients (нет EXECUTE).
--   3. Поиск: название, короткое название, ИНН, почта, телефоны; без учёта
--      регистра; больше 3 цифр в запросе — сравнение по одним цифрам.
--   4. Поиск идёт по основному контактному лицу (main_contact): primary, иначе
--      первое «Действует»; прочие контакты не участвуют.
--   5. Спецсимволы LIKE (% и _) сравниваются буквально (используется position()).
--   6. Фильтры: статус, сотрудник, статус + поиск.
--   7. Пагинация: limit/offset, стабильный порядок (updated_at desc, id),
--      total одинаков на страницах, offset за пределами выдачи — пусто.
--   8. main_contact: primary (даже «Уволен») важнее «Действует»; без primary
--      выбирается «Действует», а не «Уволен»; нет подходящих — NULL.
--   9. Заблокированный сотрудник (active = false) получает пустой список.
--
--  Запуск:
--    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-29_list_clients.test.sql
--    или целиком вставить в Supabase → SQL Editor → Run (на тестовом проекте).
--  Скрипт идёт в одной транзакции и заканчивается ROLLBACK — данные не остаются.
--  Нужна схема из deploy/supabase_setup.sql (в ней есть демо-контрагенты, поэтому
--  проверки считают не-демо строки и сравнивают с шестью демо).
-- ============================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Помощники для проверок (живут до ROLLBACK).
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

CREATE FUNCTION pg_temp.assert_true(p_cond boolean, p_label text) RETURNS void
LANGUAGE plpgsql AS $f$
BEGIN
  IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'ПРОВАЛ: %', p_label; END IF;
  RAISE NOTICE 'ок: %', p_label;
END $f$;

-- ---------------------------------------------------------------------------
-- 1. Фикстуры: два менеджера, их контрагенты и контакты.
--    Триггер auth.users создаёт профиль, роль manager и сотрудника.
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'manager1@test.local'),
  ('a0000000-0000-4000-8000-000000000002', 'manager2@test.local');

SELECT set_config('test.emp_manager1',
  (SELECT id::text FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'), true);
SELECT set_config('test.emp_manager2',
  (SELECT id::text FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000002'), true);

-- Контрагенты менеджера 1 (c1, c2, c3) и чужой контрагент менеджера 2 (c4).
INSERT INTO public.clients (id, employee_id, name, short_name, inn, email, phones, status) VALUES
  ('c1000000-0000-4000-8000-000000000001', current_setting('test.emp_manager1')::uuid,
   'ООО «Ромашка Плюс»', 'РМШ', '7701234567', 'sales@romashka.ru',
   ARRAY['+7 (495) 111-22-33', '+7 (916) 555-66-77'], 'В работе'),
  ('c1000000-0000-4000-8000-000000000002', current_setting('test.emp_manager1')::uuid,
   'ИП Иванов Иван', 'ИП Иванов', '771234567890', 'ivanov@example.com',
   ARRAY['+7 (903) 000-11-22'], 'Активный'),
  ('c1000000-0000-4000-8000-000000000003', current_setting('test.emp_manager1')::uuid,
   'ООО «Спец%Тест_1»', 'Спец', '', 'spec@test.ru',
   ARRAY['+7 (499) 123-45-67'], 'Новый'),
  ('c2000000-0000-4000-8000-000000000001', current_setting('test.emp_manager2')::uuid,
   'ООО «Чужой клиент»', 'Чужой', '', '', '{}', 'Активный');

-- Контакты (триггер contacts_link сам создаёт связь client_contacts).
-- c1: Петров (Действует) и Сидоров (primary, при этом «Уволен») — основным должен стать Сидоров.
INSERT INTO public.contacts (id, client_id, name, phones, emails) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
   'Петров Пётр', ARRAY['+7 (495) 999-01-01'], ARRAY['petrov@romashka.ru']),
  ('f1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001',
   'Сидоров Семён', ARRAY['+7 (495) 999-02-02'], ARRAY['sidorov@romashka.ru']);
UPDATE public.client_contacts SET is_primary = true, status = 'Уволен'
 WHERE contact_id = 'f1000000-0000-4000-8000-000000000002';

-- c2: Архипов («Уволен») и Дмитриев («Действует») — primary нет, основным должен стать Дмитриев.
INSERT INTO public.contacts (id, client_id, name, phones, emails) VALUES
  ('f1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000002',
   'Архипов Артём', ARRAY['+7 (911) 000-00-01'], ARRAY['arhipov@example.com']),
  ('f1000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000002',
   'Дмитриев Дмитрий', ARRAY['+7 (911) 000-00-02'], ARRAY['dmitriev@example.com']);
UPDATE public.client_contacts SET status = 'Уволен'
 WHERE contact_id = 'f1000000-0000-4000-8000-000000000003';

-- c3: единственный контакт «Уволен» и не primary — main_contact должен остаться NULL.
INSERT INTO public.contacts (id, client_id, name, phones, emails) VALUES
  ('f1000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000003',
   'Ушедший Ульяна', ARRAY['+7 (912) 000-00-03'], ARRAY['left@test.ru']);
UPDATE public.client_contacts SET status = 'Уволен'
 WHERE contact_id = 'f1000000-0000-4000-8000-000000000005';

-- ---------------------------------------------------------------------------
-- 2. anon: вызвать crm_list_clients нельзя (EXECUTE отозван).
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('request.jwt.claim.sub', '', true);

SELECT pg_temp.expect_error_any($q$
  SELECT count(*) FROM public.crm_list_clients()
$q$, 'anon не может вызвать crm_list_clients');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 3. Менеджер 1: RLS, total, поиск, фильтры, пагинация, основной контакт.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

-- 1) RLS: только свои не-демо контрагенты, чужой не виден.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 3 FROM public.crm_list_clients('', '', null, 100) WHERE NOT demo)
  AND NOT EXISTS (SELECT 1 FROM public.crm_list_clients('', '', null, 100)
                   WHERE id = 'c2000000-0000-4000-8000-000000000001'),
  'RLS: менеджер видит трёх своих и не видит чужого контрагента');

-- 2) total — все видимые строки (3 своих + 6 демо), а не размер страницы.
SELECT pg_temp.assert_true(
  (SELECT max(total) = 9 FROM public.crm_list_clients('', '', null, 100))
  AND (SELECT max(total) = 9 FROM public.crm_list_clients('', '', null, 2)),
  'total = число видимых строк (9) и не зависит от limit');

-- 3) Поиск по названию без учёта регистра.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('ромашк') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по названию без учёта регистра');

-- 4) Поиск по короткому названию.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('рмш') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по короткому названию');

-- 5) Поиск по ИНН.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('7701234567') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по ИНН');

-- 6) Поиск по почте контрагента.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('ivanov@example.com') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000002']::uuid[],
  'поиск по почте контрагента');

-- 7) Поиск по телефону подстрокой (в запросе 3 цифры — цифровой режим ещё не включён).
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('903') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000002']::uuid[],
  'поиск по телефону подстрокой');

-- 8) Больше 3 цифр: телефон с форматированием ищется по одним цифрам.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('0001122') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000002']::uuid[],
  'телефон ищется по цифрам без форматирования');

-- 9) То же для ИНН с разделителями.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('770-123-45-67') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'ИНН с разделителями ищется по цифрам');

-- 10) Поиск по имени основного контактного лица (у c1 основной — Сидоров).
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('сидоров') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по имени основного контактного лица');

-- 11) Поиск по телефону основного контактного лица (цифровой режим).
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('999-02-02') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по телефону основного контактного лица');

-- 12) Поиск по почте основного контактного лица.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('sidorov@') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'поиск по почте основного контактного лица');

-- 13) Не основной контакт в поиске не участвует (ни имя, ни телефон).
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM public.crm_list_clients('петров') WHERE NOT demo)
  AND NOT EXISTS (SELECT 1 FROM public.crm_list_clients('9990101') WHERE NOT demo),
  'не основной контакт в поиске не участвует');

-- 14) Спецсимволы % и _ сравниваются буквально.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('%') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000003']::uuid[]
  AND (SELECT array_agg(id) FROM public.crm_list_clients('Тест_1') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000003']::uuid[],
  'символы % и _ в поиске — буквальные');

-- 15) Фильтр по статусу.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('', 'Активный') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000002']::uuid[],
  'фильтр по статусу «Активный»');

-- 16) Фильтр по сотруднику: свой — три контрагента, чужой — пусто (RLS).
SELECT pg_temp.assert_true(
  (SELECT count(*) = 3 FROM public.crm_list_clients('', '', current_setting('test.emp_manager1')::uuid)
    WHERE NOT demo)
  AND (SELECT count(*) = 0 FROM public.crm_list_clients('', '', current_setting('test.emp_manager2')::uuid)
    WHERE NOT demo),
  'фильтр по сотруднику: свой — три, чужой — пусто');

-- 17) Фильтр по статусу и поиск вместе.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('ромашк', 'В работе') WHERE NOT demo)
  = ARRAY['c1000000-0000-4000-8000-000000000001']::uuid[],
  'фильтр по статусу и поиск вместе');

-- 18) Пагинация: limit 2 даёт две строки, total — все 9; offset за пределами — пусто.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 2 FROM public.crm_list_clients('', '', null, 2, 0))
  AND (SELECT count(*) = 0 FROM public.crm_list_clients('', '', null, 10, 100)),
  'limit/offset: страница по 2 и пустая страница за пределами выдачи');

-- 19) Стабильный порядок (updated_at desc, затем id): первые три строки — c1, c2, c3.
SELECT pg_temp.assert_true(
  (SELECT id FROM public.crm_list_clients('', '', null, 1, 0)) = 'c1000000-0000-4000-8000-000000000001'
  AND (SELECT id FROM public.crm_list_clients('', '', null, 1, 1)) = 'c1000000-0000-4000-8000-000000000002'
  AND (SELECT id FROM public.crm_list_clients('', '', null, 1, 2)) = 'c1000000-0000-4000-8000-000000000003',
  'стабильный порядок: offset 0/1/2 даёт c1/c2/c3');

-- 20) Страницы не пересекаются.
SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM public.crm_list_clients('', '', null, 2, 0) p1
    JOIN public.crm_list_clients('', '', null, 2, 2) p2 USING (id)),
  'страницы пагинации не пересекаются');

-- 21) Основной контакт: primary (даже «Уволен») важнее «Действует».
SELECT pg_temp.assert_true(
  (SELECT main_contact->>'name' FROM public.crm_list_clients('', '', null, 100)
    WHERE id = 'c1000000-0000-4000-8000-000000000001') = 'Сидоров Семён',
  'main_contact: primary «Уволен» важнее «Действует»');

-- 22) Без primary выбирается «Действует», а не «Уволен».
SELECT pg_temp.assert_true(
  (SELECT main_contact->>'name' FROM public.crm_list_clients('', '', null, 100)
    WHERE id = 'c1000000-0000-4000-8000-000000000002') = 'Дмитриев Дмитрий',
  'main_contact: без primary выбирается «Действует»');

-- 23) Только «Уволен» без primary — main_contact NULL.
SELECT pg_temp.assert_true(
  (SELECT main_contact IS NULL FROM public.crm_list_clients('', '', null, 100)
    WHERE id = 'c1000000-0000-4000-8000-000000000003'),
  'main_contact = NULL, если нет primary и «Действует»');

-- 24) main_contact содержит телефоны и почты контактного лица (массивы).
SELECT pg_temp.assert_true(
  (SELECT main_contact->'phones' = '["+7 (495) 999-02-02"]'::jsonb
      AND main_contact->'emails' = '["sidorov@romashka.ru"]'::jsonb
     FROM public.crm_list_clients('', '', null, 100)
    WHERE id = 'c1000000-0000-4000-8000-000000000001'),
  'main_contact несёт phones и emails основного контакта');

-- ---------------------------------------------------------------------------
-- 4. Менеджер 2: видит только своего контрагента, чужое — нет.
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);

-- 25) Менеджер 2 видит одного своего и не видит контрагентов менеджера 1.
SELECT pg_temp.assert_true(
  (SELECT array_agg(id) FROM public.crm_list_clients('', '', null, 100) WHERE NOT demo)
  = ARRAY['c2000000-0000-4000-8000-000000000001']::uuid[],
  'менеджер 2 видит только своего контрагента');

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 5. Заблокированный сотрудник: список пуст.
-- ---------------------------------------------------------------------------
UPDATE public.employees SET active = false WHERE user_id = 'a0000000-0000-4000-8000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

-- 26) Неактивный менеджер не видит ни одной строки (restrictive-политики).
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.crm_list_clients('', '', null, 100)),
  'заблокированный сотрудник получает пустой список');

RESET ROLE;
ROLLBACK;  -- данные теста не остаются в базе

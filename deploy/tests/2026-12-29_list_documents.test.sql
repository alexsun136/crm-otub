-- ============================================================
--  SQL-тест RPC crm_list_documents (2026-12-29_list_documents.sql).
--
--  Что проверяем:
--   1. anon не может вызвать crm_list_documents (нет EXECUTE).
--   2. RLS: менеджер видит свои документы и демо, чужой документ не попадает
--      в выдачу; total равен числу видимых строк (RLS применяется и к total).
--   3. Фильтры: раздел (domain), вид (kind), статус; статус + поиск.
--   4. Поиск: номер, контрагент (название и короткое название), контактное лицо;
--      без учёта регистра; больше 3 цифр в запросе — сравнение по одним цифрам;
--      `%` и `_` сравниваются буквально.
--   5. Порядок: КП и контракты — сначала самые свежие по created_at (номер не
--      главнее); договоры — по номеру: год, затем номер числом (10 раньше 9),
--      номера другой схемы и нераспознанные (демо) — в конце.
--   6. Строка doc несёт документ целиком и подписи списка: client_name,
--      client_short_name, contact_name, contact_position, proposal_number.
--   7. Пагинация: limit/offset, total одинаков на страницах, страницы не
--      пересекаются, offset за пределами выдачи — пусто.
--   8. Менеджер 2 видит только свой документ; заблокированный сотрудник —
--      пустой список.
--
--  Запуск:
--    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-29_list_documents.test.sql
--    или целиком вставить в Supabase → SQL Editor → Run (на тестовом проекте).
--  Скрипт идёт в одной транзакции и заканчивается ROLLBACK — данные не остаются.
--  Нужна схема из deploy/supabase_setup.sql (в ней три демо-документа).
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
-- 1. Фикстуры: два менеджера, их контрагенты, контакты и документы.
--    Триггер auth.users создаёт профиль, роль manager и сотрудника.
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'manager1@test.local'),
  ('a0000000-0000-4000-8000-000000000002', 'manager2@test.local');

SELECT set_config('test.emp_manager1',
  (SELECT id::text FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'), true);
SELECT set_config('test.emp_manager2',
  (SELECT id::text FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000002'), true);

-- Контрагенты менеджера 1 (c1, c2, c3 «Спец%Тест_1») и чужой контрагент менеджера 2 (c4).
INSERT INTO public.clients (id, employee_id, name, short_name, status) VALUES
  ('c1000000-0000-4000-8000-000000000001', current_setting('test.emp_manager1')::uuid,
   'ООО «Ромашка Плюс»', 'РМШ', 'В работе'),
  ('c1000000-0000-4000-8000-000000000002', current_setting('test.emp_manager1')::uuid,
   'ИП Иванов Иван', 'ИП Иванов', 'Активный'),
  ('c1000000-0000-4000-8000-000000000003', current_setting('test.emp_manager1')::uuid,
   'ООО «Спец%Тест_1»', 'Спец', 'Новый'),
  ('c2000000-0000-4000-8000-000000000001', current_setting('test.emp_manager2')::uuid,
   'ООО «Чужой клиент»', 'Чужой', 'Активный');

-- Контакты (триггер contacts_link сам создаёт связь client_contacts с должностью).
INSERT INTO public.contacts (id, client_id, name, position) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
   'Петров Пётр', 'Начальник отдела кадров'),
  ('f1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001',
   'Сидоров Семён', 'Инженер по охране труда'),
  ('f1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000002',
   'Архипов Артём', 'Директор');

-- ---------------------------------------------------------------------------
-- 2. Предложения менеджера 1 (нумерация КП — по дате, счётчик за год).
--    p1 КП-2026/0001, p2 КП-2026/0002, p3 КП-2026/0003 (training),
--    p4 КП-2026/0004 (safety), p5 КП-2026/0005 (training, c3 «Спец%Тест_1»).
--    created_at расставлен так, чтобы порядок по created_at отличался от
--    порядка по номеру: p3 (номер старше p1/p2) создан раньше них.
-- ---------------------------------------------------------------------------
INSERT INTO public.documents
  (id, employee_id, client_id, contact_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d1000000-0000-4000-8000-000000000001', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001',
   'Предложение', 'training', '2026-03-01', 'Отправлено клиенту',
   '[{"name":"Обучение по охране труда","hours":40,"quantity":2,"price":3000}]', false,
   '2026-12-01T10:00:00Z');

INSERT INTO public.documents
  (id, employee_id, client_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d1000000-0000-4000-8000-000000000002', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000002',
   'Предложение', 'training', '2026-04-01', 'Черновик',
   '[{"name":"Пожарная безопасность","hours":72,"quantity":1,"price":3500}]', false,
   '2026-12-05T10:00:00Z');

INSERT INTO public.documents
  (id, employee_id, client_id, contact_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d1000000-0000-4000-8000-000000000003', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002',
   'Предложение', 'training', '2026-05-01', 'Согласовано',
   '[{"name":"Первая помощь","hours":16,"quantity":3,"price":2000}]', false,
   '2026-11-15T10:00:00Z');

INSERT INTO public.documents
  (id, employee_id, client_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d1000000-0000-4000-8000-000000000004', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000001',
   'Предложение', 'safety', '2026-06-01', 'Черновик',
   '[{"name":"Специальная оценка условий труда","hours":16,"quantity":1,"price":3000}]', false,
   '2026-10-01T10:00:00Z');

INSERT INTO public.documents
  (id, employee_id, client_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d1000000-0000-4000-8000-000000000005', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000003',
   'Предложение', 'training', '2026-08-01', 'Черновик',
   '[{"name":"Электробезопасность","hours":24,"quantity":1,"price":2500}]', false,
   '2026-10-15T10:00:00Z');

-- Предложение менеджера 2 (КП-2026/0006) — менеджер 1 его видеть не должен.
INSERT INTO public.documents
  (id, employee_id, client_id, kind, domain, date, status, items, demo, created_at)
VALUES
  ('d2000000-0000-4000-8000-000000000001', current_setting('test.emp_manager2')::uuid,
   'c2000000-0000-4000-8000-000000000001',
   'Предложение', 'training', '2026-07-01', 'Черновик',
   '[{"name":"Обучение","hours":16,"quantity":1,"price":1000}]', false,
   '2026-12-02T10:00:00Z');

-- ---------------------------------------------------------------------------
-- 3. Договоры менеджера 1 (training): 10 договоров за 2026 — номера
--    1-2026/УЦ … 10-2026/УЦ — и один за 2027 — 1-2027/УЦ.
--    Договор № 3-2026/УЦ ссылается на КП-2026/0002 (proposal_number в строке).
-- ---------------------------------------------------------------------------
INSERT INTO public.documents
  (employee_id, client_id, kind, domain, date, contract_type, status, items, demo, created_at, proposal_id)
SELECT
  current_setting('test.emp_manager1')::uuid,
  CASE WHEN i = 3 THEN 'c1000000-0000-4000-8000-000000000002'::uuid
       ELSE 'c1000000-0000-4000-8000-000000000001'::uuid END,
  'Договор', 'training',
  DATE '2026-01-01' + i,
  'С фиксированной стоимостью', 'Черновик',
  '[{"name":"Обучение по охране труда","hours":40,"quantity":1,"price":1000}]'::jsonb,
  false,
  '2026-09-01T10:00:00Z'::timestamptz + (i || ' hours')::interval,
  CASE WHEN i = 3 THEN 'd1000000-0000-4000-8000-000000000002'::uuid END
FROM generate_series(1, 10) AS i;

INSERT INTO public.documents
  (employee_id, client_id, kind, domain, date, contract_type, status, items, demo, created_at)
VALUES
  (current_setting('test.emp_manager1')::uuid, 'c1000000-0000-4000-8000-000000000001',
   'Договор', 'training', '2027-01-10', 'С фиксированной стоимостью', 'Черновик',
   '[{"name":"Обучение по охране труда","hours":40,"quantity":1,"price":1000}]', false,
   '2026-09-20T10:00:00Z');

-- Контракты (закупки) заказчика: номер вводит менеджер, нужны сроки и статус закупки.
INSERT INTO public.documents
  (id, employee_id, client_id, kind, domain, number, date, service_start, service_end,
   status, items, demo, created_at)
VALUES
  ('d1200000-0000-4000-8000-000000000001', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000001', 'Контракт', 'training', 'К-100', '2026-02-10',
   '2026-03-01', '2026-12-31', 'Действует',
   '[{"name":"Обучение по охране труда","hours":40,"quantity":10,"price":3000}]', false,
   '2026-08-01T10:00:00Z'),
  ('d1200000-0000-4000-8000-000000000002', current_setting('test.emp_manager1')::uuid,
   'c1000000-0000-4000-8000-000000000002', 'Контракт', 'training', 'К-200', '2026-02-20',
   '2026-04-01', '2026-12-31', 'Исполнен',
   '[{"name":"Пожарная безопасность","hours":72,"quantity":5,"price":3500}]', false,
   '2026-08-05T10:00:00Z');

-- ---------------------------------------------------------------------------
-- 4. anon: вызвать crm_list_documents нельзя (EXECUTE отозван).
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('request.jwt.claim.sub', '', true);

SELECT pg_temp.expect_error_any($q$
  SELECT count(*) FROM public.crm_list_documents('training', 'Предложение')
$q$, 'anon не может вызвать crm_list_documents');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 5. Менеджер 1: RLS, фильтры, поиск, порядок, пагинация, поля строки.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

-- 1) RLS: свои предложения (4) + демо КП-2026/028, чужое предложение не видно.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 4 FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  AND NOT EXISTS (SELECT 1 FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
                   WHERE doc->>'id' = 'd2000000-0000-4000-8000-000000000001'),
  'RLS: менеджер видит свои 4 предложения и демо, но не чужое предложение');

-- 2) total — все видимые строки (4 своих + демо), а не размер страницы.
SELECT pg_temp.assert_true(
  (SELECT max(total) = 5 FROM public.crm_list_documents('training', 'Предложение', '', '', 100))
  AND (SELECT max(total) = 5 FROM public.crm_list_documents('training', 'Предложение', '', '', 2)),
  'total = число видимых строк (5) и не зависит от limit');

-- 3) Раздел: в safety только своё предложение p4 и демо КП-2026/029.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number' ORDER BY doc->>'number')
     FROM public.crm_list_documents('safety', 'Предложение', '', '', 100))
  = ARRAY['КП-2026/0004', 'КП-2026/029'],
  'фильтр по разделу: safety отдаёт только свои safety-предложения');

-- 4) Порядок предложений — по created_at (свежие первыми), номер не главнее:
--    p2 (05.12) → p1 (01.12) → p3 (15.11, номер 0003) → p5 (15.10).
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number')
     FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  = ARRAY['КП-2026/0002', 'КП-2026/0001', 'КП-2026/0003', 'КП-2026/0005'],
  'порядок КП: свежие по created_at, а не по номеру');

-- 5) Поиск по названию контрагента без учёта регистра.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number' ORDER BY doc->>'number')
     FROM public.crm_list_documents('training', 'Предложение', 'ромашка', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  = ARRAY['КП-2026/0001', 'КП-2026/0003'],
  'поиск по названию контрагента');

-- 6) Поиск по короткому названию контрагента.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number' ORDER BY doc->>'number')
     FROM public.crm_list_documents('training', 'Предложение', 'рмш', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  = ARRAY['КП-2026/0001', 'КП-2026/0003'],
  'поиск по короткому названию контрагента');

-- 7) Поиск по контактному лицу.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', 'петров', '', 100))
  = ARRAY['КП-2026/0001']
  AND (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', 'сидоров', '', 100))
  = ARRAY['КП-2026/0003'],
  'поиск по контактному лицу документа');

-- 8) Поиск по номеру: целиком и по цифрам.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', 'КП-2026/0003', '', 100))
  = ARRAY['КП-2026/0003']
  AND (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', '0002', '', 100))
  = ARRAY['КП-2026/0002'],
  'поиск по номеру КП: строка и цифры');

-- 9) `%` и `_` в поиске — обычные символы, а не маски.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', 'спец%тест_1', '', 100))
  = ARRAY['КП-2026/0005']
  AND (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Предложение', 'Спец_ест', '', 100)),
  'спецсимволы % и _ сравниваются буквально');

-- 10) Фильтр по статусу.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number' ORDER BY doc->>'number')
     FROM public.crm_list_documents('training', 'Предложение', '', 'Черновик', 100))
  = ARRAY['КП-2026/0002', 'КП-2026/0005'],
  'фильтр по статусу');

-- 11) Статус вместе с поиском.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', 'иванов', 'Черновик', 100))
  = ARRAY['КП-2026/0002']
  AND (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Предложение', 'иванов', 'Согласовано', 100)),
  'фильтр по статусу вместе с поиском');

-- 12) Несуществующий статус — пусто.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Предложение', '', 'Нет такого', 100)),
  'несуществующий статус отдаёт пустой список');

-- 13) Строка doc: подписи списка и документ целиком (items, total).
SELECT pg_temp.assert_true(
  (SELECT doc->>'client_name' = 'ООО «Ромашка Плюс»'
      AND doc->>'client_short_name' = 'РМШ'
      AND doc->>'contact_name' = 'Петров Пётр'
      AND doc->>'contact_position' = 'Начальник отдела кадров'
      AND doc->>'proposal_number' IS NULL
      AND jsonb_array_length(doc->'items') = 1
      AND (doc->>'total')::numeric = 6000
     FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
    WHERE doc->>'id' = 'd1000000-0000-4000-8000-000000000001'),
  'doc несёт документ целиком и подписи контрагента и контакта');

-- 14) Документ без контактного лица: contact_name и contact_position пустые.
SELECT pg_temp.assert_true(
  (SELECT doc->>'contact_name' IS NULL AND doc->>'contact_position' IS NULL
     FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
    WHERE doc->>'id' = 'd1000000-0000-4000-8000-000000000002'),
  'без контактного лица contact_name и contact_position — NULL');

-- 15) Договоры: порядок по номеру — год, затем номер числом (10 раньше 9).
--     Нераспознанный номер (демо Д-2026/041) — последним.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number')
     FROM public.crm_list_documents('training', 'Договор', '', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  = ARRAY['1-2027/УЦ', '10-2026/УЦ', '9-2026/УЦ', '8-2026/УЦ', '7-2026/УЦ', '6-2026/УЦ',
          '5-2026/УЦ', '4-2026/УЦ', '3-2026/УЦ', '2-2026/УЦ', '1-2026/УЦ'],
  'порядок договоров: год, затем номер числом (10-2026 раньше 9-2026)');

SELECT pg_temp.assert_true(
  (SELECT count(*) = 12 FROM public.crm_list_documents('training', 'Договор', '', '', 100))
  AND (SELECT doc->>'number' FROM public.crm_list_documents('training', 'Договор', '', '', 1, 11)) = 'Д-2026/041',
  'демо-договор с нераспознанным номером стоит последним (12 строк всего)');

-- 16) proposal_number у договора, созданного по КП.
SELECT pg_temp.assert_true(
  (SELECT doc->>'proposal_number' = 'КП-2026/0002'
     FROM public.crm_list_documents('training', 'Договор', '', '', 100)
    WHERE doc->>'number' = '3-2026/УЦ'),
  'у договора по КП в строке есть proposal_number');

-- 17) Контракты: порядок по created_at (свежие первыми).
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Контракт', '', '', 100))
  = ARRAY['К-200', 'К-100'],
  'порядок контрактов по created_at');

-- 18) Поиск по номеру контракта и по контрагенту.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Контракт', 'К-100', '', 100))
  = ARRAY['К-100']
  AND (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Контракт', 'иванов', '', 100))
  = ARRAY['К-200'],
  'поиск контрактов по номеру и контрагенту');

-- 19) Пагинация: total одинаков, страницы не пересекаются и покрывают все строки.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 2 FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 0))
  AND (SELECT count(*) = 2 FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 2))
  AND (SELECT count(*) = 1 FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 4))
  AND (SELECT max(total) = 5 FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 4)),
  'пагинация: 2 + 2 + 1 = 5, total одинаков на всех страницах');

SELECT pg_temp.assert_true(
  (SELECT count(DISTINCT doc->>'id') = 5 FROM (
     SELECT doc FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 0)
     UNION ALL
     SELECT doc FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 2)
     UNION ALL
     SELECT doc FROM public.crm_list_documents('training', 'Предложение', '', '', 2, 4)
   ) pages),
  'страницы не пересекаются и вместе отдают все 5 строк');

-- 20) offset за пределами выдачи — пусто.
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Предложение', '', '', 10, 100)),
  'offset за пределами выдачи отдаёт пустую страницу');

-- ---------------------------------------------------------------------------
-- 6. Менеджер 2: видит только своё предложение и демо.
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);

-- 21) Менеджер 2 видит своё предложение, предложения менеджера 1 — нет.
SELECT pg_temp.assert_true(
  (SELECT array_agg(doc->>'number') FROM public.crm_list_documents('training', 'Предложение', '', '', 100)
    WHERE NOT (doc->>'demo')::boolean) = ARRAY['КП-2026/0006']
  AND (SELECT max(total) = 2 FROM public.crm_list_documents('training', 'Предложение', '', '', 100)),
  'менеджер 2 видит только своё предложение (и демо)');

-- 22) Чужие договоры и контракты менеджеру 2 не видны (только демо-договор).
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Договор', '', '', 100)
    WHERE NOT (doc->>'demo')::boolean)
  AND (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Контракт', '', '', 100)),
  'менеджер 2 не видит чужие договоры и контракты');

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 7. Заблокированный сотрудник: список пуст.
-- ---------------------------------------------------------------------------
UPDATE public.employees SET active = false WHERE user_id = 'a0000000-0000-4000-8000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

-- 23) Неактивный менеджер не видит ни одной строки (restrictive-политики).
SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.crm_list_documents('training', 'Предложение', '', '', 100)),
  'заблокированный сотрудник получает пустой список');

RESET ROLE;
ROLLBACK;  -- данные теста не остаются в базе

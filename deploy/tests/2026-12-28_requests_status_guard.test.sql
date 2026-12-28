-- ============================================================
--  Тест защиты статусов заявок (deploy/migrations/2026-12-28_requests_status_guard.sql)
--
--  Что проверяем:
--   1. INSERT: новая заявка — только draft или cancelled.
--   2. Матрица переходов: draft -> submitted (нужен скан) -> registered (только методист,
--      через register_request) -> cancelled; возврат в draft запрещён, cancelled конечен.
--   3. reg_number / reg_year / registered_at меняет только регистрация.
--   4. Заявку нельзя перенести на другой договор; состав и количество — только в черновике.
--   5. Через RLS удалить можно только черновик; отмена из registered разрешена.
--   6. Остаток позиции резервируют неотменённые заявки (черновики тоже).
--
--  Запуск:
--    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-28_requests_status_guard.test.sql
--    или целиком вставить в Supabase → SQL Editor → Run (на тестовом проекте).
--  Скрипт идёт в одной транзакции и заканчивается ROLLBACK — данные не остаются.
--  Нужна схема из deploy/supabase_setup.sql.
-- ============================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Помощники для проверок (живут до ROLLBACK).
-- ---------------------------------------------------------------------------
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
-- 1. Фикстуры: менеджер-владелец, методист, бухгалтер, клиент и два договора.
--    Триггер auth.users создаёт профиль, роль manager и сотрудника.
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'manager@test.local'),
  ('a0000000-0000-4000-8000-000000000002', 'methodist@test.local'),
  ('a0000000-0000-4000-8000-000000000003', 'accountant@test.local');

UPDATE public.user_roles SET role = 'methodist'  WHERE user_id = 'a0000000-0000-4000-8000-000000000002';
UPDATE public.user_roles SET role = 'accountant' WHERE user_id = 'a0000000-0000-4000-8000-000000000003';

INSERT INTO public.clients (id, employee_id, name)
VALUES ('c0000000-0000-4000-8000-000000000001',
        (SELECT id FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
        'ООО «Тест»');

INSERT INTO public.documents (id, employee_id, client_id, kind, number, date, status, contract_type, payment_mode, items)
VALUES
  ('d0000000-0000-4000-8000-000000000001',
   (SELECT id FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
   'c0000000-0000-4000-8000-000000000001',
   'Договор', '', current_date, 'Подписан', 'С фиксированной стоимостью', 'prepay',
   jsonb_build_array(
     jsonb_build_object('item_id', 'e0000000-0000-4000-8000-000000000001', 'name', 'Программа А',
                        'hours', 16, 'quantity', 10, 'price', 5000, 'unit', 'Человек', 'currency', 'Рубль'),
     jsonb_build_object('item_id', 'e0000000-0000-4000-8000-000000000002', 'name', 'Услуга Б',
                        'hours', 0, 'quantity', 5, 'price', 1000, 'unit', 'Штука', 'currency', 'Рубль')
   )),
  ('d0000000-0000-4000-8000-000000000002',
   (SELECT id FROM public.employees WHERE user_id = 'a0000000-0000-4000-8000-000000000001'),
   'c0000000-0000-4000-8000-000000000001',
   'Договор', '', current_date, 'Подписан', 'С фиксированной стоимостью', 'prepay',
   jsonb_build_array(
     jsonb_build_object('item_id', 'e0000000-0000-4000-8000-000000000001', 'name', 'Программа А',
                        'hours', 16, 'quantity', 10, 'price', 5000, 'unit', 'Человек', 'currency', 'Рубль')
   ));

-- ---------------------------------------------------------------------------
-- 2. INSERT: только draft или cancelled (проверка как у суперпользователя).
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_error($q$
  INSERT INTO public.requests (document_id, item_id, status)
  VALUES ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'submitted')
$q$, 'Новую заявку можно создать только черновиком или отменённой');

SELECT pg_temp.expect_error($q$
  INSERT INTO public.requests (document_id, item_id, status)
  VALUES ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'registered')
$q$, 'Новую заявку можно создать только черновиком или отменённой');

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.requests (id, document_id, item_id, status, learners_count, created_by)
  VALUES ('b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
          'e0000000-0000-4000-8000-000000000001', 'cancelled', 1, 'a0000000-0000-4000-8000-000000000001')
$q$, 'INSERT сразу cancelled разрешён');

SELECT pg_temp.assert_true(
  (SELECT status = 'cancelled' AND amount = 5000 AND program_name = 'Программа А' AND unit_price = 5000
     FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000002'),
  'отменённая заявка: сумма, название и цена подставлены базой');

SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.requests
    WHERE document_id = 'd0000000-0000-4000-8000-000000000001'
      AND item_id = 'e0000000-0000-4000-8000-000000000001' AND status = 'submitted' AND id <> 'b0000000-0000-4000-8000-000000000001'),
  'заявок в статусе submitted не осталось');

-- ---------------------------------------------------------------------------
-- 3. Менеджер (authenticated): черновик, услуги, отправка, запреты.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.requests (id, document_id, item_id, status, learners_count, created_by)
  VALUES ('b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
          'e0000000-0000-4000-8000-000000000001', 'draft', 2, 'a0000000-0000-4000-8000-000000000001')
$q$, 'менеджер создал черновик заявки');

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.request_services (request_id, item_id, quantity)
  VALUES ('b0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 2)
$q$, 'услуга добавлена в черновик');

SELECT pg_temp.assert_true(
  (SELECT amount = 12000 FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'сумма заявки = 2 × 5000 + 2 × 1000 = 12000');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'submitted' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Прикрепите скан заявки перед отправкой');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'registered' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Зарегистрировать можно только отправленную заявку');

RESET ROLE;

-- Скан заявки (загружает приложение через хранилище; здесь — запись в contract_files).
INSERT INTO public.contract_files (document_id, request_id, kind, name, path, size, mime)
VALUES ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
        'scan', 'scan.pdf', 'contracts/d0000000-0000-4000-8000-000000000001/scan.pdf', 1024, 'application/pdf');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.expect_ok($q$
  UPDATE public.requests SET status = 'submitted' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'черновик со сканом отправлен');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'registered' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Регистрация выполняется методистом через отдельную функцию');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'draft' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Нельзя перевести заявку из статуса «submitted» в «draft»');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET reg_number = 'Х-1', reg_year = 2026
   WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Регистрационные данные заявки меняет только регистрация');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET learners_count = 3 WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Заявка уже отправлена: состав и количество меняются только в черновике');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET desired_start = current_date WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Заявка уже отправлена: состав и количество меняются только в черновике');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET document_id = 'd0000000-0000-4000-8000-000000000002'
   WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Заявку нельзя перенести на другой договор');

SELECT pg_temp.expect_error_any($q$
  INSERT INTO public.request_services (request_id, item_id, quantity)
  VALUES ('b0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 1)
$q$, 'услуги нельзя менять после отправки');

SELECT pg_temp.expect_rows($q$
  DELETE FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 0, 'отправленную заявку нельзя удалить через RLS');

SELECT pg_temp.expect_error($q$
  SELECT * FROM public.register_request('b0000000-0000-4000-8000-000000000001', 'МФ-1/2026', 2026)
$q$, 'Регистрировать заявку может методист, руководитель или администратор');

-- Бухгалтер: читает заявки, но не меняет и не создаёт.
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000003', true);

SELECT pg_temp.assert_true(
  (SELECT count(*) = 2 FROM public.requests),
  'бухгалтер видит обе не-демо заявки');

SELECT pg_temp.expect_rows($q$
  UPDATE public.requests SET comment = 'правка бухгалтера' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 0, 'бухгалтер не может менять заявку');

SELECT pg_temp.expect_error_any($q$
  INSERT INTO public.requests (document_id, item_id, status, learners_count)
  VALUES ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'draft', 1)
$q$, 'бухгалтер не может создать заявку');

-- ---------------------------------------------------------------------------
-- 4. Методист: регистрация через register_request.
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);

SELECT pg_temp.assert_true(
  (SELECT count(*) = 0 FROM public.requests),
  'методист напрямую заявки не читает (работает через methodist_requests)');

SELECT pg_temp.expect_error($q$
  SELECT * FROM public.register_request('b0000000-0000-4000-8000-000000000001', '   ', 2026)
$q$, 'Укажите регистрационный номер и год');

SELECT pg_temp.expect_ok($q$
  SELECT * FROM public.register_request('b0000000-0000-4000-8000-000000000001', 'МФ-12/2026', 2026)
$q$, 'методист зарегистрировал отправленную заявку');

SELECT pg_temp.expect_error($q$
  SELECT * FROM public.register_request('b0000000-0000-4000-8000-000000000001', 'МФ-13/2026', 2026)
$q$, 'Регистрировать можно только отправленную заявку');

SELECT pg_temp.assert_true(
  (SELECT status = 'registered' AND scan_name = 'scan.pdf'
     FROM public.methodist_requests() WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'methodist_requests показывает зарегистрированную заявку со сканом');

SELECT pg_temp.assert_true(
  (SELECT company = 'ООО «Тест»' AND program_name = 'Программа А' AND learners_count = 2
          AND scan_name = 'scan.pdf'
     FROM public.methodist_requests() WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'methodist_requests: компания, программа, количество и скан');

RESET ROLE;

SELECT pg_temp.assert_true(
  (SELECT reg_number = 'МФ-12/2026' AND reg_year = 2026 AND registered_at IS NOT NULL
     FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'регистрационные поля заполнены');

-- ---------------------------------------------------------------------------
-- 5. После регистрации: reg_* заморожены, возврат в draft запрещён, отмена — можно.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET reg_number = 'ДРУГОЙ' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Регистрационные данные заявки меняет только регистрация');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET reg_year = 2027 WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Регистрационные данные заявки меняет только регистрация');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET registered_at = now() - interval '1 day'
   WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Регистрационные данные заявки меняет только регистрация');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'draft' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Нельзя перевести заявку из статуса «registered» в «draft»');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'submitted' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Отправить можно только черновик заявки');

SELECT pg_temp.expect_rows($q$
  DELETE FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 0, 'зарегистрированную заявку нельзя удалить через RLS');

SELECT pg_temp.expect_ok($q$
  UPDATE public.requests SET status = 'cancelled' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'зарегистрированную заявку можно отменить');

SELECT pg_temp.assert_true(
  (SELECT status = 'cancelled' AND reg_number = 'МФ-12/2026' FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'отмена сохраняет регистрационный номер');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'draft' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Нельзя перевести заявку из статуса «cancelled» в «draft»');

SELECT pg_temp.expect_error($q$
  UPDATE public.requests SET status = 'submitted' WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 'Отправить можно только черновик заявки');

SELECT pg_temp.expect_rows($q$
  DELETE FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000001'
$q$, 0, 'отменённую заявку тоже нельзя удалить через RLS');

-- ---------------------------------------------------------------------------
-- 6. Остаток позиции: неотменённые заявки резервируют количество.
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_ok($q$
  INSERT INTO public.requests (id, document_id, item_id, status, learners_count, created_by)
  VALUES ('b0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001',
          'e0000000-0000-4000-8000-000000000001', 'draft', 10, 'a0000000-0000-4000-8000-000000000001')
$q$, 'черновик на весь остаток программы');

SELECT pg_temp.expect_error($q$
  INSERT INTO public.requests (document_id, item_id, status, learners_count)
  VALUES ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'draft', 1)
$q$, 'Превышен остаток позиции «Программа А»: доступно 0');

SELECT pg_temp.expect_ok($q$
  UPDATE public.requests SET status = 'cancelled' WHERE id = 'b0000000-0000-4000-8000-000000000003'
$q$, 'черновик отменён и перестал резервировать остаток');

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.requests (id, document_id, item_id, status, learners_count, created_by)
  VALUES ('b0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001',
          'e0000000-0000-4000-8000-000000000001', 'draft', 1, 'a0000000-0000-4000-8000-000000000001')
$q$, 'после отмены черновика место освободилось');

SELECT pg_temp.expect_ok($q$
  INSERT INTO public.request_services (request_id, item_id, quantity)
  VALUES ('b0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000002', 2)
$q$, 'услуга в новом черновике');

SELECT pg_temp.assert_true(
  (SELECT amount = 7000 FROM public.requests WHERE id = 'b0000000-0000-4000-8000-000000000004'),
  'сумма заявки = 1 × 5000 + 2 × 1000 = 7000');

SELECT pg_temp.expect_error($q$
  INSERT INTO public.request_services (request_id, item_id, quantity)
  VALUES ('b0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000002', 4)
$q$, 'Превышен остаток услуги «Услуга Б»: доступно 3');

RESET ROLE;
ROLLBACK;  -- данные теста не остаются в базе

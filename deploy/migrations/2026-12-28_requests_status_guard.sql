-- Заявки: защита статусов от прямого изменения через API.
-- 1) INSERT: новая заявка — только draft или cancelled (нельзя сразу submitted/registered).
-- 2) Матрица переходов (UPDATE): draft -> submitted | cancelled;
--    submitted -> registered (только через register_request) | cancelled;
--    registered -> cancelled; cancelled — конечный статус. Возврат в draft запрещён.
-- 3) reg_number / reg_year / registered_at меняет только регистрация (submitted -> registered
--    через register_request); после регистрации они заморожены.
-- 4) Заявку нельзя перенести на другой договор.
-- Применять к боевой БД вручную. Идемпотентно.

BEGIN;

CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric; limited boolean;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'cancelled') THEN
      RAISE EXCEPTION 'Новую заявку можно создать только черновиком или отменённой';
    END IF;
    IF doc.kind = 'Договор' AND doc.status <> 'Подписан' THEN
      RAISE EXCEPTION 'Заявка создаётся только по договору в статусе «Подписан»';
    END IF;
    IF doc.kind = 'Контракт' AND doc.status <> 'Действует' THEN
      RAISE EXCEPTION 'Заявка создаётся только по контракту в статусе «Действует»';
    END IF;
    IF doc.kind NOT IN ('Договор', 'Контракт') THEN
      RAISE EXCEPTION 'Заявки создаются только по договору или контракту';
    END IF;
  END IF;
  SELECT * INTO pos FROM public.crm_request_position(NEW.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция программы не найдена в договоре'; END IF;
  IF pos.unit <> 'Человек' THEN RAISE EXCEPTION 'Программа — позиция с единицей измерения «Человек»'; END IF;
  NEW.program_name := pos.name;
  NEW.unit_price := pos.price;
  -- Остаток программы: неотменённые заявки (включая черновики) резервируют количество.
  limited := doc.kind = 'Контракт' OR doc.contract_type = 'С фиксированной стоимостью';
  IF limited AND NEW.status <> 'cancelled' THEN
    SELECT coalesce(sum(learners_count), 0) INTO used FROM public.requests
      WHERE document_id = NEW.document_id AND item_id = NEW.item_id AND status <> 'cancelled' AND id <> NEW.id;
    IF used + NEW.learners_count > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток позиции «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  SELECT coalesce(sum(quantity * unit_price), 0) INTO svc_sum FROM public.request_services WHERE request_id = NEW.id;
  NEW.amount := round(NEW.learners_count * NEW.unit_price + svc_sum, 2);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.document_id IS DISTINCT FROM OLD.document_id THEN
      RAISE EXCEPTION 'Заявку нельзя перенести на другой договор';
    END IF;
    -- Матрица статусов. Повторная запись того же статуса разрешена (это обычное обновление полей).
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'cancelled' THEN
        NULL; -- отмена разрешена из любого статуса, кроме уже отменённой
      ELSIF NEW.status = 'submitted' THEN
        IF OLD.status <> 'draft' THEN
          RAISE EXCEPTION 'Отправить можно только черновик заявки';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.contract_files WHERE request_id = NEW.id) THEN
          RAISE EXCEPTION 'Прикрепите скан заявки перед отправкой';
        END IF;
      ELSIF NEW.status = 'registered' THEN
        IF OLD.status <> 'submitted' THEN
          RAISE EXCEPTION 'Зарегистрировать можно только отправленную заявку';
        END IF;
        IF current_user NOT IN ('postgres', 'supabase_admin') THEN
          RAISE EXCEPTION 'Регистрация выполняется методистом через отдельную функцию';
        END IF;
      ELSE
        RAISE EXCEPTION 'Нельзя перевести заявку из статуса «%» в «%»', OLD.status, NEW.status;
      END IF;
    END IF;
    -- Регистрационные данные проставляет только register_request (submitted -> registered).
    IF (NEW.reg_number IS DISTINCT FROM OLD.reg_number
        OR NEW.reg_year IS DISTINCT FROM OLD.reg_year
        OR NEW.registered_at IS DISTINCT FROM OLD.registered_at)
       AND NOT (OLD.status = 'submitted' AND NEW.status = 'registered'
                AND current_user IN ('postgres', 'supabase_admin')) THEN
      RAISE EXCEPTION 'Регистрационные данные заявки меняет только регистрация';
    END IF;
    IF OLD.status <> 'draft' AND (NEW.learners_count <> OLD.learners_count OR NEW.item_id <> OLD.item_id
       OR NEW.desired_start IS DISTINCT FROM OLD.desired_start) THEN
      RAISE EXCEPTION 'Заявка уже отправлена: состав и количество меняются только в черновике';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

COMMIT;

-- Проверка результата: триггер на заявках один (request_fill) и смотрит на статусы.
select tgname, pg_get_triggerdef(t.oid) as definition
  from pg_trigger t
 where t.tgrelid = 'public.requests'::regclass and not t.tgisinternal
 order by tgname;

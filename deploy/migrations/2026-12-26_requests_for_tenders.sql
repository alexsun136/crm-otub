-- Заявки на обучение и по КОНТРАКТУ, как по договору:
-- 1) договор — статус «Подписан», контракт — статус «Действует» («Исполнен» — нельзя);
-- 2) остаток количества: у контракта всегда по количеству позиции (фиксированный объём закупки),
--    у договора — только при contract_type = 'С фиксированной стоимостью'.
-- Меняются только два триггера; таблицы, RLS и функции методиста/регистрации не затрагиваются.
-- Применять к боевой БД вручную. Идемпотентно.

BEGIN;

CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric; limited boolean;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' THEN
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
  IF limited THEN
    SELECT coalesce(sum(learners_count), 0) INTO used FROM public.requests
      WHERE document_id = NEW.document_id AND item_id = NEW.item_id AND status <> 'cancelled' AND id <> NEW.id;
    IF used + NEW.learners_count > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток позиции «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  SELECT coalesce(sum(quantity * unit_price), 0) INTO svc_sum FROM public.request_services WHERE request_id = NEW.id;
  NEW.amount := round(NEW.learners_count * NEW.unit_price + svc_sum, 2);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'submitted' AND OLD.status = 'draft'
       AND NOT EXISTS (SELECT 1 FROM public.contract_files WHERE request_id = NEW.id) THEN
      RAISE EXCEPTION 'Прикрепите скан заявки перед отправкой';
    END IF;
    IF NEW.status = 'registered' AND OLD.status <> 'registered' AND current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Регистрация выполняется методистом через отдельную функцию';
    END IF;
    IF OLD.status <> 'draft' AND (NEW.learners_count <> OLD.learners_count OR NEW.item_id <> OLD.item_id
       OR NEW.desired_start IS DISTINCT FROM OLD.desired_start) THEN
      RAISE EXCEPTION 'Заявка уже отправлена: состав и количество меняются только в черновике';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_request_service_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE req record; doc record; pos record; used numeric; limited boolean;
BEGIN
  SELECT document_id, status INTO req FROM public.requests WHERE id = NEW.request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Заявка не найдена или у вас нет к ней доступа'; END IF;
  IF req.status <> 'draft' THEN RAISE EXCEPTION 'Услуги меняются только в черновике заявки'; END IF;
  SELECT kind, contract_type INTO doc FROM public.documents WHERE id = req.document_id;
  SELECT * INTO pos FROM public.crm_request_position(req.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция услуги не найдена в договоре'; END IF;
  IF pos.unit = 'Человек' THEN RAISE EXCEPTION 'Услуга — позиция с единицей измерения, отличной от «Человек»'; END IF;
  NEW.name := pos.name;
  NEW.unit_price := pos.price;
  limited := doc.kind = 'Контракт' OR doc.contract_type = 'С фиксированной стоимостью';
  IF limited THEN
    SELECT coalesce(sum(rs.quantity), 0) INTO used
      FROM public.request_services rs JOIN public.requests r ON r.id = rs.request_id
      WHERE r.document_id = req.document_id AND rs.item_id = NEW.item_id AND r.status <> 'cancelled' AND rs.id <> NEW.id;
    IF used + NEW.quantity > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток услуги «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  RETURN NEW;
END $function$;

COMMIT;

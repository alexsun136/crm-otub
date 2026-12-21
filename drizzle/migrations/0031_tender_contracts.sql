ALTER TABLE public.documents
  ADD COLUMN service_start date,
  ADD COLUMN service_end date,
  ADD COLUMN purchase_number text NOT NULL DEFAULT '',
  ADD COLUMN purchase_url text NOT NULL DEFAULT '',
  ADD COLUMN purchase_subject text NOT NULL DEFAULT '';

ALTER TABLE public.documents DROP CONSTRAINT documents_kind_check;
ALTER TABLE public.documents ADD CONSTRAINT documents_kind_check CHECK (kind IN ('Предложение', 'Договор', 'Контракт'));
ALTER TABLE public.documents ADD CONSTRAINT documents_tender_check CHECK (
  (kind = 'Контракт' AND domain = 'training' AND service_start IS NOT NULL AND service_end IS NOT NULL AND service_end >= service_start)
  OR (kind <> 'Контракт' AND service_start IS NULL AND service_end IS NULL AND purchase_number = '' AND purchase_url = '' AND purchase_subject = ''));
ALTER TABLE public.documents ADD CONSTRAINT documents_purchase_check CHECK (
  char_length(purchase_number) <= 120 AND char_length(purchase_subject) <= 3000 AND char_length(purchase_url) <= 1000 AND (purchase_url = '' OR purchase_url ~* '^https?://[^[:space:]]+$'));

ALTER TABLE public.contract_files DROP CONSTRAINT contract_files_kind_check;
ALTER TABLE public.contract_files ADD CONSTRAINT contract_files_kind_check CHECK (kind IN ('scan', 'edited', 'invoice', 'act', 'purchase', 'other'));

ALTER TABLE public.directories DROP CONSTRAINT directories_kind_check;
ALTER TABLE public.directories ADD CONSTRAINT directories_kind_check CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'tender_status', 'client_source'));
INSERT INTO public.directories (kind, value, position) VALUES ('tender_status', 'Действует', 10), ('tender_status', 'Исполнен', 20);

CREATE OR REPLACE FUNCTION public.crm_number_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE y integer := extract(year FROM NEW.date)::integer; n integer;
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  IF NEW.kind = 'Предложение' THEN
    INSERT INTO public.document_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := 'КП-' || y || '/' || lpad(n::text, 4, '0');
  ELSIF NEW.kind = 'Договор' THEN
    INSERT INTO public.contract_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := n || '-' || y || '/УЦ';
  ELSIF NEW.kind = 'Контракт' THEN
    -- The customer's own number, typed in by the manager.
    NEW.number := btrim(NEW.number);
    IF NEW.number = '' OR NEW.number = 'авто' THEN RAISE EXCEPTION 'Укажите номер контракта'; END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_keep_proposal_number() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF OLD.demo THEN RETURN NEW; END IF;
  NEW.kind := OLD.kind;
  IF OLD.kind = 'Контракт' THEN
    NEW.number := btrim(NEW.number);
    IF NEW.number = '' OR NEW.number = 'авто' THEN RAISE EXCEPTION 'Укажите номер контракта'; END IF;
  ELSE NEW.number := OLD.number;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.validate_crm_document() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb; s numeric := 0; framework boolean;
BEGIN
  IF NEW.kind <> 'Договор' THEN NEW.contract_type := '';
  ELSIF NEW.contract_type NOT IN ('Рамочный', 'С фиксированной стоимостью') THEN RAISE EXCEPTION 'Выберите вид договора';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'Договор' AND NEW.kind = 'Договор' AND NEW.contract_type IS DISTINCT FROM OLD.contract_type THEN
    RAISE EXCEPTION 'Вид договора выбирается при создании и не меняется';
  END IF;
  IF NEW.kind = 'Контракт' THEN
    IF NEW.domain <> 'training' THEN RAISE EXCEPTION 'Контракты ведутся в разделе обучения'; END IF;
    IF NEW.service_start IS NULL OR NEW.service_end IS NULL THEN RAISE EXCEPTION 'Укажите срок оказания услуг: дату начала и дату окончания'; END IF;
    IF NEW.service_end < NEW.service_start THEN RAISE EXCEPTION 'Дата окончания оказания услуг не может быть раньше даты начала'; END IF;
    NEW.purchase_number := btrim(NEW.purchase_number); NEW.purchase_url := btrim(NEW.purchase_url); NEW.purchase_subject := btrim(NEW.purchase_subject);
    IF NEW.purchase_url <> '' AND NEW.purchase_url !~* '^https?://[^[:space:]]+$' THEN RAISE EXCEPTION 'Ссылка на закупку должна начинаться с http:// или https://'; END IF;
    -- The customer sends the contract itself: nothing is generated from a template or a proposal.
    NEW.template_id := NULL; NEW.proposal_id := NULL;
  ELSE
    NEW.service_start := NULL; NEW.service_end := NULL; NEW.purchase_number := ''; NEW.purchase_url := ''; NEW.purchase_subject := '';
  END IF;
  framework := NEW.kind = 'Договор' AND NEW.contract_type = 'Рамочный';
  IF framework AND (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id)
     AND EXISTS (SELECT 1 FROM public.clients WHERE id = NEW.client_id AND type = 'Физическое лицо') THEN
    RAISE EXCEPTION 'Рамочный договор заключается только с организацией или индивидуальным предпринимателем';
  END IF;
  IF NOT framework AND jsonb_array_length(NEW.items) = 0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF length(trim(item->>'name')) = 0 OR coalesce((item->>'hours')::numeric, 0) < 0 OR (item->>'price')::numeric < 0
       OR (framework AND (item->>'quantity')::numeric <> 0) OR (NOT framework AND (item->>'quantity')::numeric < 1) THEN
      RAISE EXCEPTION 'Проверьте позиции документа';
    END IF;
    s := s + (item->>'quantity')::numeric * (item->>'price')::numeric;
  END LOOP;
  NEW.total := round(s, 2);
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_validate_directory() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус контрагента не найден в справочнике';
    END IF;
    IF NEW.source <> '' AND NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_source' AND value = NEW.source) THEN
      RAISE EXCEPTION 'Источник клиента не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'deals' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'deal_stage' AND value = NEW.stage) THEN
      RAISE EXCEPTION 'Этап сделки не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'tasks' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'task_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус задачи не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    IF NEW.demo THEN RETURN NEW; END IF;
    IF NEW.kind = 'Договор' THEN
      IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'contract_status' AND value = NEW.status) THEN
        RAISE EXCEPTION 'Статус договора не найден в справочнике';
      END IF;
    ELSIF NEW.kind = 'Контракт' THEN
      IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'tender_status' AND value = NEW.status) THEN
        RAISE EXCEPTION 'Статус контракта не найден в справочнике';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.crm_contract_child() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind IN ('Договор', 'Контракт') AND NOT demo) THEN RAISE EXCEPTION 'Договор недоступен'; END IF;
  IF TG_TABLE_NAME = 'contract_addenda' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM 1 FROM public.documents WHERE id = NEW.document_id FOR UPDATE;
      SELECT coalesce(max(number), 0) + 1 INTO NEW.number FROM public.contract_addenda WHERE document_id = NEW.document_id;
    ELSE NEW.number := OLD.number; NEW.document_id := OLD.document_id; NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.addendum_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_addenda WHERE id = NEW.addendum_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Дополнительное соглашение не относится к этому договору'; END IF;
  -- Field access must stay inside this branch: invoices have no invoice_id.
  IF TG_TABLE_NAME = 'contract_files' THEN
    IF NEW.invoice_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_invoices WHERE id = NEW.invoice_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Счёт не относится к этому договору'; END IF;
    IF NEW.kind = 'purchase' AND NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind = 'Контракт') THEN RAISE EXCEPTION 'Файлы закупки прикрепляются только к контракту'; END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL::uuid, _kind text DEFAULT NULL::text, _value text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  entry public.directories%ROWTYPE;
  result_id uuid;
  new_value text;
  remaining integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Это действие доступно только администратору';
  END IF;
  IF _action = 'add' THEN
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'tender_status', 'client_source') THEN
      RAISE EXCEPTION 'Неизвестный справочник';
    END IF;
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    INSERT INTO public.directories (kind, value, position)
      SELECT _kind, new_value, coalesce(max(position), 0) + 10 FROM public.directories WHERE kind = _kind
      RETURNING id INTO result_id;
    RETURN result_id;
  END IF;
  SELECT * INTO entry FROM public.directories WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Значение справочника не найдено';
  END IF;
  IF _action = 'rename' THEN
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    UPDATE public.directories SET value = new_value WHERE id = entry.id;
    IF entry.value <> new_value THEN
      IF entry.kind = 'client_status' THEN
        UPDATE public.clients SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'deal_stage' THEN
        UPDATE public.deals SET stage = new_value, updated_at = now() WHERE stage = entry.value;
      ELSIF entry.kind = 'task_status' THEN
        UPDATE public.tasks SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'document_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Предложение';
      ELSIF entry.kind = 'contract_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Договор';
      ELSIF entry.kind = 'tender_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Контракт';
      ELSIF entry.kind = 'client_source' THEN
        UPDATE public.clients SET source = new_value, updated_at = now() WHERE source = entry.value;
      END IF;
    END IF;
    RETURN entry.id;
  ELSIF _action = 'delete' THEN
    IF entry.behavior IS NOT NULL THEN
      RAISE EXCEPTION 'Это служебное значение нельзя удалить, но его можно переименовать';
    END IF;
    SELECT count(*) INTO remaining FROM public.directories WHERE kind = entry.kind;
    IF remaining <= 1 THEN
      RAISE EXCEPTION 'В справочнике должно остаться хотя бы одно значение';
    END IF;
    IF entry.kind = 'client_status' AND EXISTS (SELECT 1 FROM public.clients WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    ELSIF entry.kind = 'deal_stage' AND EXISTS (SELECT 1 FROM public.deals WHERE stage = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в сделках';
    ELSIF entry.kind = 'task_status' AND EXISTS (SELECT 1 FROM public.tasks WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в задачах';
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Предложение') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'contract_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в договорах';
    ELSIF entry.kind = 'tender_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Контракт') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в контрактах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;
  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$function$;
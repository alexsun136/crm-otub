CREATE TABLE public.directories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'client_source')),
  value text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  behavior text CHECK (behavior IN ('active', 'won', 'lost', 'completed')),
  UNIQUE (kind, value),
  UNIQUE (kind, position),
  CHECK (char_length(btrim(value)) BETWEEN 1 AND 120)
);
GRANT SELECT ON public.directories TO anon, authenticated;
GRANT ALL ON public.directories TO service_role;
ALTER TABLE public.directories ENABLE ROW LEVEL SECURITY;
CREATE POLICY directories_read ON public.directories FOR SELECT TO anon, authenticated USING (true);

CREATE UNIQUE INDEX directories_single_behavior ON public.directories (kind, behavior) WHERE behavior IS NOT NULL;

INSERT INTO public.directories (kind, value, position, behavior) VALUES
  ('client_status', 'Новый', 10, NULL),
  ('client_status', 'В работе', 20, NULL),
  ('client_status', 'Активный', 30, 'active'),
  ('client_status', 'Неактивный', 40, NULL),
  ('deal_stage', 'Новая заявка', 10, NULL),
  ('deal_stage', 'Переговоры', 20, NULL),
  ('deal_stage', 'Предложение', 30, NULL),
  ('deal_stage', 'Договор', 40, NULL),
  ('deal_stage', 'Успешно', 50, 'won'),
  ('deal_stage', 'Отказ', 60, 'lost'),
  ('task_status', 'Новая', 10, NULL),
  ('task_status', 'В работе', 20, NULL),
  ('task_status', 'Выполнена', 30, 'completed'),
  ('document_status', 'Черновик', 10, NULL),
  ('document_status', 'Подготовлено', 20, NULL),
  ('document_status', 'Отправлено клиенту', 30, NULL),
  ('document_status', 'Согласовано', 40, NULL),
  ('document_status', 'Отклонено', 50, NULL),
  ('client_source', 'Сайт', 10, NULL),
  ('client_source', 'Входящий звонок', 20, NULL),
  ('client_source', 'Рекомендация', 30, NULL),
  ('client_source', 'Выставка', 40, NULL),
  ('client_source', 'Другое', 50, NULL);

CREATE OR REPLACE FUNCTION public.crm_validate_directory()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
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
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clients_directory_check BEFORE INSERT OR UPDATE OF status, source ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER deals_directory_check BEFORE INSERT OR UPDATE OF stage ON public.deals FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER tasks_directory_check BEFORE INSERT OR UPDATE OF status ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER documents_directory_check BEFORE INSERT OR UPDATE OF status ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL, _kind text DEFAULT NULL, _value text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'client_source') THEN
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
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value;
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
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;

  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.manage_directory(text, uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.manage_directory(text, uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crm_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'active_clients', (SELECT count(*) FROM public.clients c WHERE EXISTS (SELECT 1 FROM public.directories d WHERE d.kind = 'client_status' AND d.behavior = 'active' AND d.value = c.status)),
    'open_deals', (SELECT count(*) FROM public.deals d WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'deal_stage' AND x.behavior IN ('won', 'lost') AND x.value = d.stage)),
    'open_amount', (SELECT coalesce(sum(amount), 0) FROM public.deals d WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'deal_stage' AND x.behavior IN ('won', 'lost') AND x.value = d.stage)),
    'today_tasks', (SELECT count(*) FROM public.tasks t WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'task_status' AND x.behavior = 'completed' AND x.value = t.status) AND t.due_date = (now() AT TIME ZONE 'Europe/Moscow')::date),
    'overdue_tasks', (SELECT count(*) FROM public.tasks t WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'task_status' AND x.behavior = 'completed' AND x.value = t.status) AND t.due_date < (now() AT TIME ZONE 'Europe/Moscow')::date),
    'clients_count', (SELECT count(*) FROM public.clients),
    'documents_count', (SELECT count(*) FROM public.documents)
  )
$$;
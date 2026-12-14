-- Contract statuses are a directory of their own, so proposals and contracts no longer share one list.
ALTER TABLE public.directories DROP CONSTRAINT directories_kind_check;
ALTER TABLE public.directories ADD CONSTRAINT directories_kind_check CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'client_source'));
INSERT INTO public.directories (kind, value, position) VALUES ('contract_status', 'Черновик', 10), ('contract_status', 'На согласовании', 20), ('contract_status', 'Направлен', 30), ('contract_status', 'Подписан', 40), ('contract_status', 'Расторгнут', 50);

CREATE OR REPLACE FUNCTION public.crm_validate_directory() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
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
    ELSIF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL::uuid, _kind text DEFAULT NULL::text, _value text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'client_source') THEN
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
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind <> 'Договор';
      ELSIF entry.kind = 'contract_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Договор';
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
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind <> 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'contract_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в договорах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;

  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$function$;

-- Templates: a third category for supplementary agreements, and the client types a template is offered for (empty = any).
ALTER TABLE public.document_templates DROP CONSTRAINT document_templates_category_check;
ALTER TABLE public.document_templates ADD CONSTRAINT document_templates_category_check CHECK (category IN ('Предложение', 'Договор', 'Допсоглашение'));
ALTER TABLE public.document_templates ADD COLUMN client_types text[] NOT NULL DEFAULT '{}' CHECK (client_types <@ ARRAY['Организация', 'Индивидуальный предприниматель', 'Физическое лицо']);

-- A contract remembers the proposal it was made from; later edits of that proposal never reach the contract.
ALTER TABLE public.documents ADD COLUMN proposal_id uuid REFERENCES public.documents(id) ON DELETE SET NULL;
CREATE INDEX documents_proposal_idx ON public.documents(proposal_id);

-- Contract numbers: <n>-<year of the contract date>/УЦ, counted per year, given on creation and never reused.
CREATE TABLE public.contract_counters (year integer PRIMARY KEY, value integer NOT NULL DEFAULT 0);
GRANT ALL ON public.contract_counters TO service_role;
ALTER TABLE public.contract_counters ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.crm_number_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.crm_keep_proposal_number() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN IF NOT OLD.demo THEN NEW.number := OLD.number; NEW.kind := OLD.kind; END IF; RETURN NEW; END $$;
CREATE UNIQUE INDEX documents_contract_number_key ON public.documents(number) WHERE kind = 'Договор' AND NOT demo;
UPDATE public.documents SET status = 'Подписан' WHERE kind = 'Договор' AND demo;

-- Supplementary agreements of a contract, numbered 1, 2, 3… inside it.
CREATE TABLE public.contract_addenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  number integer NOT NULL DEFAULT 0,
  date date NOT NULL DEFAULT current_date,
  changes text NOT NULL DEFAULT '' CHECK (char_length(changes) <= 5000),
  total numeric CHECK (total IS NULL OR (total >= 0 AND total <= 1e12)),
  template_id uuid REFERENCES public.document_templates(id) ON DELETE SET NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, number)
);
CREATE INDEX contract_addenda_template_idx ON public.contract_addenda(template_id);
-- Invoices issued under a contract or one of its agreements: a record plus any number of files.
CREATE TABLE public.contract_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE,
  number text NOT NULL CHECK (char_length(btrim(number)) BETWEEN 1 AND 80),
  date date NOT NULL,
  amount numeric NOT NULL DEFAULT 0 CHECK (amount >= 0 AND amount <= 1e12),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  created_by uuid,
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_invoices_document_idx ON public.contract_invoices(document_id);
CREATE INDEX contract_invoices_addendum_idx ON public.contract_invoices(addendum_id);
-- Uploaded files: signed scans, a Word file edited by hand, invoice copies, other attachments.
CREATE TABLE public.contract_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.contract_invoices(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('scan', 'edited', 'invoice', 'other')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 250),
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  mime text NOT NULL DEFAULT '',
  uploaded_by uuid,
  uploaded_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_files_document_idx ON public.contract_files(document_id);
CREATE INDEX contract_files_addendum_idx ON public.contract_files(addendum_id);
CREATE INDEX contract_files_invoice_idx ON public.contract_files(invoice_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contract_addenda, public.contract_invoices, public.contract_files TO authenticated;
GRANT ALL ON public.contract_addenda, public.contract_invoices, public.contract_files TO service_role;
ALTER TABLE public.contract_addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_addenda_active_staff ON public.contract_addenda AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY contract_invoices_active_staff ON public.contract_invoices AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY contract_files_active_staff ON public.contract_files AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
-- Access follows the contract: the sub-select is filtered by the documents rules (owner or supervisor).
CREATE POLICY contract_addenda_access ON public.contract_addenda FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));
CREATE POLICY contract_invoices_access ON public.contract_invoices FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));
CREATE POLICY contract_files_access ON public.contract_files FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));

-- Children must hang on a real contract, and an agreement or invoice they name must belong to that same contract.
CREATE FUNCTION public.crm_contract_child() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind = 'Договор' AND NOT demo) THEN RAISE EXCEPTION 'Договор недоступен'; END IF;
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
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_addenda_child BEFORE INSERT OR UPDATE ON public.contract_addenda FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();
CREATE TRIGGER contract_invoices_child BEFORE INSERT OR UPDATE ON public.contract_invoices FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();
CREATE TRIGGER contract_files_child BEFORE INSERT OR UPDATE ON public.contract_files FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();

-- Generated Word files of an agreement are versioned separately from the contract's own files.
ALTER TABLE public.document_files ADD COLUMN addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE;
ALTER TABLE public.document_files DROP CONSTRAINT document_files_document_id_version_key;
CREATE UNIQUE INDEX document_files_version_key ON public.document_files(document_id, version) WHERE addendum_id IS NULL;
CREATE UNIQUE INDEX document_files_addendum_version_key ON public.document_files(addendum_id, version) WHERE addendum_id IS NOT NULL;

-- Заявки на обучение по договору.
-- 1) requests + request_services: состав заявки; названия/цены копируются из contract_positions.
-- 2) amount = обучение + услуги; остаток количества (фикс. стоимость) защищён триггерами.
-- 3) Заявка только по договору в статусе «Подписан»; программа — позиция unit='Человек'.
-- 4) contract_files.request_id: скан заявки; без скана нельзя submitted.
-- 5) registered ставит методист (или руководитель/админ) отдельной SECURITY DEFINER функцией.
-- 6) methodist_requests(): все заявки без цен (компания, программа, кол-во, статус, скан).
-- 7) RLS: менеджер — свои договоры, leader/admin — все, accountant читает, methodist — только функция.
-- Применять к боевой БД вручную. Идемпотентно.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Таблицы.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  program_name text NOT NULL DEFAULT '',
  unit_price numeric NOT NULL DEFAULT 0,
  learners_count integer NOT NULL DEFAULT 1 CHECK (learners_count >= 1),
  amount numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'registered', 'cancelled')),
  desired_start date,
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 3000),
  invoice_id uuid REFERENCES public.contract_invoices(id) ON DELETE SET NULL,
  reg_number text NOT NULL DEFAULT '' CHECK (char_length(reg_number) <= 80),
  reg_year integer,
  registered_at timestamptz,
  created_by uuid,
  demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS requests_document_idx ON public.requests(document_id, status);
CREATE INDEX IF NOT EXISTS requests_item_idx ON public.requests(document_id, item_id);

CREATE TABLE IF NOT EXISTS public.request_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  name text NOT NULL DEFAULT '',
  unit_price numeric NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  UNIQUE (request_id, item_id)
);
CREATE INDEX IF NOT EXISTS request_services_request_idx ON public.request_services(request_id);

-- Скан заявки.
ALTER TABLE public.contract_files ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS contract_files_request_idx ON public.contract_files(request_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.requests, public.request_services TO authenticated;
GRANT ALL ON public.requests, public.request_services TO service_role;
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_services ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. Позиция договора для заявки (из contract_positions, права через RLS).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_position(p_document_id uuid, p_item_id uuid)
RETURNS TABLE (name text, unit text, price numeric, quantity numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
  SELECT p.name, p.unit, p.price, p.quantity
  FROM public.contract_positions(p_document_id) p
  WHERE p.item_id = p_item_id;
$function$;
GRANT EXECUTE ON FUNCTION public.crm_request_position(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Заявка: копирование названия/цены, amount, остаток, статусы, скан.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' AND (doc.kind <> 'Договор' OR doc.status <> 'Подписан') THEN
    RAISE EXCEPTION 'Заявка создаётся только по договору в статусе «Подписан»';
  END IF;
  SELECT * INTO pos FROM public.crm_request_position(NEW.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция программы не найдена в договоре'; END IF;
  IF pos.unit <> 'Человек' THEN RAISE EXCEPTION 'Программа — позиция с единицей измерения «Человек»'; END IF;
  NEW.program_name := pos.name;
  NEW.unit_price := pos.price;
  -- Остаток программы: неотменённые заявки (включая черновики) резервируют количество.
  IF doc.contract_type = 'С фиксированной стоимостью' THEN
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
DROP TRIGGER IF EXISTS request_fill ON public.requests;
CREATE TRIGGER request_fill BEFORE INSERT OR UPDATE ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_fill();

-- ---------------------------------------------------------------------------
-- 4. Услуги заявки: копирование названия/цены, остаток, только черновик.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_service_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE req record; ctype text; pos record; used numeric;
BEGIN
  SELECT document_id, status INTO req FROM public.requests WHERE id = NEW.request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Заявка не найдена или у вас нет к ней доступа'; END IF;
  IF req.status <> 'draft' THEN RAISE EXCEPTION 'Услуги меняются только в черновике заявки'; END IF;
  SELECT contract_type INTO ctype FROM public.documents WHERE id = req.document_id;
  SELECT * INTO pos FROM public.crm_request_position(req.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция услуги не найдена в договоре'; END IF;
  IF pos.unit = 'Человек' THEN RAISE EXCEPTION 'Услуга — позиция с единицей измерения, отличной от «Человек»'; END IF;
  NEW.name := pos.name;
  NEW.unit_price := pos.price;
  IF ctype = 'С фиксированной стоимостью' THEN
    SELECT coalesce(sum(rs.quantity), 0) INTO used
      FROM public.request_services rs JOIN public.requests r ON r.id = rs.request_id
      WHERE r.document_id = req.document_id AND rs.item_id = NEW.item_id AND r.status <> 'cancelled' AND rs.id <> NEW.id;
    IF used + NEW.quantity > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток услуги «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS request_service_fill ON public.request_services;
CREATE TRIGGER request_service_fill BEFORE INSERT OR UPDATE ON public.request_services
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_service_fill();

-- Пересчёт amount при изменении услуг.
CREATE OR REPLACE FUNCTION public.crm_request_recalc() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE rid uuid;
BEGIN
  rid := coalesce(NEW.request_id, OLD.request_id);
  UPDATE public.requests
    SET amount = round(learners_count * unit_price + coalesce((SELECT sum(quantity * unit_price) FROM public.request_services WHERE request_id = rid), 0), 2),
        updated_at = now()
    WHERE id = rid;
  RETURN NULL;
END $function$;
DROP TRIGGER IF EXISTS request_recalc ON public.request_services;
CREATE TRIGGER request_recalc AFTER INSERT OR UPDATE OR DELETE ON public.request_services
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_recalc();

-- ---------------------------------------------------------------------------
-- 5. Регистрация методистом и окно методиста без цен.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_request(p_id uuid, p_reg_number text, p_reg_year integer)
RETURNS TABLE (id uuid, status text, reg_number text, reg_year integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN
    RAISE EXCEPTION 'Регистрировать заявку может методист, руководитель или администратор';
  END IF;
  IF coalesce(btrim(p_reg_number), '') = '' OR p_reg_year IS NULL THEN
    RAISE EXCEPTION 'Укажите регистрационный номер и год';
  END IF;
  RETURN QUERY
  UPDATE public.requests
    SET status = 'registered', reg_number = btrim(p_reg_number), reg_year = p_reg_year, registered_at = now(), updated_at = now()
    WHERE public.requests.id = p_id AND public.requests.status = 'submitted'
    RETURNING public.requests.id, public.requests.status, public.requests.reg_number, public.requests.reg_year;
  IF NOT FOUND THEN RAISE EXCEPTION 'Регистрировать можно только отправленную заявку'; END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.register_request(uuid, text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.methodist_requests()
RETURNS TABLE (id uuid, company text, program_name text, learners_count integer, status text, scan_name text, scan_file_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN RAISE EXCEPTION 'Недостаточно прав'; END IF;
  RETURN QUERY
  SELECT q.id, c.name, q.program_name, q.learners_count, q.status, f.name, f.id
  FROM public.requests q
  JOIN public.documents d ON d.id = q.document_id
  JOIN public.clients c ON c.id = d.client_id
  LEFT JOIN LATERAL (
    SELECT cf.id, cf.name FROM public.contract_files cf WHERE cf.request_id = q.id ORDER BY cf.created_at DESC LIMIT 1
  ) f ON true
  WHERE NOT q.demo;
END $function$;
GRANT EXECUTE ON FUNCTION public.methodist_requests() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS requests_active_staff ON public.requests;
CREATE POLICY requests_active_staff ON public.requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
DROP POLICY IF EXISTS request_services_active_staff ON public.request_services;
CREATE POLICY request_services_active_staff ON public.request_services AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));

DROP POLICY IF EXISTS requests_read ON public.requests;
CREATE POLICY requests_read ON public.requests FOR SELECT TO authenticated
USING (
  demo
  OR EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid()))
  OR (SELECT public.is_supervisor())
  OR (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role))
);
DROP POLICY IF EXISTS requests_insert ON public.requests;
CREATE POLICY requests_insert ON public.requests FOR INSERT TO authenticated
WITH CHECK (
  NOT demo
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);
DROP POLICY IF EXISTS requests_update ON public.requests;
CREATE POLICY requests_update ON public.requests FOR UPDATE TO authenticated
USING (
  NOT demo
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);
DROP POLICY IF EXISTS requests_delete ON public.requests;
CREATE POLICY requests_delete ON public.requests FOR DELETE TO authenticated
USING (
  status = 'draft'
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS request_services_read ON public.request_services;
CREATE POLICY request_services_read ON public.request_services FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.requests q WHERE q.id = request_id));
DROP POLICY IF EXISTS request_services_write ON public.request_services;
CREATE POLICY request_services_write ON public.request_services FOR ALL TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.requests q JOIN public.documents d ON d.id = q.document_id
    WHERE q.id = request_id AND q.status = 'draft' AND NOT q.demo
      AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.requests q JOIN public.documents d ON d.id = q.document_id
    WHERE q.id = request_id AND q.status = 'draft' AND NOT q.demo
      AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

COMMIT;

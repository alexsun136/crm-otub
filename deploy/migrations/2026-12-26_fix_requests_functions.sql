-- Корректировка функций после применения 2026-12-26_contract_positions.sql и
-- 2026-12-26_training_requests.sql:
-- 1) contract_positions: устранена неоднозначность имён (RETURNS TABLE vs колонки CTE) — 42702;
--    added_quantity считает только количество, добавленное соглашениями (база = 0).
-- 2) register_request / methodist_requests: проверка роли отсекает и NULL (аноним), иначе обход прав.
-- Применять к боевой БД вручную. Идемпотентно.

BEGIN;

CREATE OR REPLACE FUNCTION public.contract_positions(p_document_id uuid)
RETURNS TABLE (
  item_id uuid, name text, doc text, hours numeric, quantity numeric, price numeric,
  unit text, currency text, summa numeric,
  direction_id uuid, direction_name text, direction_order integer,
  service_order integer, service_id uuid,
  added_quantity numeric, source_number integer
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           0 AS ord, pos::integer AS seq, 0 AS source_number
    FROM public.documents d,
         jsonb_array_elements(d.items) WITH ORDINALITY AS t(elem, pos)
    WHERE d.id = p_document_id
  ),
  ag AS (
    SELECT a.id, a.number,
           row_number() OVER (ORDER BY a.number, a.date, a.created_at) AS ord
    FROM public.contract_addenda a
    WHERE a.document_id = p_document_id AND a.signed_at IS NOT NULL
  ),
  delta AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           ag.ord, 0 AS seq, ag.number AS source_number
    FROM ag
    JOIN public.contract_addenda a ON a.id = ag.id
    CROSS JOIN LATERAL jsonb_array_elements(a.items) elem
  ),
  events AS (
    SELECT base.item_id, base.name, base.doc, base.hours, base.quantity, base.price, base.unit, base.currency,
           base.direction_id, base.direction_name, base.direction_order, base.service_order, base.service_id,
           base.ord, base.seq, 0 AS added, base.source_number FROM base
    UNION ALL
    SELECT delta.item_id, delta.name, delta.doc, delta.hours, delta.quantity, delta.price, delta.unit, delta.currency,
           delta.direction_id, delta.direction_name, delta.direction_order, delta.service_order, delta.service_id,
           delta.ord, delta.seq, delta.quantity AS added, delta.source_number FROM delta
  ),
  agg AS (
    SELECT events.item_id,
      sum(events.quantity) AS quantity,
      sum(events.added) AS added_quantity,
      (array_agg(events.price ORDER BY events.ord DESC) FILTER (WHERE events.price IS NOT NULL))[1] AS price,
      (array_agg(events.name ORDER BY events.ord DESC) FILTER (WHERE events.name IS NOT NULL))[1] AS name,
      (array_agg(events.doc ORDER BY events.ord DESC) FILTER (WHERE events.doc IS NOT NULL))[1] AS doc,
      (array_agg(events.hours ORDER BY events.ord DESC) FILTER (WHERE events.hours IS NOT NULL))[1] AS hours,
      (array_agg(events.unit ORDER BY events.ord DESC) FILTER (WHERE events.unit IS NOT NULL))[1] AS unit,
      (array_agg(events.currency ORDER BY events.ord DESC) FILTER (WHERE events.currency IS NOT NULL))[1] AS currency,
      (array_agg(events.direction_id ORDER BY events.ord DESC) FILTER (WHERE events.direction_id IS NOT NULL))[1] AS direction_id,
      (array_agg(events.direction_name ORDER BY events.ord DESC) FILTER (WHERE events.direction_name IS NOT NULL))[1] AS direction_name,
      (array_agg(events.direction_order ORDER BY events.ord DESC) FILTER (WHERE events.direction_order IS NOT NULL))[1] AS direction_order,
      (array_agg(events.service_order ORDER BY events.ord DESC) FILTER (WHERE events.service_order IS NOT NULL))[1] AS service_order,
      (array_agg(events.service_id ORDER BY events.ord DESC) FILTER (WHERE events.service_id IS NOT NULL))[1] AS service_id,
      bool_or(events.ord = 0) AS in_base,
      min(events.source_number) FILTER (WHERE events.ord > 0) AS intro_number,
      min(events.ord) AS first_ord,
      min(events.seq) FILTER (WHERE events.ord = 0) AS first_seq
    FROM events GROUP BY events.item_id
  )
  SELECT agg.item_id, agg.name, coalesce(agg.doc, ''), coalesce(agg.hours, 0),
         agg.quantity, coalesce(agg.price, 0), coalesce(agg.unit, ''),
         coalesce(agg.currency, 'Рубль'), round(agg.quantity * coalesce(agg.price, 0), 2),
         agg.direction_id, agg.direction_name, agg.direction_order,
         agg.service_order, agg.service_id, agg.added_quantity,
         CASE WHEN agg.in_base THEN 0 ELSE coalesce(agg.intro_number, 0) END
  FROM agg
  ORDER BY agg.first_ord, agg.first_seq NULLS LAST, agg.name;
END $function$;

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

GRANT EXECUTE ON FUNCTION public.contract_positions(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_request(uuid, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.methodist_requests() TO authenticated, service_role;

COMMIT;

-- Позиции договора для будущих заявок.
-- 1) documents.payment_mode (режим оплаты) + обязательность перед «Подписан».
-- 2) Постоянный item_id в позициях documents.items (backfill существующих).
-- 3) contract_addenda.items (позиции соглашения) + signed_at (подписание).
-- 4) Подписанное соглашение неизменно (RLS + триггер), учитывается в позициях.
-- 5) Функция contract_positions(document_id): позиции договора с учётом
--    подписанных соглашений по порядку; права наследуются через RLS.
-- Применять к боевой БД вручную. Идемпотентно (IF NOT EXISTS / DROP IF EXISTS).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Режим оплаты договора.
-- ---------------------------------------------------------------------------
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS payment_mode text;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_payment_mode_check;
ALTER TABLE public.documents ADD CONSTRAINT documents_payment_mode_check
  CHECK (payment_mode IS NULL OR payment_mode IN
    ('prepay', 'postpay_request', 'postpay_month', 'postpay_quarter'));

-- Существующие договоры и контракты получают prepay (текущий дефолт оплаты).
-- КП режим не нужен — остаётся NULL. Новые договоры создаются с NULL и
-- обязаны указать режим до перехода в «Подписан».
UPDATE public.documents SET payment_mode = 'prepay'
  WHERE kind IN ('Договор', 'Контракт') AND payment_mode IS NULL;

CREATE OR REPLACE FUNCTION public.crm_document_payment_mode() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  -- Режим обязателен для подписанного договора; снять его у подписанного нельзя.
  IF NEW.kind = 'Договор' AND NEW.status = 'Подписан' AND NEW.payment_mode IS NULL THEN
    RAISE EXCEPTION 'Укажите режим оплаты перед подписанием договора';
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS document_payment_mode ON public.documents;
CREATE TRIGGER document_payment_mode BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.crm_document_payment_mode();

-- ---------------------------------------------------------------------------
-- 2. Постоянный item_id в позициях: заполняем существующие записи.
--    Триггер document_calculate перечитает позиции и пересчитает total тем же
--    значением; updated_at не трогаем. Порядок позиций сохраняется.
-- ---------------------------------------------------------------------------
UPDATE public.documents d
SET items = sub.items
FROM (
  SELECT d2.id, (
    SELECT jsonb_agg(
      CASE WHEN elem ? 'item_id' THEN elem
           ELSE elem || jsonb_build_object('item_id', gen_random_uuid()) END
      ORDER BY ord
    )
    FROM jsonb_array_elements(d2.items) WITH ORDINALITY AS t(elem, ord)
  ) AS items
  FROM public.documents d2
  WHERE jsonb_typeof(d2.items) = 'array' AND jsonb_array_length(d2.items) > 0
) sub
WHERE d.id = sub.id AND d.items IS DISTINCT FROM sub.items;

-- ---------------------------------------------------------------------------
-- 3. Позиции и подписание допсоглашений.
-- ---------------------------------------------------------------------------
ALTER TABLE public.contract_addenda ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]';
ALTER TABLE public.contract_addenda DROP CONSTRAINT IF EXISTS contract_addenda_items_array;
ALTER TABLE public.contract_addenda ADD CONSTRAINT contract_addenda_items_array
  CHECK (jsonb_typeof(items) = 'array');
ALTER TABLE public.contract_addenda ADD COLUMN IF NOT EXISTS signed_at date;

-- Структурная проверка позиций + неизменность после подписания (для всех ролей,
-- включая service_role). Подписание — отдельное действие: null -> дата один раз.
CREATE OR REPLACE FUNCTION public.crm_validate_addendum() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Подписанное соглашение нельзя изменить: создайте новое';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Соглашение подписывается отдельным действием после сохранения';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF jsonb_typeof(item->'item_id') <> 'string' OR length(btrim(item->>'item_id')) = 0 THEN
      RAISE EXCEPTION 'У каждой позиции соглашения должен быть item_id';
    END IF;
    IF jsonb_exists(item, 'quantity') AND (item->>'quantity')::numeric < 0 THEN
      RAISE EXCEPTION 'Добавленное количество не может быть отрицательным';
    END IF;
    IF jsonb_exists(item, 'price') AND (item->>'price')::numeric < 0 THEN
      RAISE EXCEPTION 'Цена позиции не может быть отрицательной';
    END IF;
  END LOOP;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS addendum_validate ON public.contract_addenda;
CREATE TRIGGER addendum_validate BEFORE INSERT OR UPDATE ON public.contract_addenda
  FOR EACH ROW EXECUTE FUNCTION public.crm_validate_addendum();

-- ---------------------------------------------------------------------------
-- 4. Политики соглашений: править/удалять только неподписанное; подписывать
--    (ставить signed_at) — владелец договора, руководитель, администратор.
--    Бухгалтер читает (contract_addenda_read без изменений). RESTRICTIVE
--    contract_addenda_active_staff не трогаем.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS contract_addenda_insert ON public.contract_addenda;
CREATE POLICY contract_addenda_insert ON public.contract_addenda FOR INSERT TO authenticated
WITH CHECK (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS contract_addenda_update ON public.contract_addenda;
CREATE POLICY contract_addenda_update ON public.contract_addenda FOR UPDATE TO authenticated
USING (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS contract_addenda_delete ON public.contract_addenda;
CREATE POLICY contract_addenda_delete ON public.contract_addenda FOR DELETE TO authenticated
USING (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

-- ---------------------------------------------------------------------------
-- 5. Позиции договора с учётом подписанных соглашений.
--    SECURITY INVOKER: RLS documents/contract_addenda сама ограничивает
--    видимость (менеджер — свои; бухгалтер/руководитель/админ — все; методист —
--    свои). Чужой договор -> пустой набор.
--    Количество суммируется (база + добавленное соглашениями), цена — последняя
--    по порядку соглашений (number, date, created_at). Новая позиция соглашения
--    получает собственный item_id и попадает в конец.
-- ---------------------------------------------------------------------------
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

GRANT EXECUTE ON FUNCTION public.contract_positions(uuid) TO authenticated, service_role;

COMMIT;

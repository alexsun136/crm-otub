-- ============================================================
--  Списки CRM на сервере: «Контрагенты» (этап 2.2).
--
--  Поиск и фильтры по контрагентам выполняются в БД под RLS вызывающего:
--    crm_list_match(value, term) — совпадение значения с поисковым запросом:
--      подстрока без учёта регистра; если в запросе больше 3 цифр — сравнение
--      по одним цифрам (телефоны, ИНН и т. п.);
--    crm_list_clients(search, status, employee, limit, offset) — страница
--      контрагентов: основное контактное лицо (primary, иначе первое
--      «Действует») приезжает в строке (main_contact), total — число
--      совпадений (count(*) over(), RLS применяется и к строкам, и к total).
--
--  Обе функции — SECURITY INVOKER: политики RLS вызывающего работают как при
--  обычном SELECT. Применять к боевой БД вручную. Идемпотентно.
-- ============================================================

BEGIN;

-- Прежние варианты (если сигнатура отличалась) снимаем: приложение вызывает
-- только версию ниже.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN ('crm_list_clients', 'crm_list_match')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', r.sig);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.crm_list_match(p_value text, p_term text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(p_value, '') <> ''
     AND coalesce(btrim(p_term), '') <> ''
     AND (
       position(lower(btrim(p_term)) in lower(p_value)) > 0
       OR (
         length(regexp_replace(p_term, '[^0-9]', '', 'g')) > 3
         AND position(
           regexp_replace(p_term, '[^0-9]', '', 'g')
           in regexp_replace(p_value, '[^0-9]', '', 'g')
         ) > 0
       )
     )
$$;

CREATE OR REPLACE FUNCTION public.crm_list_clients(
  p_search text DEFAULT '',
  p_status text DEFAULT '',
  p_employee_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  short_name text,
  status text,
  employee_id uuid,
  owner_id uuid,
  last_contact date,
  created_at timestamptz,
  demo boolean,
  main_contact jsonb,
  total bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH term AS (SELECT btrim(coalesce(p_search, '')) AS value)
  SELECT
    c.id, c.name, c.short_name, c.status, c.employee_id, c.owner_id,
    c.last_contact, c.created_at, c.demo,
    CASE WHEN mc.id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', mc.name,
      'phones', to_jsonb(mc.phones),
      'emails', to_jsonb(mc.emails)
    ) END AS main_contact,
    count(*) OVER () AS total
  FROM public.clients c
  -- Основное контактное лицо: primary, иначе первое «Действует» (как mainContactLink
  -- во вью); если primary нет и все связи «Уволен» — контактного лица нет.
  LEFT JOIN LATERAL (
    SELECT ct.id, ct.name, ct.phones, ct.emails
      FROM public.client_contacts cc
      JOIN public.contacts ct ON ct.id = cc.contact_id
     WHERE cc.client_id = c.id
       AND (cc.is_primary OR cc.status = 'Действует')
     ORDER BY cc.is_primary DESC, cc.created_at, cc.id
     LIMIT 1
  ) mc ON true
  CROSS JOIN term t
  WHERE (coalesce(p_status, '') = '' OR c.status = p_status)
    AND (p_employee_id IS NULL OR c.employee_id = p_employee_id)
    AND (
      t.value = ''
      OR public.crm_list_match(c.name, t.value)
      OR public.crm_list_match(c.short_name, t.value)
      OR public.crm_list_match(c.inn, t.value)
      OR public.crm_list_match(c.email, t.value)
      OR EXISTS (SELECT 1 FROM unnest(c.phones) AS ph WHERE public.crm_list_match(ph, t.value))
      OR (
        mc.id IS NOT NULL
        AND (
          public.crm_list_match(mc.name, t.value)
          OR EXISTS (SELECT 1 FROM unnest(mc.phones) AS ph WHERE public.crm_list_match(ph, t.value))
          OR EXISTS (SELECT 1 FROM unnest(mc.emails) AS em WHERE public.crm_list_match(em, t.value))
        )
      )
    )
  ORDER BY c.updated_at DESC, c.id
  LIMIT greatest(coalesce(p_limit, 10), 1)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE EXECUTE ON FUNCTION public.crm_list_match(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_match(text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.crm_list_clients(text, text, uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_clients(text, text, uuid, integer, integer) TO authenticated, service_role;

COMMIT;

-- Проверка: обе функции на месте и обе SECURITY INVOKER (security_definer = false).
SELECT p.proname, p.prosecdef AS security_definer
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN ('crm_list_clients', 'crm_list_match')
 ORDER BY p.proname;

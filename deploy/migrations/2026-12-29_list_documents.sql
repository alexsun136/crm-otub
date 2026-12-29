-- ============================================================
--  Списки CRM на сервере: «Документы» (этап 2.2).
--
--  Поиск, фильтры и порядок по документам выполняются в БД под RLS вызывающего:
--    crm_list_documents(domain, kind, search, status, limit, offset) — страница
--      документов раздела и вида (вкладка «Предложение»/«Договор»/«Контракт»):
--      поиск по номеру, контрагенту (название, короткое название) и контактному
--      лицу (crm_list_match), фильтр по статусу; в строке (doc) — сам документ
--      целиком и подписи списка (client_name, client_short_name, contact_name,
--      contact_position, proposal_number); total — число совпадений
--      (count(*) over(), RLS применяется и к строкам, и к total).
--
--  Порядок повторяет правила списка (compareDocuments / compareProposalsCreated
--  в src/lib/crm-rules.ts): КП и контракты — сначала самые свежие по created_at,
--  договоры — по номеру (год, затем номер); номера двух схем — «<n>-<год>[/…]»
--  и «КП-<год>/<n>». Нераспознанные номера (демо, произвольный номер контракта)
--  идут после распознанных и сортируются по дате, затем по тексту номера.
--
--  Функция — SECURITY INVOKER: политики RLS вызывающего работают как при
--  обычном SELECT. Использует crm_list_match из 2026-12-29_list_clients.sql.
--  Применять к боевой БД вручную. Идемпотентно.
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
     WHERE n.nspname = 'public' AND p.proname = 'crm_list_documents'
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', r.sig);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.crm_list_documents(
  p_domain text DEFAULT '',
  p_kind text DEFAULT '',
  p_search text DEFAULT '',
  p_status text DEFAULT '',
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (doc jsonb, total bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH term AS (SELECT btrim(coalesce(p_search, '')) AS value),
  base AS (
    SELECT
      d,
      cl.name AS client_name,
      cl.short_name AS client_short_name,
      ct.name AS contact_name,
      cc.position AS contact_position,
      pr.number AS proposal_number,
      -- Год и номер документа так же, как documentNumberOrder в crm-rules.ts:
      -- договор «<номер>-<год>/…» (хвост после года необязателен), КП «КП-<год>/<номер>».
      CASE
        WHEN btrim(d.number) ~ '^[0-9]+-[0-9]{4}(/|$)'
          THEN (regexp_match(btrim(d.number), '^([0-9]+)-([0-9]{4})(/|$)'))[2]::numeric
        WHEN btrim(d.number) ~ '^КП-[0-9]{4}/[0-9]+([^0-9]|$)'
          THEN (regexp_match(btrim(d.number), '^КП-([0-9]{4})/([0-9]+)([^0-9]|$)'))[1]::numeric
      END AS number_year,
      CASE
        WHEN btrim(d.number) ~ '^[0-9]+-[0-9]{4}(/|$)'
          THEN (regexp_match(btrim(d.number), '^([0-9]+)-([0-9]{4})(/|$)'))[1]::numeric
        WHEN btrim(d.number) ~ '^КП-[0-9]{4}/[0-9]+([^0-9]|$)'
          THEN (regexp_match(btrim(d.number), '^КП-([0-9]{4})/([0-9]+)([^0-9]|$)'))[2]::numeric
      END AS number_seq
    FROM public.documents d
    LEFT JOIN public.clients cl ON cl.id = d.client_id
    LEFT JOIN public.contacts ct ON ct.id = d.contact_id
    LEFT JOIN public.client_contacts cc
      ON cc.client_id = d.client_id AND cc.contact_id = d.contact_id
    LEFT JOIN public.documents pr ON pr.id = d.proposal_id
    CROSS JOIN term t
    WHERE (coalesce(p_domain, '') = '' OR d.domain = p_domain)
      AND (coalesce(p_kind, '') = '' OR d.kind = p_kind)
      AND (coalesce(p_status, '') = '' OR d.status = p_status)
      AND (
        t.value = ''
        OR public.crm_list_match(d.number, t.value)
        OR public.crm_list_match(cl.name, t.value)
        OR public.crm_list_match(cl.short_name, t.value)
        OR public.crm_list_match(ct.name, t.value)
      )
  )
  SELECT
    to_jsonb(b.d) || jsonb_build_object(
      'client_name', b.client_name,
      'client_short_name', b.client_short_name,
      'contact_name', b.contact_name,
      'contact_position', b.contact_position,
      'proposal_number', b.proposal_number
    ) AS doc,
    count(*) OVER () AS total
  FROM base b
  ORDER BY
    -- КП и контракты — сначала самые свежие по созданию; у договоров порядок по номеру.
    CASE WHEN coalesce(p_kind, '') <> 'Договор' THEN (b.d).created_at END DESC NULLS LAST,
    (b.number_year IS NULL),
    b.number_year DESC NULLS LAST,
    b.number_seq DESC NULLS LAST,
    (b.d).date DESC,
    (b.d).number,
    (b.d).id
  LIMIT greatest(coalesce(p_limit, 10), 1)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE EXECUTE ON FUNCTION public.crm_list_documents(text, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_documents(text, text, text, text, integer, integer) TO authenticated, service_role;

COMMIT;

-- Проверка: функция на месте и SECURITY INVOKER (security_definer = false).
SELECT p.proname, p.prosecdef AS security_definer
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'crm_list_documents'
 ORDER BY p.proname;

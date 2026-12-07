CREATE TABLE public.service_directions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_directions_name_key ON public.service_directions (lower(btrim(name)));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_directions TO authenticated;
GRANT ALL ON public.service_directions TO service_role;
ALTER TABLE public.service_directions ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_directions_read ON public.service_directions FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY service_directions_insert ON public.service_directions FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY service_directions_update ON public.service_directions FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY service_directions_delete ON public.service_directions FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE TABLE public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  direction_id uuid NOT NULL REFERENCES public.service_directions(id) ON DELETE RESTRICT,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('training', 'other')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 250),
  description text NOT NULL DEFAULT '',
  price numeric NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'Рубль',
  unit text NOT NULL DEFAULT 'Услуга',
  hours integer,
  issued_documents text[] NOT NULL DEFAULT '{}',
  characteristics jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX services_direction_id_idx ON public.services (direction_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
CREATE POLICY services_read ON public.services FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY services_insert ON public.services FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY services_update ON public.services FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY services_delete ON public.services FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION public.crm_validate_service()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE allowed text[] := ARRAY['Протокол проверки знания требований ОТ', 'Удостоверение о повышении квалификации', 'Диплом о профессиональной переподготовке', 'Свидетельство о профессии рабочего', 'Сертификат', 'Удостоверение'];
BEGIN
  IF TG_TABLE_NAME = 'service_directions' THEN
    NEW.name := btrim(NEW.name); NEW.updated_at := now(); RETURN NEW;
  END IF;
  NEW.name := btrim(NEW.name);
  IF TG_OP = 'INSERT' OR NEW.direction_id IS DISTINCT FROM OLD.direction_id THEN
    IF EXISTS (SELECT 1 FROM public.service_directions WHERE id = NEW.direction_id AND status = 'archived') THEN
      RAISE EXCEPTION 'Архивное направление нельзя выбрать для услуги';
    END IF;
  END IF;
  IF NEW.kind = 'training' THEN
    IF NEW.hours IS NULL OR NEW.hours < 1 THEN RAISE EXCEPTION 'Укажите количество часов обучения'; END IF;
    IF coalesce(array_length(NEW.issued_documents, 1), 0) = 0 THEN RAISE EXCEPTION 'Выберите хотя бы один выдаваемый документ'; END IF;
    IF NOT NEW.issued_documents <@ allowed THEN RAISE EXCEPTION 'Выдаваемый документ отсутствует в списке'; END IF;
  ELSE
    NEW.hours := NULL; NEW.issued_documents := '{}';
  END IF;
  IF jsonb_typeof(NEW.characteristics) <> 'array' THEN RAISE EXCEPTION 'Проверьте характеристики услуги'; END IF;
  IF btrim(NEW.currency) = '' THEN NEW.currency := 'Рубль'; END IF;
  IF btrim(NEW.unit) = '' THEN NEW.unit := CASE WHEN NEW.kind = 'training' THEN 'Человек' ELSE 'Услуга' END; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER service_directions_validate BEFORE INSERT OR UPDATE ON public.service_directions FOR EACH ROW EXECUTE FUNCTION public.crm_validate_service();
CREATE TRIGGER services_validate BEFORE INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION public.crm_validate_service();

INSERT INTO public.service_directions (name, description) VALUES
  ('Обучение', ''),
  ('Охрана труда', ''),
  ('Экология', '');

CREATE OR REPLACE FUNCTION public.validate_crm_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$ DECLARE item jsonb; s numeric:=0; BEGIN IF jsonb_array_length(NEW.items)=0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF; FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP IF length(trim(item->>'name'))=0 OR (item->>'quantity')::numeric<1 OR coalesce((item->>'hours')::numeric,0)<0 OR (item->>'price')::numeric<0 THEN RAISE EXCEPTION 'Проверьте позиции документа'; END IF; s:=s+(item->>'quantity')::numeric*(item->>'price')::numeric; END LOOP; NEW.total:=round(s,2); RETURN NEW; END $function$;
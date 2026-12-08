ALTER TABLE public.service_directions
  ADD COLUMN parent_id uuid REFERENCES public.service_directions(id) ON DELETE RESTRICT,
  ADD COLUMN training boolean NOT NULL DEFAULT false;
CREATE INDEX service_directions_parent_idx ON public.service_directions(parent_id);
DROP INDEX public.service_directions_name_key;
CREATE UNIQUE INDEX service_directions_name_key ON public.service_directions (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

CREATE OR REPLACE FUNCTION public.crm_validate_service()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  allowed text[] := ARRAY['Протокол проверки знания требований ОТ', 'Удостоверение о повышении квалификации', 'Диплом о профессиональной переподготовке', 'Свидетельство о профессии рабочего', 'Сертификат', 'Удостоверение',
    'Протокол проверки знания, удостоверения о допуске к работам на высоте', 'Личная книжка (при необходимости)', 'Свидетельство об обучении, удостоверения установленного образца (без отметок)', 'Протокол проверки знания, удостоверения о допуске к работам в ОЗП'];
  parent record; dir record;
BEGIN
  IF TG_TABLE_NAME = 'service_directions' THEN
    NEW.name := btrim(NEW.name); NEW.updated_at := now();
    IF NEW.parent_id IS NOT NULL THEN
      IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'Направление нельзя вложить в само себя'; END IF;
      SELECT parent_id, training INTO parent FROM public.service_directions WHERE id = NEW.parent_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Основное направление не найдено'; END IF;
      IF parent.parent_id IS NOT NULL THEN RAISE EXCEPTION 'Поднаправление можно добавить только в основное направление'; END IF;
      IF EXISTS (SELECT 1 FROM public.service_directions WHERE parent_id = NEW.id) THEN RAISE EXCEPTION 'У направления есть поднаправления, его нельзя вложить в другое'; END IF;
      -- A sub-direction follows its parent: only «Обучение» and what is inside it carry hours and issued documents.
      NEW.training := parent.training;
    END IF;
    RETURN NEW;
  END IF;
  NEW.name := btrim(NEW.name);
  SELECT status, training INTO dir FROM public.service_directions WHERE id = NEW.direction_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Направление не найдено'; END IF;
  IF TG_OP = 'INSERT' OR NEW.direction_id IS DISTINCT FROM OLD.direction_id THEN
    IF dir.status = 'archived' THEN RAISE EXCEPTION 'Архивное направление нельзя выбрать для услуги'; END IF;
  END IF;
  NEW.kind := CASE WHEN dir.training THEN 'training' ELSE 'other' END;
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
END $function$;

UPDATE public.service_directions SET training = true WHERE id = '9b650a46-bf0d-47b6-8644-811412c2e2ea';
INSERT INTO public.service_directions (name, parent_id)
SELECT n, '9b650a46-bf0d-47b6-8644-811412c2e2ea'::uuid FROM unnest(ARRAY[
  'Обучение по охране труда', 'Обучение работам на высоте', 'Обучение работам в ОЗП', 'Эксплуатация оборудования, работающего под давлением',
  'Пожарная безопасность', 'Безопасность дорожного движения', 'Электробезопасность', 'Экология', 'Радиационная безопасность',
  'Промышленная безопасность', 'Гражданская оборона', 'Антитеррористическая защищенность', 'Рабочие профессии', 'Другие программы']) WITH ORDINALITY AS t(n, ord)
WHERE EXISTS (SELECT 1 FROM public.service_directions WHERE id = '9b650a46-bf0d-47b6-8644-811412c2e2ea')
ORDER BY ord;
CREATE OR REPLACE FUNCTION public.framework_service_directions() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE item jsonb; result jsonb := '[]'::jsonb; d public.service_directions; svc public.services; parent_number bigint;
BEGIN
 IF NEW.kind <> 'Договор' OR NEW.contract_type <> 'Рамочный' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND NEW.items IS NOT DISTINCT FROM OLD.items THEN RETURN NEW; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  d := NULL; svc := NULL;
  IF coalesce(item->>'service_id','') <> '' THEN SELECT * INTO svc FROM public.services WHERE id = (item->>'service_id')::uuid; END IF;
  IF coalesce(item->>'direction_id','') <> '' THEN SELECT * INTO d FROM public.service_directions WHERE id = (item->>'direction_id')::uuid;
  ELSIF svc.id IS NOT NULL THEN SELECT * INTO d FROM public.service_directions WHERE id = svc.direction_id;
  END IF;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Выберите направление для каждой услуги рамочного договора'; END IF;
  IF svc.id IS NOT NULL AND svc.direction_id <> d.id THEN RAISE EXCEPTION 'Направление не соответствует услуге справочника'; END IF;
  SELECT number INTO parent_number FROM public.service_directions WHERE id = d.parent_id;
  result := result || jsonb_build_array(item || jsonb_build_object('direction_id', d.id, 'direction_name', d.name, 'direction_order', coalesce(parent_number, d.number) * 1000000 + CASE WHEN d.parent_id IS NULL THEN 0 ELSE d.number END, 'service_order', coalesce(svc.number, 2147483647)));
 END LOOP;
 NEW.items := result; RETURN NEW;
END $$;
CREATE TRIGGER framework_service_directions BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.framework_service_directions();
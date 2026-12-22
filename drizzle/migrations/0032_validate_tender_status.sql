ALTER TABLE public.documents ADD CONSTRAINT documents_tender_status_check CHECK (kind <> 'Контракт' OR status IN ('Действует', 'Исполнен'));
CREATE OR REPLACE FUNCTION public.crm_validate_tender_items() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE item jsonb;
BEGIN
 IF NEW.kind <> 'Контракт' THEN RETURN NEW; END IF;
 IF jsonb_array_length(NEW.items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Добавьте от 1 до 100 услуг'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR char_length(btrim(item->>'name')) NOT BETWEEN 1 AND 1000 OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'price') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Проверьте наименование, количество и цену услуг контракта'; END IF;
  IF (item->>'quantity')::numeric < 1 OR (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric) OR (item->>'price')::numeric < 0 THEN RAISE EXCEPTION 'Количество должно быть целым и не меньше 1, цена не может быть отрицательной'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER b_tender_items BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_validate_tender_items();
ALTER TABLE public.documents ADD COLUMN contract_type text NOT NULL DEFAULT '';
UPDATE public.documents SET contract_type = 'С фиксированной стоимостью' WHERE kind = 'Договор';

-- A framework contract names services and prices only: no quantities, no total, and it may have no services at all.
CREATE OR REPLACE FUNCTION public.validate_crm_document() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb; s numeric := 0; framework boolean;
BEGIN
  IF NEW.kind <> 'Договор' THEN NEW.contract_type := '';
  ELSIF NEW.contract_type NOT IN ('Рамочный', 'С фиксированной стоимостью') THEN RAISE EXCEPTION 'Выберите вид договора';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'Договор' AND NEW.kind = 'Договор' AND NEW.contract_type IS DISTINCT FROM OLD.contract_type THEN
    RAISE EXCEPTION 'Вид договора выбирается при создании и не меняется';
  END IF;
  framework := NEW.kind = 'Договор' AND NEW.contract_type = 'Рамочный';
  IF framework AND (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id)
     AND EXISTS (SELECT 1 FROM public.clients WHERE id = NEW.client_id AND type = 'Физическое лицо') THEN
    RAISE EXCEPTION 'Рамочный договор заключается только с организацией или индивидуальным предпринимателем';
  END IF;
  IF NOT framework AND jsonb_array_length(NEW.items) = 0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF length(trim(item->>'name')) = 0 OR coalesce((item->>'hours')::numeric, 0) < 0 OR (item->>'price')::numeric < 0
       OR (framework AND (item->>'quantity')::numeric <> 0) OR (NOT framework AND (item->>'quantity')::numeric < 1) THEN
      RAISE EXCEPTION 'Проверьте позиции документа';
    END IF;
    s := s + (item->>'quantity')::numeric * (item->>'price')::numeric;
  END LOOP;
  NEW.total := round(s, 2);
  RETURN NEW;
END $function$;

ALTER TABLE public.documents ADD CONSTRAINT documents_contract_type_check CHECK ((kind = 'Договор' AND contract_type IN ('Рамочный', 'С фиксированной стоимостью')) OR (kind <> 'Договор' AND contract_type = ''));

-- Templates may be meant for one kind of contract; none marked = any kind.
ALTER TABLE public.document_templates ADD COLUMN contract_types text[] NOT NULL DEFAULT '{}' CHECK (contract_types <@ ARRAY['Рамочный', 'С фиксированной стоимостью']);
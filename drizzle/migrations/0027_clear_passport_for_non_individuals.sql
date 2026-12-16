CREATE OR REPLACE FUNCTION public.crm_normalize_client()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.type = 'Компания' THEN NEW.type := 'Организация'; ELSIF NEW.type = 'Частное лицо' THEN NEW.type := 'Физическое лицо'; END IF;
  IF cardinality(NEW.phones) > 0 THEN NEW.phone := NEW.phones[1];
  ELSIF NEW.phone <> '' AND (TG_OP = 'INSERT' OR NEW.phone IS DISTINCT FROM OLD.phone) THEN NEW.phones := ARRAY[public.crm_format_phone(NEW.phone)];
  END IF;
  IF NEW.type = 'Организация' THEN
    IF NEW.actual_same THEN NEW.actual_address := NEW.address; END IF;
    IF NEW.postal_same THEN NEW.postal_address := NEW.address; END IF;
  ELSE NEW.actual_same := false; NEW.postal_same := false;
  END IF;
  IF NEW.type <> 'Физическое лицо' THEN
    NEW.passport_series := '';
    NEW.passport_number := '';
    NEW.passport_issued_by := '';
    NEW.passport_issue_date := NULL;
    NEW.passport_department_code := '';
    NEW.birth_date := NULL;
  END IF;
  RETURN NEW;
END $function$;

UPDATE public.clients
SET passport_series = '', passport_number = '', passport_issued_by = '', passport_issue_date = NULL, passport_department_code = '', birth_date = NULL
WHERE type <> 'Физическое лицо';
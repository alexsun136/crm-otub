CREATE OR REPLACE FUNCTION public.crm_enforce_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE emp_user uuid; cl record; caller uuid := (select auth.uid()); sup boolean; check_client boolean := false; direct boolean := pg_trigger_depth() = 1;
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  sup := coalesce((select auth.role()), '') NOT IN ('authenticated', 'anon')
         OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = caller AND role IN ('admin', 'leader'));
  IF TG_TABLE_NAME IN ('clients', 'deals', 'tasks', 'documents') THEN
    SELECT user_id INTO emp_user FROM public.employees WHERE id = NEW.employee_id AND NOT demo;
    IF emp_user IS NULL THEN RAISE EXCEPTION 'Ответственный сотрудник недоступен'; END IF;
    IF NOT sup AND emp_user <> caller THEN RAISE EXCEPTION 'Менеджер может назначить ответственным только себя'; END IF;
    NEW.owner_id := emp_user;
  END IF;
  IF TG_TABLE_NAME = 'clients' THEN RETURN NEW; END IF;
  IF NEW.client_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN check_client := true;
    ELSIF NEW.client_id IS DISTINCT FROM OLD.client_id THEN check_client := true;
    END IF;
    IF check_client THEN
      SELECT owner_id, demo INTO cl FROM public.clients WHERE id = NEW.client_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      -- Nested calls come from our own triggers, which already passed these checks.
      IF direct THEN
        IF cl.demo THEN RAISE EXCEPTION 'Демонстрационный контрагент доступен только для просмотра'; END IF;
        IF NOT sup AND cl.owner_id IS DISTINCT FROM caller THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      END IF;
      IF TG_TABLE_NAME IN ('contacts', 'interactions', 'client_contacts', 'client_files') THEN NEW.owner_id := cl.owner_id; END IF;
    END IF;
  END IF;
  -- Field access must stay inside this branch: other tables have no contact_id.
  IF TG_TABLE_NAME = 'client_contacts' THEN
    IF direct AND NOT sup THEN
      IF TG_OP = 'UPDATE' THEN
        IF NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id THEN RETURN NEW; END IF;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = NEW.contact_id AND NOT c.demo AND (c.owner_id = caller OR EXISTS (SELECT 1 FROM public.client_contacts l WHERE l.contact_id = c.id AND l.owner_id = caller))) THEN
        RAISE EXCEPTION 'Контакт недоступен';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
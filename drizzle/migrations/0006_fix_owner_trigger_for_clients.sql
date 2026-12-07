CREATE OR REPLACE FUNCTION public.crm_enforce_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE emp_user uuid; cl record; caller uuid := (select auth.uid()); sup boolean; check_client boolean := false;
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
      IF cl.demo THEN RAISE EXCEPTION 'Демонстрационный контрагент доступен только для просмотра'; END IF;
      IF NOT sup AND cl.owner_id IS DISTINCT FROM caller THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      IF TG_TABLE_NAME IN ('contacts', 'interactions') THEN NEW.owner_id := cl.owner_id; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_enforce_owner() FROM PUBLIC, anon, authenticated;
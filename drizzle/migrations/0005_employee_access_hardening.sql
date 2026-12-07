ALTER TABLE public.employees ADD COLUMN active boolean NOT NULL DEFAULT true;
REVOKE UPDATE ON public.employees FROM authenticated;
GRANT UPDATE (name, phone) ON public.employees TO authenticated;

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
  IF TG_TABLE_NAME <> 'clients' AND NEW.client_id IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.crm_sync_client_children() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    UPDATE public.contacts SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
    UPDATE public.interactions SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.crm_protect_roles() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF OLD.user_id = (select auth.uid()) THEN RAISE EXCEPTION 'Нельзя изменить собственную роль'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'Роль нельзя передать другой учётной записи'; END IF;
    IF OLD.role = 'admin' AND NEW.role <> 'admin' AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE role = 'admin' AND user_id <> OLD.user_id) THEN RAISE EXCEPTION 'В системе должен остаться хотя бы один администратор'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.role = 'admin' AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE role = 'admin' AND user_id <> OLD.user_id) THEN RAISE EXCEPTION 'В системе должен остаться хотя бы один администратор'; END IF;
  RETURN OLD;
END $$;

REVOKE EXECUTE ON FUNCTION public.crm_enforce_owner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_sync_client_children() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_protect_roles() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.deals FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.interactions FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_client_children AFTER UPDATE OF owner_id ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_sync_client_children();
CREATE TRIGGER crm_role_guard BEFORE UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.crm_protect_roles();
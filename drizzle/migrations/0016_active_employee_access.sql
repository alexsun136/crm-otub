CREATE FUNCTION public.crm_is_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees WHERE user_id = (SELECT auth.uid()) AND active AND NOT demo)
$$;
REVOKE EXECUTE ON FUNCTION public.crm_is_active() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.crm_is_active() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_supervisor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.crm_is_active() AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader'))
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (auth.role() = 'service_role'
          OR (public.crm_is_active() AND (_user_id = (select auth.uid()) OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader')))))
     AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','contacts','client_contacts','client_files','deals','tasks','documents','interactions','employees','profiles','user_roles','directories','service_directions','services'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()))', t || '_active_staff', t);
  END LOOP;
END $$;

DROP POLICY directories_read ON public.directories;
CREATE POLICY directories_read ON public.directories FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));
DROP POLICY service_directions_read ON public.service_directions;
CREATE POLICY service_directions_read ON public.service_directions FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));
DROP POLICY services_read ON public.services;
CREATE POLICY services_read ON public.services FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));

DROP POLICY crm_client_files_read ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
DROP POLICY crm_client_files_insert ON storage.objects;
CREATE POLICY crm_client_files_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
DROP POLICY crm_client_files_delete ON storage.objects;
CREATE POLICY crm_client_files_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
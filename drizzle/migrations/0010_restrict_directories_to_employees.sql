DROP POLICY directories_read ON public.directories;
REVOKE SELECT ON public.directories FROM anon;
CREATE POLICY directories_read ON public.directories
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);
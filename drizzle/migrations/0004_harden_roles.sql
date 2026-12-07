CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT (_user_id = (select auth.uid()) OR auth.role() = 'service_role' OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader'))) AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $function$;

CREATE OR REPLACE FUNCTION public.create_employee_profile()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ BEGIN INSERT INTO public.profiles(id,display_name) VALUES(NEW.id,coalesce(nullif(NEW.raw_user_meta_data->>'display_name',''),nullif(NEW.raw_user_meta_data->>'name',''),split_part(NEW.email,'@',1))); INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'manager'::public.app_role); INSERT INTO public.employees(user_id,name,email) SELECT NEW.id,display_name,coalesce(NEW.email,'') FROM public.profiles WHERE id=NEW.id; RETURN NEW; END $function$;
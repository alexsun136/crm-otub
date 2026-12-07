DROP TRIGGER IF EXISTS crm_client_children ON public.clients;
CREATE TRIGGER crm_client_children AFTER UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_sync_client_children();
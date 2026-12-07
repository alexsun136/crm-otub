ALTER TABLE public.clients DROP CONSTRAINT clients_status_check;
ALTER TABLE public.deals DROP CONSTRAINT deals_stage_check;
ALTER TABLE public.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE public.documents DROP CONSTRAINT documents_status_check;
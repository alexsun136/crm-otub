ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS general_director text NOT NULL DEFAULT ''::text;
COMMENT ON COLUMN public.clients.general_director IS 'ФИО генерального директора контрагента';
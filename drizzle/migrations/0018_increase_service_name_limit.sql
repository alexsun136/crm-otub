ALTER TABLE public.services DROP CONSTRAINT services_name_check;
ALTER TABLE public.services ADD CONSTRAINT services_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 1000);
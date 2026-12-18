ALTER TABLE public.documents ADD COLUMN contract_text jsonb NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN text_revision integer NOT NULL DEFAULT 0;
ALTER TABLE public.documents ADD CONSTRAINT contract_text_shape CHECK (jsonb_typeof(contract_text) = 'object' AND octet_length(contract_text::text) <= 300000);
CREATE FUNCTION public.crm_contract_text_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN
IF TG_OP = 'INSERT' THEN NEW.text_revision := 0; ELSE NEW.text_revision := OLD.text_revision + CASE WHEN NEW.contract_text IS DISTINCT FROM OLD.contract_text THEN 1 ELSE 0 END; END IF;
IF NEW.kind <> 'Договор' THEN NEW.contract_text := '{}'::jsonb; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER contract_text_revision BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_contract_text_revision();
COMMENT ON COLUMN public.documents.contract_text IS 'Individual numbered clause edits bound to template id and version; validated against the original template by server code before save and generation.';
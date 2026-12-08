CREATE TABLE public.document_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  category text NOT NULL DEFAULT 'Предложение' CHECK (category IN ('Предложение','Договор')),
  domains text[] NOT NULL DEFAULT '{training}' CHECK (cardinality(domains) >= 1 AND domains <@ ARRAY['training','safety']),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  file_path text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  variables text[] NOT NULL DEFAULT '{}',
  required_vars text[] NOT NULL DEFAULT '{}',
  file_name_pattern text NOT NULL DEFAULT '' CHECK (char_length(file_name_pattern) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_templates_active_file CHECK (status <> 'active' OR file_path <> '')
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_templates TO authenticated;
GRANT ALL ON public.document_templates TO service_role;
ALTER TABLE public.document_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_templates_active_staff ON public.document_templates AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY document_templates_read ON public.document_templates FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));
CREATE POLICY document_templates_insert ON public.document_templates FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY document_templates_update ON public.document_templates FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY document_templates_delete ON public.document_templates FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

ALTER TABLE public.documents
  ADD COLUMN template_id uuid REFERENCES public.document_templates(id) ON DELETE SET NULL,
  ADD COLUMN valid_days integer NOT NULL DEFAULT 60 CHECK (valid_days BETWEEN 1 AND 3650),
  ADD COLUMN vat_text text NOT NULL DEFAULT 'в том числе НДС 5%' CHECK (char_length(vat_text) <= 200);
CREATE INDEX documents_template_idx ON public.documents(template_id);

-- Generated files are written only by server code (service role) after it has read the document as the user.
CREATE TABLE public.document_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version >= 1),
  template_id uuid REFERENCES public.document_templates(id) ON DELETE SET NULL,
  template_name text NOT NULL DEFAULT '',
  template_version integer NOT NULL DEFAULT 1,
  file_path text NOT NULL,
  file_name text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version)
);
CREATE INDEX document_files_template_idx ON public.document_files(template_id);
GRANT SELECT ON public.document_files TO authenticated;
GRANT ALL ON public.document_files TO service_role;
ALTER TABLE public.document_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_files_active_staff ON public.document_files AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY document_files_read ON public.document_files FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo));

-- Proposal numbers: КП-<year>/<4 digits>, counted per year. The counter is reachable only through the trigger.
CREATE TABLE public.document_counters (year integer PRIMARY KEY, value integer NOT NULL DEFAULT 0);
GRANT ALL ON public.document_counters TO service_role;
ALTER TABLE public.document_counters ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.crm_number_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE y integer := extract(year FROM NEW.date)::integer; n integer;
BEGIN
  IF NEW.kind = 'Предложение' AND NOT NEW.demo THEN
    INSERT INTO public.document_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := 'КП-' || y || '/' || lpad(n::text, 4, '0');
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_number_proposal() FROM public, anon, authenticated;
CREATE TRIGGER a_document_number BEFORE INSERT ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_number_proposal();
-- The number of an issued proposal never changes afterwards.
CREATE FUNCTION public.crm_keep_proposal_number() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN IF OLD.kind = 'Предложение' AND NOT OLD.demo THEN NEW.number := OLD.number; NEW.kind := OLD.kind; END IF; RETURN NEW; END $$;
CREATE TRIGGER a_document_number_keep BEFORE UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_keep_proposal_number();
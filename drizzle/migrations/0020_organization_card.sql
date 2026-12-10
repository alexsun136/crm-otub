CREATE TABLE public.organization (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 500),
  short_name text NOT NULL DEFAULT '' CHECK (char_length(short_name) <= 250),
  inn text NOT NULL DEFAULT '' CHECK (inn ~ '^(\d{10}|\d{12})?$'),
  kpp text NOT NULL DEFAULT '' CHECK (kpp ~ '^(\d{9})?$'),
  ogrn text NOT NULL DEFAULT '' CHECK (ogrn ~ '^(\d{13}|\d{15})?$'),
  okved text NOT NULL DEFAULT '' CHECK (char_length(okved) <= 250),
  okpo text NOT NULL DEFAULT '' CHECK (okpo ~ '^(\d{8}|\d{10})?$'),
  legal_address text NOT NULL DEFAULT '' CHECK (char_length(legal_address) <= 3000),
  actual_address text NOT NULL DEFAULT '' CHECK (char_length(actual_address) <= 3000),
  postal_address text NOT NULL DEFAULT '' CHECK (char_length(postal_address) <= 3000),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 40),
  extra_phones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(extra_phones) <= 10),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 250),
  extra_emails text[] NOT NULL DEFAULT '{}' CHECK (cardinality(extra_emails) <= 10),
  website text NOT NULL DEFAULT '' CHECK (char_length(website) <= 250),
  contact_comment text NOT NULL DEFAULT '' CHECK (char_length(contact_comment) <= 3000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organization_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank text NOT NULL CHECK (char_length(btrim(bank)) BETWEEN 1 AND 250),
  bik text NOT NULL CHECK (bik ~ '^\d{9}$'),
  account text NOT NULL CHECK (account ~ '^\d{20}$'),
  correspondent_account text NOT NULL DEFAULT '' CHECK (correspondent_account ~ '^(\d{20})?$'),
  is_primary boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organization_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL CHECK (char_length(btrim(number)) BETWEEN 1 AND 250),
  issued_on date,
  authority text NOT NULL DEFAULT '' CHECK (char_length(authority) <= 500),
  valid_until date,
  status text NOT NULL DEFAULT 'Действует' CHECK (status IN ('Действует','Приостановлена','Прекращена','Архивная')),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 3000),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organization_license_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id uuid NOT NULL REFERENCES public.organization_licenses(id) ON DELETE CASCADE,
  name text NOT NULL,
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  mime text NOT NULL DEFAULT '',
  uploaded_by uuid,
  uploaded_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX organization_license_files_license_idx ON public.organization_license_files(license_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization, public.organization_accounts, public.organization_licenses, public.organization_license_files TO authenticated;
GRANT ALL ON public.organization, public.organization_accounts, public.organization_licenses, public.organization_license_files TO service_role;
ALTER TABLE public.organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_license_files ENABLE ROW LEVEL SECURITY;

-- The card is admin-only; other employees get its values only inside documents built by server code.
CREATE POLICY organization_active_staff ON public.organization AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY organization_admin ON public.organization FOR ALL TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY organization_accounts_active_staff ON public.organization_accounts AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY organization_accounts_admin ON public.organization_accounts FOR ALL TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY organization_licenses_active_staff ON public.organization_licenses AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY organization_licenses_admin ON public.organization_licenses FOR ALL TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY organization_license_files_active_staff ON public.organization_license_files AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY organization_license_files_admin ON public.organization_license_files FOR ALL TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- Only one bank account is the main one and only one licence is used in documents by default.
CREATE FUNCTION public.crm_single_organization_default() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'organization_accounts' THEN
    IF NEW.is_primary THEN UPDATE public.organization_accounts SET is_primary = false WHERE id <> NEW.id AND is_primary; END IF;
  ELSE
    IF NEW.is_default THEN UPDATE public.organization_licenses SET is_default = false WHERE id <> NEW.id AND is_default; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER organization_accounts_primary BEFORE INSERT OR UPDATE ON public.organization_accounts FOR EACH ROW EXECUTE FUNCTION public.crm_single_organization_default();
CREATE TRIGGER organization_licenses_default BEFORE INSERT OR UPDATE ON public.organization_licenses FOR EACH ROW EXECUTE FUNCTION public.crm_single_organization_default();

INSERT INTO public.organization (id) VALUES (true);
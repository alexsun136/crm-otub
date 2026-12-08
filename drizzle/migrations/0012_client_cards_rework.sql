-- ===== Clients: card number, types, new fields =====
ALTER TABLE public.clients
  ADD COLUMN number bigint,
  ADD COLUMN phones text[] NOT NULL DEFAULT '{}',
  ADD COLUMN person_name text NOT NULL DEFAULT '',
  ADD COLUMN name_genitive text NOT NULL DEFAULT '',
  ADD COLUMN director_genitive text NOT NULL DEFAULT '',
  ADD COLUMN director_position text NOT NULL DEFAULT '',
  ADD COLUMN director_position_genitive text NOT NULL DEFAULT '',
  ADD COLUMN acts_on_basis text NOT NULL DEFAULT '',
  ADD COLUMN website text NOT NULL DEFAULT '',
  ADD COLUMN poa_number text NOT NULL DEFAULT '',
  ADD COLUMN poa_date date,
  ADD COLUMN poa_valid_until date,
  ADD COLUMN actual_address text NOT NULL DEFAULT '',
  ADD COLUMN postal_address text NOT NULL DEFAULT '',
  ADD COLUMN actual_same boolean NOT NULL DEFAULT false,
  ADD COLUMN postal_same boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.crm_format_phone(_p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN d ~ '^[78]\d{10}$' THEN format('+7 (%s) %s-%s-%s', substr(d,2,3), substr(d,5,3), substr(d,8,2), substr(d,10,2))
    WHEN d ~ '^\d{10}$' THEN format('+7 (%s) %s-%s-%s', substr(d,1,3), substr(d,4,3), substr(d,7,2), substr(d,9,2))
    ELSE trim(coalesce(_p, '')) END
  FROM (SELECT regexp_replace(coalesce(_p, ''), '\D', '', 'g') AS d) s
$$;

ALTER TABLE public.clients DROP CONSTRAINT clients_type_check;
UPDATE public.clients c SET
  number = s.n,
  type = CASE c.type WHEN 'Компания' THEN 'Организация' WHEN 'Частное лицо' THEN 'Физическое лицо' ELSE c.type END,
  phones = CASE WHEN trim(c.phone) <> '' THEN ARRAY[public.crm_format_phone(c.phone)] ELSE '{}' END
FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM public.clients) s WHERE s.id = c.id;
ALTER TABLE public.clients ADD CONSTRAINT clients_type_check CHECK (type IN ('Организация', 'Индивидуальный предприниматель', 'Физическое лицо'));
ALTER TABLE public.clients ALTER COLUMN type SET DEFAULT 'Организация';
ALTER TABLE public.clients ALTER COLUMN number SET NOT NULL;
ALTER TABLE public.clients ALTER COLUMN number ADD GENERATED ALWAYS AS IDENTITY;
SELECT setval(pg_get_serial_sequence('public.clients', 'number'), greatest((SELECT max(number) FROM public.clients), 1), EXISTS (SELECT 1 FROM public.clients));
CREATE UNIQUE INDEX clients_number_key ON public.clients(number);
CREATE INDEX clients_inn_idx ON public.clients(inn) WHERE inn <> '';

CREATE FUNCTION public.crm_normalize_client() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.type = 'Компания' THEN NEW.type := 'Организация'; ELSIF NEW.type = 'Частное лицо' THEN NEW.type := 'Физическое лицо'; END IF;
  IF cardinality(NEW.phones) > 0 THEN NEW.phone := NEW.phones[1];
  ELSIF NEW.phone <> '' AND (TG_OP = 'INSERT' OR NEW.phone IS DISTINCT FROM OLD.phone) THEN NEW.phones := ARRAY[public.crm_format_phone(NEW.phone)];
  END IF;
  IF NEW.type = 'Организация' THEN
    IF NEW.actual_same THEN NEW.actual_address := NEW.address; END IF;
    IF NEW.postal_same THEN NEW.postal_address := NEW.address; END IF;
  ELSE NEW.actual_same := false; NEW.postal_same := false;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clients_normalize BEFORE INSERT OR UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_normalize_client();

-- ===== Contacts: one person, many clients =====
ALTER TABLE public.contacts
  ADD COLUMN phones text[] NOT NULL DEFAULT '{}',
  ADD COLUMN emails text[] NOT NULL DEFAULT '{}',
  ADD COLUMN person_client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX contacts_person_client_key ON public.contacts(person_client_id) WHERE person_client_id IS NOT NULL;
COMMENT ON COLUMN public.contacts.position IS 'DEPRECATED: replaced by client_contacts.position';
COMMENT ON COLUMN public.contacts.client_id IS 'Client the contact was created from; all links live in client_contacts';
COMMENT ON COLUMN public.clients.contact_name IS 'DEPRECATED: replaced by client_contacts';

CREATE TABLE public.client_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  position text NOT NULL DEFAULT '',
  is_primary boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'Действует' CHECK (status IN ('Действует', 'Уволен')),
  owner_id uuid,
  demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, contact_id)
);
CREATE INDEX client_contacts_contact_idx ON public.client_contacts(contact_id);
CREATE UNIQUE INDEX client_contacts_primary_key ON public.client_contacts(client_id) WHERE is_primary;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_contacts TO authenticated;
GRANT SELECT ON public.client_contacts TO anon;
GRANT ALL ON public.client_contacts TO service_role;
ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_contacts_demo ON public.client_contacts FOR SELECT TO anon USING (demo);
CREATE POLICY client_contacts_read ON public.client_contacts FOR SELECT TO authenticated USING (demo OR owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()));
CREATE POLICY client_contacts_insert ON public.client_contacts FOR INSERT TO authenticated WITH CHECK (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));
CREATE POLICY client_contacts_update ON public.client_contacts FOR UPDATE TO authenticated USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))) WITH CHECK (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));
CREATE POLICY client_contacts_delete ON public.client_contacts FOR DELETE TO authenticated USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));

UPDATE public.contacts SET
  phones = CASE WHEN trim(phone) <> '' THEN ARRAY[public.crm_format_phone(phone)] ELSE '{}' END,
  emails = CASE WHEN trim(email) <> '' THEN ARRAY[trim(email)] ELSE '{}' END;
INSERT INTO public.client_contacts (client_id, contact_id, position, owner_id, demo)
  SELECT client_id, id, position, owner_id, demo FROM public.contacts;

-- A contact is visible to whoever owns any client it is linked to.
DROP POLICY contacts_read ON public.contacts;
DROP POLICY contacts_update ON public.contacts;
DROP POLICY contacts_delete ON public.contacts;
CREATE POLICY contacts_read ON public.contacts FOR SELECT TO authenticated USING (demo OR owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()) OR EXISTS (SELECT 1 FROM public.client_contacts l WHERE l.contact_id = contacts.id AND l.owner_id = (SELECT auth.uid())));
CREATE POLICY contacts_update ON public.contacts FOR UPDATE TO authenticated
  USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()) OR EXISTS (SELECT 1 FROM public.client_contacts l WHERE l.contact_id = contacts.id AND l.owner_id = (SELECT auth.uid()))))
  WITH CHECK (NOT demo);
CREATE POLICY contacts_delete ON public.contacts FOR DELETE TO authenticated USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));

-- ===== Deal and document participants =====
ALTER TABLE public.deals ADD COLUMN contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL;
ALTER TABLE public.documents ADD COLUMN contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL;

-- ===== Client files =====
CREATE TABLE public.client_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  owner_id uuid,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  path text NOT NULL UNIQUE,
  size bigint NOT NULL DEFAULT 0 CHECK (size >= 0),
  mime text NOT NULL DEFAULT '',
  uploaded_by uuid,
  demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_files_client_idx ON public.client_files(client_id);
GRANT SELECT, INSERT, DELETE ON public.client_files TO authenticated;
GRANT ALL ON public.client_files TO service_role;
ALTER TABLE public.client_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_files_read ON public.client_files FOR SELECT TO authenticated USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));
CREATE POLICY client_files_insert ON public.client_files FOR INSERT TO authenticated WITH CHECK (NOT demo AND uploaded_by = (SELECT auth.uid()) AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));
CREATE POLICY client_files_delete ON public.client_files FOR DELETE TO authenticated USING (NOT demo AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())));

CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(name))[1] AND NOT c.demo));

-- ===== Ownership rules for the new tables =====
CREATE OR REPLACE FUNCTION public.crm_enforce_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE emp_user uuid; cl record; caller uuid := (select auth.uid()); sup boolean; check_client boolean := false; direct boolean := pg_trigger_depth() = 1;
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  sup := coalesce((select auth.role()), '') NOT IN ('authenticated', 'anon')
         OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = caller AND role IN ('admin', 'leader'));
  IF TG_TABLE_NAME IN ('clients', 'deals', 'tasks', 'documents') THEN
    SELECT user_id INTO emp_user FROM public.employees WHERE id = NEW.employee_id AND NOT demo;
    IF emp_user IS NULL THEN RAISE EXCEPTION 'Ответственный сотрудник недоступен'; END IF;
    IF NOT sup AND emp_user <> caller THEN RAISE EXCEPTION 'Менеджер может назначить ответственным только себя'; END IF;
    NEW.owner_id := emp_user;
  END IF;
  IF TG_TABLE_NAME = 'clients' THEN RETURN NEW; END IF;
  IF NEW.client_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN check_client := true;
    ELSIF NEW.client_id IS DISTINCT FROM OLD.client_id THEN check_client := true;
    END IF;
    IF check_client THEN
      SELECT owner_id, demo INTO cl FROM public.clients WHERE id = NEW.client_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      -- Nested calls come from our own triggers, which already passed these checks.
      IF direct THEN
        IF cl.demo THEN RAISE EXCEPTION 'Демонстрационный контрагент доступен только для просмотра'; END IF;
        IF NOT sup AND cl.owner_id IS DISTINCT FROM caller THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      END IF;
      IF TG_TABLE_NAME IN ('contacts', 'interactions', 'client_contacts', 'client_files') THEN NEW.owner_id := cl.owner_id; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'client_contacts' AND direct AND NOT sup AND (TG_OP = 'INSERT' OR NEW.contact_id IS DISTINCT FROM OLD.contact_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = NEW.contact_id AND NOT c.demo AND (c.owner_id = caller OR EXISTS (SELECT 1 FROM public.client_contacts l WHERE l.contact_id = c.id AND l.owner_id = caller))) THEN
      RAISE EXCEPTION 'Контакт недоступен';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.client_contacts FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.client_files FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();

-- Children follow the client's owner; a contact created from a person-client mirrors that card.
CREATE OR REPLACE FUNCTION public.crm_sync_client_children() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE person text;
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    UPDATE public.contacts SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
    UPDATE public.interactions SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
    UPDATE public.client_contacts SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
    UPDATE public.client_files SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
  END IF;
  person := left(trim(CASE WHEN NEW.type = 'Индивидуальный предприниматель' AND trim(NEW.person_name) <> '' THEN NEW.person_name ELSE NEW.name END), 120);
  UPDATE public.contacts SET name = person, phones = NEW.phones, phone = coalesce(NEW.phones[1], ''),
    emails = CASE WHEN NEW.email <> '' THEN ARRAY[NEW.email] ELSE '{}'::text[] END, email = NEW.email
  WHERE person_client_id = NEW.id AND NOT demo
    AND (name, phones, email) IS DISTINCT FROM (person, NEW.phones, NEW.email);
  RETURN NULL;
END $function$;

-- Every new contact is linked to the client it was created from.
CREATE FUNCTION public.crm_contact_link() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.client_contacts (client_id, contact_id, position, owner_id, demo)
  VALUES (NEW.client_id, NEW.id, NEW.position, NEW.owner_id, NEW.demo) ON CONFLICT (client_id, contact_id) DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER contacts_link AFTER INSERT ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.crm_contact_link();

-- Only one primary contact per client.
CREATE FUNCTION public.crm_single_primary_contact() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.is_primary THEN UPDATE public.client_contacts SET is_primary = false WHERE client_id = NEW.client_id AND id <> NEW.id AND is_primary; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER client_contacts_primary BEFORE INSERT OR UPDATE OF is_primary ON public.client_contacts FOR EACH ROW EXECUTE FUNCTION public.crm_single_primary_contact();

-- Removing a link keeps the person while other clients still use them.
CREATE FUNCTION public.crm_contact_unlinked() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE next_client uuid;
BEGIN
  SELECT client_id INTO next_client FROM public.client_contacts WHERE contact_id = OLD.contact_id ORDER BY created_at LIMIT 1;
  IF next_client IS NULL THEN DELETE FROM public.contacts WHERE id = OLD.contact_id AND NOT demo;
  ELSE UPDATE public.contacts SET client_id = next_client WHERE id = OLD.contact_id AND client_id = OLD.client_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER client_contacts_unlinked AFTER DELETE ON public.client_contacts FOR EACH ROW EXECUTE FUNCTION public.crm_contact_unlinked();

REVOKE EXECUTE ON FUNCTION public.crm_contact_link() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_contact_unlinked() FROM public, anon, authenticated;
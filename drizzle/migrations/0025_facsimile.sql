ALTER TABLE public.organization
  ADD COLUMN signature_path text NOT NULL DEFAULT '' CHECK (signature_path = '' OR signature_path LIKE 'facsimile/%'),
  ADD COLUMN stamp_path text NOT NULL DEFAULT '' CHECK (stamp_path = '' OR stamp_path LIKE 'facsimile/%'),
  ADD COLUMN signature_width_mm integer NOT NULL DEFAULT 40 CHECK (signature_width_mm BETWEEN 10 AND 120),
  ADD COLUMN stamp_width_mm integer NOT NULL DEFAULT 42 CHECK (stamp_width_mm BETWEEN 10 AND 120);

ALTER TABLE public.user_roles ADD COLUMN facsimile boolean NOT NULL DEFAULT false;

ALTER TABLE public.document_files ADD COLUMN facsimile boolean NOT NULL DEFAULT false;
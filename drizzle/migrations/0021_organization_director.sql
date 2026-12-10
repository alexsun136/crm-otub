ALTER TABLE public.organization
  ADD COLUMN director_position text NOT NULL DEFAULT '' CHECK (char_length(director_position) <= 250),
  ADD COLUMN director_name text NOT NULL DEFAULT '' CHECK (char_length(director_name) <= 250),
  ADD COLUMN director_position_genitive text NOT NULL DEFAULT '' CHECK (char_length(director_position_genitive) <= 250),
  ADD COLUMN director_genitive text NOT NULL DEFAULT '' CHECK (char_length(director_genitive) <= 250),
  ADD COLUMN acts_on_basis text NOT NULL DEFAULT '' CHECK (char_length(acts_on_basis) <= 250);
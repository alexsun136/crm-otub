ALTER TABLE public.clients
  ADD COLUMN passport_series text NOT NULL DEFAULT '',
  ADD COLUMN passport_number text NOT NULL DEFAULT '',
  ADD COLUMN passport_issued_by text NOT NULL DEFAULT '',
  ADD COLUMN passport_issue_date date,
  ADD COLUMN passport_department_code text NOT NULL DEFAULT '',
  ADD COLUMN birth_date date;

ALTER TABLE public.clients
  ADD CONSTRAINT clients_passport_series_check CHECK (char_length(passport_series) <= 20),
  ADD CONSTRAINT clients_passport_number_check CHECK (char_length(passport_number) <= 20),
  ADD CONSTRAINT clients_passport_issued_by_check CHECK (char_length(passport_issued_by) <= 1000),
  ADD CONSTRAINT clients_passport_department_code_check CHECK (char_length(passport_department_code) <= 20);
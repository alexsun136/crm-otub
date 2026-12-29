-- ============================================================
--  CRM Otub — полная схема базы для нового проекта Supabase
--  База (0000–0032) + все миграции deploy/migrations/ по 2026-12-28 включительно
--  (вид документооборота, карточка сотрудника, роли бухгалтера/методиста,
--   права договоров, позиции и соглашения, заявки на обучение и их защита)
--  Запускать в Supabase → SQL Editor → New query → Run
--  Всё выполняется в одной транзакции: при ошибке ничего не применится.
-- ============================================================

begin;

-- ─────────────── 0000_crm_workspace.sql ───────────────
CREATE TYPE public.app_role AS ENUM ('admin','leader','manager','accountant','methodist');
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, display_name text NOT NULL DEFAULT 'Сотрудник', avatar_url text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', preferences jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, UPDATE ON public.profiles TO authenticated; GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, role public.app_role NOT NULL DEFAULT 'manager', UNIQUE(user_id));
GRANT SELECT,UPDATE ON public.user_roles TO authenticated; GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated,service_role;
CREATE FUNCTION public.is_supervisor() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader')) $$;
REVOKE EXECUTE ON FUNCTION public.is_supervisor() FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.is_supervisor() TO authenticated,service_role;
CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated USING (id=(select auth.uid()) OR (select public.is_supervisor()));
CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated USING (id=(select auth.uid())) WITH CHECK (id=(select auth.uid()));
CREATE POLICY roles_read ON public.user_roles FOR SELECT TO authenticated USING (user_id=(select auth.uid()) OR (select public.is_supervisor()));
CREATE POLICY roles_update ON public.user_roles FOR UPDATE TO authenticated USING ((select public.has_role((select auth.uid()),'admin'))) WITH CHECK ((select public.has_role((select auth.uid()),'admin')));
CREATE TABLE public.employees (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120), email text NOT NULL DEFAULT '', job_title text NOT NULL DEFAULT 'Менеджер', phone text NOT NULL DEFAULT '', demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.employees TO anon; GRANT SELECT,UPDATE ON public.employees TO authenticated; GRANT ALL ON public.employees TO service_role;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
CREATE POLICY employees_demo ON public.employees FOR SELECT TO anon USING(demo);
CREATE POLICY employees_read ON public.employees FOR SELECT TO authenticated USING(demo OR user_id=(select auth.uid()) OR (select public.is_supervisor()));
CREATE POLICY employees_update ON public.employees FOR UPDATE TO authenticated USING(NOT demo AND (user_id=(select auth.uid()) OR (select public.is_supervisor()))) WITH CHECK(NOT demo AND (user_id=(select auth.uid()) OR (select public.is_supervisor())));
CREATE FUNCTION public.create_employee_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN PERFORM pg_advisory_xact_lock(610412); INSERT INTO public.profiles(id,display_name) VALUES(NEW.id,coalesce(nullif(NEW.raw_user_meta_data->>'display_name',''),nullif(NEW.raw_user_meta_data->>'name',''),split_part(NEW.email,'@',1))); INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id, CASE WHEN NOT EXISTS(SELECT 1 FROM public.user_roles) THEN 'admin'::public.app_role ELSE 'manager'::public.app_role END); INSERT INTO public.employees(user_id,name,email) SELECT NEW.id,display_name,coalesce(NEW.email,'') FROM public.profiles WHERE id=NEW.id; RETURN NEW; END $$;
REVOKE EXECUTE ON FUNCTION public.create_employee_profile() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER crm_profile_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.create_employee_profile();
CREATE TABLE public.clients (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, employee_id uuid NOT NULL REFERENCES public.employees(id), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 250), short_name text NOT NULL DEFAULT '', type text NOT NULL DEFAULT 'Компания' CHECK(type IN ('Компания','Частное лицо')), phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', contact_name text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'Новый' CHECK(status IN ('Новый','В работе','Активный','Неактивный')), address text NOT NULL DEFAULT '', inn text NOT NULL DEFAULT '', kpp text NOT NULL DEFAULT '', ogrn text NOT NULL DEFAULT '', account text NOT NULL DEFAULT '', bank text NOT NULL DEFAULT '', bik text NOT NULL DEFAULT '', correspondent_account text NOT NULL DEFAULT '', source text NOT NULL DEFAULT '', comment text NOT NULL DEFAULT '', last_contact date, demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.clients TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.clients TO authenticated; GRANT ALL ON public.clients TO service_role;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
CREATE INDEX clients_owner_idx ON public.clients(owner_id,updated_at DESC); CREATE INDEX clients_employee_idx ON public.clients(employee_id);
CREATE TABLE public.deals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, employee_id uuid NOT NULL REFERENCES public.employees(id), client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 250), amount numeric(15,2) NOT NULL DEFAULT 0 CHECK(amount>=0), stage text NOT NULL DEFAULT 'Новая заявка' CHECK(stage IN ('Новая заявка','Переговоры','Предложение','Договор','Успешно','Отказ')), close_date date, comment text NOT NULL DEFAULT '', demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.deals TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.deals TO authenticated; GRANT ALL ON public.deals TO service_role;
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
CREATE INDEX deals_owner_idx ON public.deals(owner_id,updated_at DESC); CREATE INDEX deals_employee_idx ON public.deals(employee_id); CREATE INDEX deals_client_idx ON public.deals(client_id);
CREATE TABLE public.tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, employee_id uuid NOT NULL REFERENCES public.employees(id), client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL, deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 250), due_date date NOT NULL DEFAULT current_date, due_time text NOT NULL DEFAULT '12:00', status text NOT NULL DEFAULT 'Новая' CHECK(status IN ('Новая','В работе','Выполнена')), priority text NOT NULL DEFAULT 'Обычный' CHECK(priority IN ('Обычный','Высокий','Низкий')), comment text NOT NULL DEFAULT '', demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.tasks TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.tasks TO authenticated; GRANT ALL ON public.tasks TO service_role;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
CREATE INDEX tasks_owner_idx ON public.tasks(owner_id,due_date); CREATE INDEX tasks_employee_idx ON public.tasks(employee_id); CREATE INDEX tasks_client_idx ON public.tasks(client_id); CREATE INDEX tasks_deal_idx ON public.tasks(deal_id);
CREATE TABLE public.documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, employee_id uuid NOT NULL REFERENCES public.employees(id), client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE, deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL, kind text NOT NULL DEFAULT 'Предложение' CHECK(kind IN ('Предложение','Договор')), domain text NOT NULL DEFAULT 'training' CHECK(domain IN ('training','safety')), number text NOT NULL CHECK(length(number) BETWEEN 1 AND 80), date date NOT NULL DEFAULT current_date, status text NOT NULL DEFAULT 'Черновик' CHECK(status IN ('Черновик','Подготовлено','Отправлено клиенту','Согласовано','Отклонено')), payment_terms text NOT NULL DEFAULT '100% предоплата', comment text NOT NULL DEFAULT '', items jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(items)='array'), total numeric(15,2) NOT NULL DEFAULT 0, demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.documents TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.documents TO authenticated; GRANT ALL ON public.documents TO service_role;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
CREATE INDEX documents_owner_idx ON public.documents(owner_id,updated_at DESC); CREATE INDEX documents_employee_idx ON public.documents(employee_id); CREATE INDEX documents_client_idx ON public.documents(client_id); CREATE INDEX documents_deal_idx ON public.documents(deal_id);
CREATE TABLE public.contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE, name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120), phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', position text NOT NULL DEFAULT '', demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.contacts TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.contacts TO authenticated; GRANT ALL ON public.contacts TO service_role;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
CREATE INDEX contacts_owner_idx ON public.contacts(owner_id); CREATE INDEX contacts_client_idx ON public.contacts(client_id);
CREATE TABLE public.interactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE, text text NOT NULL CHECK(length(trim(text)) BETWEEN 1 AND 3000), kind text NOT NULL DEFAULT 'Звонок', demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.interactions TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.interactions TO authenticated; GRANT ALL ON public.interactions TO service_role;
ALTER TABLE public.interactions ENABLE ROW LEVEL SECURITY;
CREATE INDEX interactions_owner_idx ON public.interactions(owner_id); CREATE INDEX interactions_client_idx ON public.interactions(client_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['clients','deals','tasks','documents','contacts','interactions'] LOOP EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon USING(demo)',t||'_demo',t); EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(demo OR owner_id=(select auth.uid()) OR (select public.is_supervisor()))',t||'_read',t); EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK(NOT demo AND (owner_id=(select auth.uid()) OR (select public.is_supervisor())))',t||'_insert',t); EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING(NOT demo AND (owner_id=(select auth.uid()) OR (select public.is_supervisor()))) WITH CHECK(NOT demo AND (owner_id=(select auth.uid()) OR (select public.is_supervisor())))',t||'_update',t); EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING(NOT demo AND (owner_id=(select auth.uid()) OR (select public.is_supervisor())))',t||'_delete',t); END LOOP; END $$;
CREATE FUNCTION public.validate_crm_document() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE item jsonb; s numeric:=0; BEGIN IF jsonb_array_length(NEW.items)=0 THEN RAISE EXCEPTION 'Добавьте программу обучения'; END IF; FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP IF length(trim(item->>'name'))=0 OR (item->>'quantity')::numeric<1 OR (item->>'hours')::numeric<1 OR (item->>'price')::numeric<0 THEN RAISE EXCEPTION 'Проверьте позиции документа'; END IF; s:=s+(item->>'quantity')::numeric*(item->>'price')::numeric; END LOOP; NEW.total:=round(s,2); RETURN NEW; END $$;
CREATE TRIGGER document_calculate BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.validate_crm_document();
CREATE FUNCTION public.crm_overview() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT jsonb_build_object('active_clients',(SELECT count(*) FROM public.clients WHERE status='Активный'),'open_deals',(SELECT count(*) FROM public.deals WHERE stage NOT IN ('Успешно','Отказ')),'open_amount',(SELECT coalesce(sum(amount),0) FROM public.deals WHERE stage NOT IN ('Успешно','Отказ')),'today_tasks',(SELECT count(*) FROM public.tasks WHERE status<>'Выполнена' AND due_date=(now() AT TIME ZONE 'Europe/Moscow')::date),'overdue_tasks',(SELECT count(*) FROM public.tasks WHERE status<>'Выполнена' AND due_date<(now() AT TIME ZONE 'Europe/Moscow')::date),'clients_count',(SELECT count(*) FROM public.clients),'documents_count',(SELECT count(*) FROM public.documents)) $$;
GRANT EXECUTE ON FUNCTION public.crm_overview() TO anon,authenticated;
INSERT INTO public.employees(id,name,email,job_title,demo) VALUES ('10000000-0000-0000-0000-000000000001','Анна Смирнова','anna@example.com','Руководитель отдела',true),('10000000-0000-0000-0000-000000000002','Михаил Волков','mikhail@example.com','Менеджер по обучению',true),('10000000-0000-0000-0000-000000000003','Елена Козлова','elena@example.com','Менеджер по охране труда',true);
INSERT INTO public.clients(id,employee_id,name,short_name,phone,email,contact_name,status,source,last_contact,demo) VALUES
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','ООО «СтройАльянс»','СтройАльянс','+7 (495) 123-45-67','info@stroy-example.ru','Дмитрий Крылов','Активный','Рекомендация',current_date,true),
('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','АО «ТехноПром»','ТехноПром','+7 (495) 234-56-78','hr@techno-example.ru','Марина Соколова','В работе','Сайт',current_date-1,true),
('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','ООО «Северная логистика»','Северная логистика','+7 (812) 345-67-89','office@north-example.ru','Алексей Морозов','Активный','Входящий звонок',current_date-2,true),
('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002','ООО «Вектор Энерго»','Вектор Энерго','+7 (495) 456-78-90','info@vector-example.ru','Ирина Белова','Новый','Сайт',current_date,true),
('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000003','ООО «МедСфера»','МедСфера','+7 (495) 567-89-01','hr@med-example.ru','Ольга Лебедева','Активный','Рекомендация',current_date-3,true),
('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','ИП Кузнецов Павел Андреевич','ИП Кузнецов','+7 (916) 678-90-12','pavel@example.com','Павел Кузнецов','Неактивный','Выставка',current_date-12,true);
INSERT INTO public.deals(id,employee_id,client_id,title,amount,stage,close_date,demo) VALUES
('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Охрана труда · 24 сотрудника',72000,'Договор',current_date+5,true),
('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Пожарная безопасность · 15 человек',52500,'Предложение',current_date+7,true),
('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003','СОУТ · 30 рабочих мест',90000,'Переговоры',current_date+10,true),
('30000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004','Электробезопасность · 8 человек',28000,'Новая заявка',current_date+14,true),
('30000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000005','Первая помощь · 20 сотрудников',40000,'Успешно',current_date-2,true);
INSERT INTO public.tasks(employee_id,client_id,deal_id,title,due_date,due_time,priority,status,demo) VALUES
('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Согласовать договор со СтройАльянс',current_date,'10:00','Высокий','В работе',true),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','Подготовить коммерческое предложение',current_date,'12:30','Обычный','Новая',true),
('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003',null,'Позвонить Алексею Морозову',current_date,'15:00','Обычный','Новая',true),
('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004',null,'Уточнить список слушателей',current_date-1,'16:00','Высокий','Новая',true),
('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000005',null,'Получить подписанные документы',current_date-2,'11:00','Обычный','В работе',true),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',null,'Обсудить сроки обучения',current_date+1,'10:00','Обычный','Новая',true);
INSERT INTO public.documents(employee_id,client_id,deal_id,kind,domain,number,status,items,demo) VALUES
('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Договор','training','Д-2026/041','Подготовлено','[{"name":"Обучение по охране труда","hours":40,"quantity":24,"price":3000}]',true),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','Предложение','training','КП-2026/028','Отправлено клиенту','[{"name":"Пожарная безопасность","hours":72,"quantity":15,"price":3500}]',true),
('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003','Предложение','safety','КП-2026/029','Черновик','[{"name":"Специальная оценка условий труда","hours":16,"quantity":30,"price":3000}]',true);
INSERT INTO public.interactions(client_id,text,kind,demo) VALUES('20000000-0000-0000-0000-000000000001','Обсудили программу обучения. Клиент готов согласовать договор на 24 сотрудника.','Звонок',true);
INSERT INTO public.contacts(client_id,name,phone,email,position,demo) VALUES('20000000-0000-0000-0000-000000000001','Дмитрий Крылов','+7 (495) 123-45-67','info@stroy-example.ru','Начальник отдела кадров',true);
-- ─────────────── 0001_migration.sql ───────────────
create table public.app_settings (id boolean primary key default true check (id), logo_url text, updated_at timestamptz not null default now());
insert into public.app_settings (id) values (true);
alter table public.app_settings enable row level security;
grant select on public.app_settings to anon, authenticated;
grant update on public.app_settings to authenticated;
grant all on public.app_settings to service_role;
create policy "Anyone can read app settings" on public.app_settings for select to anon, authenticated using (true);
create policy "Admins update app settings" on public.app_settings for update to authenticated using ((select public.has_role((select auth.uid()), 'admin'))) with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Public read branding" on storage.objects for select to anon, authenticated using (bucket_id = 'branding');
create policy "Admins upload branding" on storage.objects for insert to authenticated with check (bucket_id = 'branding' and (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins change branding" on storage.objects for update to authenticated using (bucket_id = 'branding' and (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete branding" on storage.objects for delete to authenticated using (bucket_id = 'branding' and (select public.has_role((select auth.uid()), 'admin')));
-- ─────────────── 0002_drop_unused_branding_storage_policies.sql ───────────────
drop policy if exists "Public read branding" on storage.objects;
drop policy if exists "Admins upload branding" on storage.objects;
drop policy if exists "Admins change branding" on storage.objects;
drop policy if exists "Admins delete branding" on storage.objects;
-- ─────────────── 0003_add_client_general_director.sql ───────────────
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS general_director text NOT NULL DEFAULT ''::text;
COMMENT ON COLUMN public.clients.general_director IS 'ФИО генерального директора контрагента';
-- ─────────────── 0004_harden_roles.sql ───────────────
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT (_user_id = (select auth.uid()) OR auth.role() = 'service_role' OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader'))) AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $function$;

CREATE OR REPLACE FUNCTION public.create_employee_profile()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ BEGIN INSERT INTO public.profiles(id,display_name) VALUES(NEW.id,coalesce(nullif(NEW.raw_user_meta_data->>'display_name',''),nullif(NEW.raw_user_meta_data->>'name',''),split_part(NEW.email,'@',1))); INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'manager'::public.app_role); INSERT INTO public.employees(user_id,name,email) SELECT NEW.id,display_name,coalesce(NEW.email,'') FROM public.profiles WHERE id=NEW.id; RETURN NEW; END $function$;
-- ─────────────── 0005_employee_access_hardening.sql ───────────────
ALTER TABLE public.employees ADD COLUMN active boolean NOT NULL DEFAULT true;
REVOKE UPDATE ON public.employees FROM authenticated;
GRANT UPDATE (name, phone) ON public.employees TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_enforce_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE emp_user uuid; cl record; caller uuid := (select auth.uid()); sup boolean; check_client boolean := false;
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
  IF TG_TABLE_NAME <> 'clients' AND NEW.client_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN check_client := true;
    ELSIF NEW.client_id IS DISTINCT FROM OLD.client_id THEN check_client := true;
    END IF;
    IF check_client THEN
      SELECT owner_id, demo INTO cl FROM public.clients WHERE id = NEW.client_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      IF cl.demo THEN RAISE EXCEPTION 'Демонстрационный контрагент доступен только для просмотра'; END IF;
      IF NOT sup AND cl.owner_id IS DISTINCT FROM caller THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      IF TG_TABLE_NAME IN ('contacts', 'interactions') THEN NEW.owner_id := cl.owner_id; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.crm_sync_client_children() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    UPDATE public.contacts SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
    UPDATE public.interactions SET owner_id = NEW.owner_id WHERE client_id = NEW.id AND NOT demo;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.crm_protect_roles() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF OLD.user_id = (select auth.uid()) THEN RAISE EXCEPTION 'Нельзя изменить собственную роль'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'Роль нельзя передать другой учётной записи'; END IF;
    IF OLD.role = 'admin' AND NEW.role <> 'admin' AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE role = 'admin' AND user_id <> OLD.user_id) THEN RAISE EXCEPTION 'В системе должен остаться хотя бы один администратор'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.role = 'admin' AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE role = 'admin' AND user_id <> OLD.user_id) THEN RAISE EXCEPTION 'В системе должен остаться хотя бы один администратор'; END IF;
  RETURN OLD;
END $$;

REVOKE EXECUTE ON FUNCTION public.crm_enforce_owner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_sync_client_children() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_protect_roles() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.deals FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_owner BEFORE INSERT OR UPDATE ON public.interactions FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_owner();
CREATE TRIGGER crm_client_children AFTER UPDATE OF owner_id ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_sync_client_children();
CREATE TRIGGER crm_role_guard BEFORE UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.crm_protect_roles();
-- ─────────────── 0006_fix_owner_trigger_for_clients.sql ───────────────
CREATE OR REPLACE FUNCTION public.crm_enforce_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE emp_user uuid; cl record; caller uuid := (select auth.uid()); sup boolean; check_client boolean := false;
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
      IF cl.demo THEN RAISE EXCEPTION 'Демонстрационный контрагент доступен только для просмотра'; END IF;
      IF NOT sup AND cl.owner_id IS DISTINCT FROM caller THEN RAISE EXCEPTION 'Контрагент недоступен'; END IF;
      IF TG_TABLE_NAME IN ('contacts', 'interactions') THEN NEW.owner_id := cl.owner_id; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_enforce_owner() FROM PUBLIC, anon, authenticated;
-- ─────────────── 0007_client_children_follow_owner.sql ───────────────
DROP TRIGGER IF EXISTS crm_client_children ON public.clients;
CREATE TRIGGER crm_client_children AFTER UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_sync_client_children();
-- ─────────────── 0008_editable_crm_directories.sql ───────────────
CREATE TABLE public.directories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'client_source')),
  value text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  behavior text CHECK (behavior IN ('active', 'won', 'lost', 'completed')),
  UNIQUE (kind, value),
  UNIQUE (kind, position),
  CHECK (char_length(btrim(value)) BETWEEN 1 AND 120)
);
GRANT SELECT ON public.directories TO anon, authenticated;
GRANT ALL ON public.directories TO service_role;
ALTER TABLE public.directories ENABLE ROW LEVEL SECURITY;
CREATE POLICY directories_read ON public.directories FOR SELECT TO anon, authenticated USING (true);

CREATE UNIQUE INDEX directories_single_behavior ON public.directories (kind, behavior) WHERE behavior IS NOT NULL;

INSERT INTO public.directories (kind, value, position, behavior) VALUES
  ('client_status', 'Новый', 10, NULL),
  ('client_status', 'В работе', 20, NULL),
  ('client_status', 'Активный', 30, 'active'),
  ('client_status', 'Неактивный', 40, NULL),
  ('deal_stage', 'Новая заявка', 10, NULL),
  ('deal_stage', 'Переговоры', 20, NULL),
  ('deal_stage', 'Предложение', 30, NULL),
  ('deal_stage', 'Договор', 40, NULL),
  ('deal_stage', 'Успешно', 50, 'won'),
  ('deal_stage', 'Отказ', 60, 'lost'),
  ('task_status', 'Новая', 10, NULL),
  ('task_status', 'В работе', 20, NULL),
  ('task_status', 'Выполнена', 30, 'completed'),
  ('document_status', 'Черновик', 10, NULL),
  ('document_status', 'Подготовлено', 20, NULL),
  ('document_status', 'Отправлено клиенту', 30, NULL),
  ('document_status', 'Согласовано', 40, NULL),
  ('document_status', 'Отклонено', 50, NULL),
  ('client_source', 'Сайт', 10, NULL),
  ('client_source', 'Входящий звонок', 20, NULL),
  ('client_source', 'Рекомендация', 30, NULL),
  ('client_source', 'Выставка', 40, NULL),
  ('client_source', 'Другое', 50, NULL);

CREATE OR REPLACE FUNCTION public.crm_validate_directory()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус контрагента не найден в справочнике';
    END IF;
    IF NEW.source <> '' AND NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_source' AND value = NEW.source) THEN
      RAISE EXCEPTION 'Источник клиента не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'deals' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'deal_stage' AND value = NEW.stage) THEN
      RAISE EXCEPTION 'Этап сделки не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'tasks' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'task_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус задачи не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clients_directory_check BEFORE INSERT OR UPDATE OF status, source ON public.clients FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER deals_directory_check BEFORE INSERT OR UPDATE OF stage ON public.deals FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER tasks_directory_check BEFORE INSERT OR UPDATE OF status ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();
CREATE TRIGGER documents_directory_check BEFORE INSERT OR UPDATE OF status ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_validate_directory();

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL, _kind text DEFAULT NULL, _value text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  entry public.directories%ROWTYPE;
  result_id uuid;
  new_value text;
  remaining integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Это действие доступно только администратору';
  END IF;

  IF _action = 'add' THEN
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'client_source') THEN
      RAISE EXCEPTION 'Неизвестный справочник';
    END IF;
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    INSERT INTO public.directories (kind, value, position)
      SELECT _kind, new_value, coalesce(max(position), 0) + 10 FROM public.directories WHERE kind = _kind
      RETURNING id INTO result_id;
    RETURN result_id;
  END IF;

  SELECT * INTO entry FROM public.directories WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Значение справочника не найдено';
  END IF;

  IF _action = 'rename' THEN
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    UPDATE public.directories SET value = new_value WHERE id = entry.id;
    IF entry.value <> new_value THEN
      IF entry.kind = 'client_status' THEN
        UPDATE public.clients SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'deal_stage' THEN
        UPDATE public.deals SET stage = new_value, updated_at = now() WHERE stage = entry.value;
      ELSIF entry.kind = 'task_status' THEN
        UPDATE public.tasks SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'document_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'client_source' THEN
        UPDATE public.clients SET source = new_value, updated_at = now() WHERE source = entry.value;
      END IF;
    END IF;
    RETURN entry.id;
  ELSIF _action = 'delete' THEN
    IF entry.behavior IS NOT NULL THEN
      RAISE EXCEPTION 'Это служебное значение нельзя удалить, но его можно переименовать';
    END IF;
    SELECT count(*) INTO remaining FROM public.directories WHERE kind = entry.kind;
    IF remaining <= 1 THEN
      RAISE EXCEPTION 'В справочнике должно остаться хотя бы одно значение';
    END IF;
    IF entry.kind = 'client_status' AND EXISTS (SELECT 1 FROM public.clients WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    ELSIF entry.kind = 'deal_stage' AND EXISTS (SELECT 1 FROM public.deals WHERE stage = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в сделках';
    ELSIF entry.kind = 'task_status' AND EXISTS (SELECT 1 FROM public.tasks WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в задачах';
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;

  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.manage_directory(text, uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.manage_directory(text, uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crm_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'active_clients', (SELECT count(*) FROM public.clients c WHERE EXISTS (SELECT 1 FROM public.directories d WHERE d.kind = 'client_status' AND d.behavior = 'active' AND d.value = c.status)),
    'open_deals', (SELECT count(*) FROM public.deals d WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'deal_stage' AND x.behavior IN ('won', 'lost') AND x.value = d.stage)),
    'open_amount', (SELECT coalesce(sum(amount), 0) FROM public.deals d WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'deal_stage' AND x.behavior IN ('won', 'lost') AND x.value = d.stage)),
    'today_tasks', (SELECT count(*) FROM public.tasks t WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'task_status' AND x.behavior = 'completed' AND x.value = t.status) AND t.due_date = (now() AT TIME ZONE 'Europe/Moscow')::date),
    'overdue_tasks', (SELECT count(*) FROM public.tasks t WHERE NOT EXISTS (SELECT 1 FROM public.directories x WHERE x.kind = 'task_status' AND x.behavior = 'completed' AND x.value = t.status) AND t.due_date < (now() AT TIME ZONE 'Europe/Moscow')::date),
    'clients_count', (SELECT count(*) FROM public.clients),
    'documents_count', (SELECT count(*) FROM public.documents)
  )
$$;
-- ─────────────── 0009_dynamic_directory_status_validation.sql ───────────────
ALTER TABLE public.clients DROP CONSTRAINT clients_status_check;
ALTER TABLE public.deals DROP CONSTRAINT deals_stage_check;
ALTER TABLE public.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE public.documents DROP CONSTRAINT documents_status_check;
-- ─────────────── 0010_restrict_directories_to_employees.sql ───────────────
DROP POLICY directories_read ON public.directories;
REVOKE SELECT ON public.directories FROM anon;
CREATE POLICY directories_read ON public.directories
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);
-- ─────────────── 0011_service_catalog.sql ───────────────
CREATE TABLE public.service_directions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_directions_name_key ON public.service_directions (lower(btrim(name)));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_directions TO authenticated;
GRANT ALL ON public.service_directions TO service_role;
ALTER TABLE public.service_directions ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_directions_read ON public.service_directions FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY service_directions_insert ON public.service_directions FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY service_directions_update ON public.service_directions FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY service_directions_delete ON public.service_directions FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE TABLE public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  direction_id uuid NOT NULL REFERENCES public.service_directions(id) ON DELETE RESTRICT,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('training', 'other')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 250),
  description text NOT NULL DEFAULT '',
  price numeric NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'Рубль',
  unit text NOT NULL DEFAULT 'Услуга',
  hours integer,
  issued_documents text[] NOT NULL DEFAULT '{}',
  characteristics jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX services_direction_id_idx ON public.services (direction_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
CREATE POLICY services_read ON public.services FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY services_insert ON public.services FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY services_update ON public.services FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY services_delete ON public.services FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION public.crm_validate_service()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE allowed text[] := ARRAY['Протокол проверки знания требований ОТ', 'Удостоверение о повышении квалификации', 'Диплом о профессиональной переподготовке', 'Свидетельство о профессии рабочего', 'Сертификат', 'Удостоверение'];
BEGIN
  IF TG_TABLE_NAME = 'service_directions' THEN
    NEW.name := btrim(NEW.name); NEW.updated_at := now(); RETURN NEW;
  END IF;
  NEW.name := btrim(NEW.name);
  IF TG_OP = 'INSERT' OR NEW.direction_id IS DISTINCT FROM OLD.direction_id THEN
    IF EXISTS (SELECT 1 FROM public.service_directions WHERE id = NEW.direction_id AND status = 'archived') THEN
      RAISE EXCEPTION 'Архивное направление нельзя выбрать для услуги';
    END IF;
  END IF;
  IF NEW.kind = 'training' THEN
    IF NEW.hours IS NULL OR NEW.hours < 1 THEN RAISE EXCEPTION 'Укажите количество часов обучения'; END IF;
    IF coalesce(array_length(NEW.issued_documents, 1), 0) = 0 THEN RAISE EXCEPTION 'Выберите хотя бы один выдаваемый документ'; END IF;
    IF NOT NEW.issued_documents <@ allowed THEN RAISE EXCEPTION 'Выдаваемый документ отсутствует в списке'; END IF;
  ELSE
    NEW.hours := NULL; NEW.issued_documents := '{}';
  END IF;
  IF jsonb_typeof(NEW.characteristics) <> 'array' THEN RAISE EXCEPTION 'Проверьте характеристики услуги'; END IF;
  IF btrim(NEW.currency) = '' THEN NEW.currency := 'Рубль'; END IF;
  IF btrim(NEW.unit) = '' THEN NEW.unit := CASE WHEN NEW.kind = 'training' THEN 'Человек' ELSE 'Услуга' END; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER service_directions_validate BEFORE INSERT OR UPDATE ON public.service_directions FOR EACH ROW EXECUTE FUNCTION public.crm_validate_service();
CREATE TRIGGER services_validate BEFORE INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION public.crm_validate_service();

INSERT INTO public.service_directions (name, description) VALUES
  ('Обучение', ''),
  ('Охрана труда', ''),
  ('Экология', '');

CREATE OR REPLACE FUNCTION public.validate_crm_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$ DECLARE item jsonb; s numeric:=0; BEGIN IF jsonb_array_length(NEW.items)=0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF; FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP IF length(trim(item->>'name'))=0 OR (item->>'quantity')::numeric<1 OR coalesce((item->>'hours')::numeric,0)<0 OR (item->>'price')::numeric<0 THEN RAISE EXCEPTION 'Проверьте позиции документа'; END IF; s:=s+(item->>'quantity')::numeric*(item->>'price')::numeric; END LOOP; NEW.total:=round(s,2); RETURN NEW; END $function$;
-- ─────────────── 0012_client_cards_rework.sql ───────────────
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
-- ─────────────── 0013_fix_owner_trigger_contact_check.sql ───────────────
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
  -- Field access must stay inside this branch: other tables have no contact_id.
  IF TG_TABLE_NAME = 'client_contacts' THEN
    IF direct AND NOT sup THEN
      IF TG_OP = 'UPDATE' THEN
        IF NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id THEN RETURN NEW; END IF;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = NEW.contact_id AND NOT c.demo AND (c.owner_id = caller OR EXISTS (SELECT 1 FROM public.client_contacts l WHERE l.contact_id = c.id AND l.owner_id = caller))) THEN
        RAISE EXCEPTION 'Контакт недоступен';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
-- ─────────────── 0014_fix_client_files_storage_policies.sql ───────────────
DROP POLICY crm_client_files_read ON storage.objects;
DROP POLICY crm_client_files_insert ON storage.objects;
DROP POLICY crm_client_files_delete ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));
-- ─────────────── 0015_bind_client_files_read_to_owner.sql ───────────────
DROP POLICY crm_client_files_read ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'client-files'
  AND EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id::text = (storage.foldername(objects.name))[1]
      AND NOT c.demo
      AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))
  )
);
-- ─────────────── 0016_active_employee_access.sql ───────────────
CREATE FUNCTION public.crm_is_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees WHERE user_id = (SELECT auth.uid()) AND active AND NOT demo)
$$;
REVOKE EXECUTE ON FUNCTION public.crm_is_active() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.crm_is_active() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_supervisor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.crm_is_active() AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader'))
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (auth.role() = 'service_role'
          OR (public.crm_is_active() AND (_user_id = (select auth.uid()) OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=(select auth.uid()) AND role IN ('admin','leader')))))
     AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','contacts','client_contacts','client_files','deals','tasks','documents','interactions','employees','profiles','user_roles','directories','service_directions','services'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()))', t || '_active_staff', t);
  END LOOP;
END $$;

DROP POLICY directories_read ON public.directories;
CREATE POLICY directories_read ON public.directories FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));
DROP POLICY service_directions_read ON public.service_directions;
CREATE POLICY service_directions_read ON public.service_directions FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));
DROP POLICY services_read ON public.services;
CREATE POLICY services_read ON public.services FOR SELECT TO authenticated USING ((SELECT public.crm_is_active()));

DROP POLICY crm_client_files_read ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
DROP POLICY crm_client_files_insert ON storage.objects;
CREATE POLICY crm_client_files_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
DROP POLICY crm_client_files_delete ON storage.objects;
CREATE POLICY crm_client_files_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'client-files' AND (SELECT public.crm_is_active()) AND EXISTS (
  SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo
    AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))));
-- ─────────────── 0017_service_subdirections.sql ───────────────
ALTER TABLE public.service_directions
  ADD COLUMN parent_id uuid REFERENCES public.service_directions(id) ON DELETE RESTRICT,
  ADD COLUMN training boolean NOT NULL DEFAULT false;
CREATE INDEX service_directions_parent_idx ON public.service_directions(parent_id);
DROP INDEX public.service_directions_name_key;
CREATE UNIQUE INDEX service_directions_name_key ON public.service_directions (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

CREATE OR REPLACE FUNCTION public.crm_validate_service()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  allowed text[] := ARRAY['Протокол проверки знания требований ОТ', 'Удостоверение о повышении квалификации', 'Диплом о профессиональной переподготовке', 'Свидетельство о профессии рабочего', 'Сертификат', 'Удостоверение',
    'Протокол проверки знания, удостоверения о допуске к работам на высоте', 'Личная книжка (при необходимости)', 'Свидетельство об обучении, удостоверения установленного образца (без отметок)', 'Протокол проверки знания, удостоверения о допуске к работам в ОЗП'];
  parent record; dir record;
BEGIN
  IF TG_TABLE_NAME = 'service_directions' THEN
    NEW.name := btrim(NEW.name); NEW.updated_at := now();
    IF NEW.parent_id IS NOT NULL THEN
      IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'Направление нельзя вложить в само себя'; END IF;
      SELECT parent_id, training INTO parent FROM public.service_directions WHERE id = NEW.parent_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Основное направление не найдено'; END IF;
      IF parent.parent_id IS NOT NULL THEN RAISE EXCEPTION 'Поднаправление можно добавить только в основное направление'; END IF;
      IF EXISTS (SELECT 1 FROM public.service_directions WHERE parent_id = NEW.id) THEN RAISE EXCEPTION 'У направления есть поднаправления, его нельзя вложить в другое'; END IF;
      -- A sub-direction follows its parent: only «Обучение» and what is inside it carry hours and issued documents.
      NEW.training := parent.training;
    END IF;
    RETURN NEW;
  END IF;
  NEW.name := btrim(NEW.name);
  SELECT status, training INTO dir FROM public.service_directions WHERE id = NEW.direction_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Направление не найдено'; END IF;
  IF TG_OP = 'INSERT' OR NEW.direction_id IS DISTINCT FROM OLD.direction_id THEN
    IF dir.status = 'archived' THEN RAISE EXCEPTION 'Архивное направление нельзя выбрать для услуги'; END IF;
  END IF;
  NEW.kind := CASE WHEN dir.training THEN 'training' ELSE 'other' END;
  IF NEW.kind = 'training' THEN
    IF NEW.hours IS NULL OR NEW.hours < 1 THEN RAISE EXCEPTION 'Укажите количество часов обучения'; END IF;
    IF coalesce(array_length(NEW.issued_documents, 1), 0) = 0 THEN RAISE EXCEPTION 'Выберите хотя бы один выдаваемый документ'; END IF;
    IF NOT NEW.issued_documents <@ allowed THEN RAISE EXCEPTION 'Выдаваемый документ отсутствует в списке'; END IF;
  ELSE
    NEW.hours := NULL; NEW.issued_documents := '{}';
  END IF;
  IF jsonb_typeof(NEW.characteristics) <> 'array' THEN RAISE EXCEPTION 'Проверьте характеристики услуги'; END IF;
  IF btrim(NEW.currency) = '' THEN NEW.currency := 'Рубль'; END IF;
  IF btrim(NEW.unit) = '' THEN NEW.unit := CASE WHEN NEW.kind = 'training' THEN 'Человек' ELSE 'Услуга' END; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

UPDATE public.service_directions SET training = true WHERE id = '9b650a46-bf0d-47b6-8644-811412c2e2ea';
INSERT INTO public.service_directions (name, parent_id)
SELECT n, '9b650a46-bf0d-47b6-8644-811412c2e2ea'::uuid FROM unnest(ARRAY[
  'Обучение по охране труда', 'Обучение работам на высоте', 'Обучение работам в ОЗП', 'Эксплуатация оборудования, работающего под давлением',
  'Пожарная безопасность', 'Безопасность дорожного движения', 'Электробезопасность', 'Экология', 'Радиационная безопасность',
  'Промышленная безопасность', 'Гражданская оборона', 'Антитеррористическая защищенность', 'Рабочие профессии', 'Другие программы']) WITH ORDINALITY AS t(n, ord)
WHERE EXISTS (SELECT 1 FROM public.service_directions WHERE id = '9b650a46-bf0d-47b6-8644-811412c2e2ea')
ORDER BY ord;
-- ─────────────── 0018_increase_service_name_limit.sql ───────────────
ALTER TABLE public.services DROP CONSTRAINT services_name_check;
ALTER TABLE public.services ADD CONSTRAINT services_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 1000);
-- ─────────────── 0019_document_templates.sql ───────────────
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
-- ─────────────── 0020_organization_card.sql ───────────────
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
-- ─────────────── 0021_organization_director.sql ───────────────
ALTER TABLE public.organization
  ADD COLUMN director_position text NOT NULL DEFAULT '' CHECK (char_length(director_position) <= 250),
  ADD COLUMN director_name text NOT NULL DEFAULT '' CHECK (char_length(director_name) <= 250),
  ADD COLUMN director_position_genitive text NOT NULL DEFAULT '' CHECK (char_length(director_position_genitive) <= 250),
  ADD COLUMN director_genitive text NOT NULL DEFAULT '' CHECK (char_length(director_genitive) <= 250),
  ADD COLUMN acts_on_basis text NOT NULL DEFAULT '' CHECK (char_length(acts_on_basis) <= 250);
-- ─────────────── 0022_close_guest_access.sql ───────────────
DROP POLICY IF EXISTS client_contacts_demo ON public.client_contacts;
DROP POLICY IF EXISTS clients_demo ON public.clients;
DROP POLICY IF EXISTS contacts_demo ON public.contacts;
DROP POLICY IF EXISTS deals_demo ON public.deals;
DROP POLICY IF EXISTS documents_demo ON public.documents;
DROP POLICY IF EXISTS employees_demo ON public.employees;
DROP POLICY IF EXISTS interactions_demo ON public.interactions;
DROP POLICY IF EXISTS tasks_demo ON public.tasks;
REVOKE ALL ON public.client_contacts, public.clients, public.contacts, public.deals, public.documents, public.employees, public.interactions, public.tasks FROM anon;
REVOKE EXECUTE ON FUNCTION public.crm_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_overview() TO authenticated, service_role;
-- ─────────────── 0023_contracts.sql ───────────────
-- Contract statuses are a directory of their own, so proposals and contracts no longer share one list.
ALTER TABLE public.directories DROP CONSTRAINT directories_kind_check;
ALTER TABLE public.directories ADD CONSTRAINT directories_kind_check CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'client_source'));
INSERT INTO public.directories (kind, value, position) VALUES ('contract_status', 'Черновик', 10), ('contract_status', 'На согласовании', 20), ('contract_status', 'Направлен', 30), ('contract_status', 'Подписан', 40), ('contract_status', 'Расторгнут', 50);

CREATE OR REPLACE FUNCTION public.crm_validate_directory() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус контрагента не найден в справочнике';
    END IF;
    IF NEW.source <> '' AND NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_source' AND value = NEW.source) THEN
      RAISE EXCEPTION 'Источник клиента не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'deals' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'deal_stage' AND value = NEW.stage) THEN
      RAISE EXCEPTION 'Этап сделки не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'tasks' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'task_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус задачи не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    IF NEW.demo THEN RETURN NEW; END IF;
    IF NEW.kind = 'Договор' THEN
      IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'contract_status' AND value = NEW.status) THEN
        RAISE EXCEPTION 'Статус договора не найден в справочнике';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL::uuid, _kind text DEFAULT NULL::text, _value text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  entry public.directories%ROWTYPE;
  result_id uuid;
  new_value text;
  remaining integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Это действие доступно только администратору';
  END IF;

  IF _action = 'add' THEN
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'client_source') THEN
      RAISE EXCEPTION 'Неизвестный справочник';
    END IF;
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    INSERT INTO public.directories (kind, value, position)
      SELECT _kind, new_value, coalesce(max(position), 0) + 10 FROM public.directories WHERE kind = _kind
      RETURNING id INTO result_id;
    RETURN result_id;
  END IF;

  SELECT * INTO entry FROM public.directories WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Значение справочника не найдено';
  END IF;

  IF _action = 'rename' THEN
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    UPDATE public.directories SET value = new_value WHERE id = entry.id;
    IF entry.value <> new_value THEN
      IF entry.kind = 'client_status' THEN
        UPDATE public.clients SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'deal_stage' THEN
        UPDATE public.deals SET stage = new_value, updated_at = now() WHERE stage = entry.value;
      ELSIF entry.kind = 'task_status' THEN
        UPDATE public.tasks SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'document_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind <> 'Договор';
      ELSIF entry.kind = 'contract_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Договор';
      ELSIF entry.kind = 'client_source' THEN
        UPDATE public.clients SET source = new_value, updated_at = now() WHERE source = entry.value;
      END IF;
    END IF;
    RETURN entry.id;
  ELSIF _action = 'delete' THEN
    IF entry.behavior IS NOT NULL THEN
      RAISE EXCEPTION 'Это служебное значение нельзя удалить, но его можно переименовать';
    END IF;
    SELECT count(*) INTO remaining FROM public.directories WHERE kind = entry.kind;
    IF remaining <= 1 THEN
      RAISE EXCEPTION 'В справочнике должно остаться хотя бы одно значение';
    END IF;
    IF entry.kind = 'client_status' AND EXISTS (SELECT 1 FROM public.clients WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    ELSIF entry.kind = 'deal_stage' AND EXISTS (SELECT 1 FROM public.deals WHERE stage = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в сделках';
    ELSIF entry.kind = 'task_status' AND EXISTS (SELECT 1 FROM public.tasks WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в задачах';
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind <> 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'contract_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в договорах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;

  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$function$;

-- Templates: a third category for supplementary agreements, and the client types a template is offered for (empty = any).
ALTER TABLE public.document_templates DROP CONSTRAINT document_templates_category_check;
ALTER TABLE public.document_templates ADD CONSTRAINT document_templates_category_check CHECK (category IN ('Предложение', 'Договор', 'Допсоглашение'));
ALTER TABLE public.document_templates ADD COLUMN client_types text[] NOT NULL DEFAULT '{}' CHECK (client_types <@ ARRAY['Организация', 'Индивидуальный предприниматель', 'Физическое лицо']);

-- A contract remembers the proposal it was made from; later edits of that proposal never reach the contract.
ALTER TABLE public.documents ADD COLUMN proposal_id uuid REFERENCES public.documents(id) ON DELETE SET NULL;
CREATE INDEX documents_proposal_idx ON public.documents(proposal_id);

-- Contract numbers: <n>-<year of the contract date>/УЦ, counted per year, given on creation and never reused.
CREATE TABLE public.contract_counters (year integer PRIMARY KEY, value integer NOT NULL DEFAULT 0);
GRANT ALL ON public.contract_counters TO service_role;
ALTER TABLE public.contract_counters ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.crm_number_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE y integer := extract(year FROM NEW.date)::integer; n integer;
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  IF NEW.kind = 'Предложение' THEN
    INSERT INTO public.document_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := 'КП-' || y || '/' || lpad(n::text, 4, '0');
  ELSIF NEW.kind = 'Договор' THEN
    INSERT INTO public.contract_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := n || '-' || y || '/УЦ';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.crm_keep_proposal_number() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN IF NOT OLD.demo THEN NEW.number := OLD.number; NEW.kind := OLD.kind; END IF; RETURN NEW; END $$;
CREATE UNIQUE INDEX documents_contract_number_key ON public.documents(number) WHERE kind = 'Договор' AND NOT demo;
UPDATE public.documents SET status = 'Подписан' WHERE kind = 'Договор' AND demo;

-- Supplementary agreements of a contract, numbered 1, 2, 3… inside it.
CREATE TABLE public.contract_addenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  number integer NOT NULL DEFAULT 0,
  date date NOT NULL DEFAULT current_date,
  changes text NOT NULL DEFAULT '' CHECK (char_length(changes) <= 5000),
  total numeric CHECK (total IS NULL OR (total >= 0 AND total <= 1e12)),
  template_id uuid REFERENCES public.document_templates(id) ON DELETE SET NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, number)
);
CREATE INDEX contract_addenda_template_idx ON public.contract_addenda(template_id);
-- Invoices issued under a contract or one of its agreements: a record plus any number of files.
CREATE TABLE public.contract_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE,
  number text NOT NULL CHECK (char_length(btrim(number)) BETWEEN 1 AND 80),
  date date NOT NULL,
  amount numeric NOT NULL DEFAULT 0 CHECK (amount >= 0 AND amount <= 1e12),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  created_by uuid,
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_invoices_document_idx ON public.contract_invoices(document_id);
CREATE INDEX contract_invoices_addendum_idx ON public.contract_invoices(addendum_id);
-- Uploaded files: signed scans, a Word file edited by hand, invoice copies, other attachments.
CREATE TABLE public.contract_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.contract_invoices(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('scan', 'edited', 'invoice', 'other')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 250),
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  mime text NOT NULL DEFAULT '',
  uploaded_by uuid,
  uploaded_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_files_document_idx ON public.contract_files(document_id);
CREATE INDEX contract_files_addendum_idx ON public.contract_files(addendum_id);
CREATE INDEX contract_files_invoice_idx ON public.contract_files(invoice_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contract_addenda, public.contract_invoices, public.contract_files TO authenticated;
GRANT ALL ON public.contract_addenda, public.contract_invoices, public.contract_files TO service_role;
ALTER TABLE public.contract_addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_addenda_active_staff ON public.contract_addenda AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY contract_invoices_active_staff ON public.contract_invoices AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
CREATE POLICY contract_files_active_staff ON public.contract_files AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
-- Access follows the contract: the sub-select is filtered by the documents rules (owner or supervisor).
CREATE POLICY contract_addenda_access ON public.contract_addenda FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));
CREATE POLICY contract_invoices_access ON public.contract_invoices FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));
CREATE POLICY contract_files_access ON public.contract_files FOR ALL TO authenticated USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo)) WITH CHECK (document_id IN (SELECT id FROM public.documents WHERE NOT demo));

-- Children must hang on a real contract, and an agreement or invoice they name must belong to that same contract.
CREATE FUNCTION public.crm_contract_child() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind = 'Договор' AND NOT demo) THEN RAISE EXCEPTION 'Договор недоступен'; END IF;
  IF TG_TABLE_NAME = 'contract_addenda' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM 1 FROM public.documents WHERE id = NEW.document_id FOR UPDATE;
      SELECT coalesce(max(number), 0) + 1 INTO NEW.number FROM public.contract_addenda WHERE document_id = NEW.document_id;
    ELSE NEW.number := OLD.number; NEW.document_id := OLD.document_id; NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.addendum_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_addenda WHERE id = NEW.addendum_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Дополнительное соглашение не относится к этому договору'; END IF;
  -- Field access must stay inside this branch: invoices have no invoice_id.
  IF TG_TABLE_NAME = 'contract_files' THEN
    IF NEW.invoice_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_invoices WHERE id = NEW.invoice_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Счёт не относится к этому договору'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_addenda_child BEFORE INSERT OR UPDATE ON public.contract_addenda FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();
CREATE TRIGGER contract_invoices_child BEFORE INSERT OR UPDATE ON public.contract_invoices FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();
CREATE TRIGGER contract_files_child BEFORE INSERT OR UPDATE ON public.contract_files FOR EACH ROW EXECUTE FUNCTION public.crm_contract_child();

-- Generated Word files of an agreement are versioned separately from the contract's own files.
ALTER TABLE public.document_files ADD COLUMN addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE CASCADE;
ALTER TABLE public.document_files DROP CONSTRAINT document_files_document_id_version_key;
CREATE UNIQUE INDEX document_files_version_key ON public.document_files(document_id, version) WHERE addendum_id IS NULL;
CREATE UNIQUE INDEX document_files_addendum_version_key ON public.document_files(addendum_id, version) WHERE addendum_id IS NOT NULL;

-- ─────────────── 0024_contract_files_server_only.sql ───────────────
-- Stored-file paths are trusted by server code that signs and removes files with the service role,
-- so only that server code may write them, and a path must sit in its own contract's folder.
REVOKE INSERT, UPDATE ON public.contract_files FROM authenticated;
ALTER TABLE public.contract_files ADD CONSTRAINT contract_files_path_check CHECK (path LIKE 'contracts/' || document_id::text || '/%');
-- ─────────────── 0025_facsimile.sql ───────────────
ALTER TABLE public.organization
  ADD COLUMN signature_path text NOT NULL DEFAULT '' CHECK (signature_path = '' OR signature_path LIKE 'facsimile/%'),
  ADD COLUMN stamp_path text NOT NULL DEFAULT '' CHECK (stamp_path = '' OR stamp_path LIKE 'facsimile/%'),
  ADD COLUMN signature_width_mm integer NOT NULL DEFAULT 40 CHECK (signature_width_mm BETWEEN 10 AND 120),
  ADD COLUMN stamp_width_mm integer NOT NULL DEFAULT 42 CHECK (stamp_width_mm BETWEEN 10 AND 120);

ALTER TABLE public.user_roles ADD COLUMN facsimile boolean NOT NULL DEFAULT false;

ALTER TABLE public.document_files ADD COLUMN facsimile boolean NOT NULL DEFAULT false;
-- ─────────────── 0026_individual_passport_details.sql ───────────────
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
-- ─────────────── 0027_clear_passport_for_non_individuals.sql ───────────────
CREATE OR REPLACE FUNCTION public.crm_normalize_client()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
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
  IF NEW.type <> 'Физическое лицо' THEN
    NEW.passport_series := '';
    NEW.passport_number := '';
    NEW.passport_issued_by := '';
    NEW.passport_issue_date := NULL;
    NEW.passport_department_code := '';
    NEW.birth_date := NULL;
  END IF;
  RETURN NEW;
END $function$;

UPDATE public.clients
SET passport_series = '', passport_number = '', passport_issued_by = '', passport_issue_date = NULL, passport_department_code = '', birth_date = NULL
WHERE type <> 'Физическое лицо';
-- ─────────────── 0028_contract_type.sql ───────────────
ALTER TABLE public.documents ADD COLUMN contract_type text NOT NULL DEFAULT '';
UPDATE public.documents SET contract_type = 'С фиксированной стоимостью' WHERE kind = 'Договор';

-- A framework contract names services and prices only: no quantities, no total, and it may have no services at all.
CREATE OR REPLACE FUNCTION public.validate_crm_document() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb; s numeric := 0; framework boolean;
BEGIN
  IF NEW.kind <> 'Договор' THEN NEW.contract_type := '';
  ELSIF NEW.contract_type NOT IN ('Рамочный', 'С фиксированной стоимостью') THEN RAISE EXCEPTION 'Выберите вид договора';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'Договор' AND NEW.kind = 'Договор' AND NEW.contract_type IS DISTINCT FROM OLD.contract_type THEN
    RAISE EXCEPTION 'Вид договора выбирается при создании и не меняется';
  END IF;
  framework := NEW.kind = 'Договор' AND NEW.contract_type = 'Рамочный';
  IF framework AND (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id)
     AND EXISTS (SELECT 1 FROM public.clients WHERE id = NEW.client_id AND type = 'Физическое лицо') THEN
    RAISE EXCEPTION 'Рамочный договор заключается только с организацией или индивидуальным предпринимателем';
  END IF;
  IF NOT framework AND jsonb_array_length(NEW.items) = 0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF length(trim(item->>'name')) = 0 OR coalesce((item->>'hours')::numeric, 0) < 0 OR (item->>'price')::numeric < 0
       OR (framework AND (item->>'quantity')::numeric <> 0) OR (NOT framework AND (item->>'quantity')::numeric < 1) THEN
      RAISE EXCEPTION 'Проверьте позиции документа';
    END IF;
    s := s + (item->>'quantity')::numeric * (item->>'price')::numeric;
  END LOOP;
  NEW.total := round(s, 2);
  RETURN NEW;
END $function$;

ALTER TABLE public.documents ADD CONSTRAINT documents_contract_type_check CHECK ((kind = 'Договор' AND contract_type IN ('Рамочный', 'С фиксированной стоимостью')) OR (kind <> 'Договор' AND contract_type = ''));

-- Templates may be meant for one kind of contract; none marked = any kind.
ALTER TABLE public.document_templates ADD COLUMN contract_types text[] NOT NULL DEFAULT '{}' CHECK (contract_types <@ ARRAY['Рамочный', 'С фиксированной стоимостью']);
-- ─────────────── 0029_framework_service_directions.sql ───────────────
CREATE OR REPLACE FUNCTION public.framework_service_directions() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE item jsonb; result jsonb := '[]'::jsonb; d public.service_directions; svc public.services; parent_number bigint;
BEGIN
 IF NEW.kind <> 'Договор' OR NEW.contract_type <> 'Рамочный' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND NEW.items IS NOT DISTINCT FROM OLD.items THEN RETURN NEW; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  d := NULL; svc := NULL;
  IF coalesce(item->>'service_id','') <> '' THEN SELECT * INTO svc FROM public.services WHERE id = (item->>'service_id')::uuid; END IF;
  IF coalesce(item->>'direction_id','') <> '' THEN SELECT * INTO d FROM public.service_directions WHERE id = (item->>'direction_id')::uuid;
  ELSIF svc.id IS NOT NULL THEN SELECT * INTO d FROM public.service_directions WHERE id = svc.direction_id;
  END IF;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Выберите направление для каждой услуги рамочного договора'; END IF;
  IF svc.id IS NOT NULL AND svc.direction_id <> d.id THEN RAISE EXCEPTION 'Направление не соответствует услуге справочника'; END IF;
  SELECT number INTO parent_number FROM public.service_directions WHERE id = d.parent_id;
  result := result || jsonb_build_array(item || jsonb_build_object('direction_id', d.id, 'direction_name', d.name, 'direction_order', coalesce(parent_number, d.number) * 1000000 + CASE WHEN d.parent_id IS NULL THEN 0 ELSE d.number END, 'service_order', coalesce(svc.number, 2147483647)));
 END LOOP;
 NEW.items := result; RETURN NEW;
END $$;
CREATE TRIGGER framework_service_directions BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.framework_service_directions();
-- ─────────────── 0030_contract_service_acts.sql ───────────────
ALTER TABLE public.contract_files DROP CONSTRAINT contract_files_kind_check;
ALTER TABLE public.contract_files ADD CONSTRAINT contract_files_kind_check CHECK (kind IN ('scan', 'edited', 'invoice', 'act', 'other'));
-- ─────────────── 0031_tender_contracts.sql ───────────────
ALTER TABLE public.documents
  ADD COLUMN service_start date,
  ADD COLUMN service_end date,
  ADD COLUMN purchase_number text NOT NULL DEFAULT '',
  ADD COLUMN purchase_url text NOT NULL DEFAULT '',
  ADD COLUMN purchase_subject text NOT NULL DEFAULT '';

ALTER TABLE public.documents DROP CONSTRAINT documents_kind_check;
ALTER TABLE public.documents ADD CONSTRAINT documents_kind_check CHECK (kind IN ('Предложение', 'Договор', 'Контракт'));
ALTER TABLE public.documents ADD CONSTRAINT documents_tender_check CHECK (
  (kind = 'Контракт' AND domain = 'training' AND service_start IS NOT NULL AND service_end IS NOT NULL AND service_end >= service_start)
  OR (kind <> 'Контракт' AND service_start IS NULL AND service_end IS NULL AND purchase_number = '' AND purchase_url = '' AND purchase_subject = ''));
ALTER TABLE public.documents ADD CONSTRAINT documents_purchase_check CHECK (
  char_length(purchase_number) <= 120 AND char_length(purchase_subject) <= 3000 AND char_length(purchase_url) <= 1000 AND (purchase_url = '' OR purchase_url ~* '^https?://[^[:space:]]+$'));

ALTER TABLE public.contract_files DROP CONSTRAINT contract_files_kind_check;
ALTER TABLE public.contract_files ADD CONSTRAINT contract_files_kind_check CHECK (kind IN ('scan', 'edited', 'invoice', 'act', 'purchase', 'other'));

ALTER TABLE public.directories DROP CONSTRAINT directories_kind_check;
ALTER TABLE public.directories ADD CONSTRAINT directories_kind_check CHECK (kind IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'tender_status', 'client_source'));
INSERT INTO public.directories (kind, value, position) VALUES ('tender_status', 'Действует', 10), ('tender_status', 'Исполнен', 20);

CREATE OR REPLACE FUNCTION public.crm_number_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE y integer := extract(year FROM NEW.date)::integer; n integer;
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  IF NEW.kind = 'Предложение' THEN
    INSERT INTO public.document_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := 'КП-' || y || '/' || lpad(n::text, 4, '0');
  ELSIF NEW.kind = 'Договор' THEN
    INSERT INTO public.contract_counters AS c (year, value) VALUES (y, 1)
      ON CONFLICT (year) DO UPDATE SET value = c.value + 1 RETURNING value INTO n;
    NEW.number := n || '-' || y || '/УЦ';
  ELSIF NEW.kind = 'Контракт' THEN
    -- The customer's own number, typed in by the manager.
    NEW.number := btrim(NEW.number);
    IF NEW.number = '' OR NEW.number = 'авто' THEN RAISE EXCEPTION 'Укажите номер контракта'; END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_keep_proposal_number() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF OLD.demo THEN RETURN NEW; END IF;
  NEW.kind := OLD.kind;
  IF OLD.kind = 'Контракт' THEN
    NEW.number := btrim(NEW.number);
    IF NEW.number = '' OR NEW.number = 'авто' THEN RAISE EXCEPTION 'Укажите номер контракта'; END IF;
  ELSE NEW.number := OLD.number;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.validate_crm_document() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb; s numeric := 0; framework boolean;
BEGIN
  IF NEW.kind <> 'Договор' THEN NEW.contract_type := '';
  ELSIF NEW.contract_type NOT IN ('Рамочный', 'С фиксированной стоимостью') THEN RAISE EXCEPTION 'Выберите вид договора';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'Договор' AND NEW.kind = 'Договор' AND NEW.contract_type IS DISTINCT FROM OLD.contract_type THEN
    RAISE EXCEPTION 'Вид договора выбирается при создании и не меняется';
  END IF;
  IF NEW.kind = 'Контракт' THEN
    IF NEW.domain <> 'training' THEN RAISE EXCEPTION 'Контракты ведутся в разделе обучения'; END IF;
    IF NEW.service_start IS NULL OR NEW.service_end IS NULL THEN RAISE EXCEPTION 'Укажите срок оказания услуг: дату начала и дату окончания'; END IF;
    IF NEW.service_end < NEW.service_start THEN RAISE EXCEPTION 'Дата окончания оказания услуг не может быть раньше даты начала'; END IF;
    NEW.purchase_number := btrim(NEW.purchase_number); NEW.purchase_url := btrim(NEW.purchase_url); NEW.purchase_subject := btrim(NEW.purchase_subject);
    IF NEW.purchase_url <> '' AND NEW.purchase_url !~* '^https?://[^[:space:]]+$' THEN RAISE EXCEPTION 'Ссылка на закупку должна начинаться с http:// или https://'; END IF;
    -- The customer sends the contract itself: nothing is generated from a template or a proposal.
    NEW.template_id := NULL; NEW.proposal_id := NULL;
  ELSE
    NEW.service_start := NULL; NEW.service_end := NULL; NEW.purchase_number := ''; NEW.purchase_url := ''; NEW.purchase_subject := '';
  END IF;
  framework := NEW.kind = 'Договор' AND NEW.contract_type = 'Рамочный';
  IF framework AND (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id)
     AND EXISTS (SELECT 1 FROM public.clients WHERE id = NEW.client_id AND type = 'Физическое лицо') THEN
    RAISE EXCEPTION 'Рамочный договор заключается только с организацией или индивидуальным предпринимателем';
  END IF;
  IF NOT framework AND jsonb_array_length(NEW.items) = 0 THEN RAISE EXCEPTION 'Добавьте хотя бы одну услугу'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF length(trim(item->>'name')) = 0 OR coalesce((item->>'hours')::numeric, 0) < 0 OR (item->>'price')::numeric < 0
       OR (framework AND (item->>'quantity')::numeric <> 0) OR (NOT framework AND (item->>'quantity')::numeric < 1) THEN
      RAISE EXCEPTION 'Проверьте позиции документа';
    END IF;
    s := s + (item->>'quantity')::numeric * (item->>'price')::numeric;
  END LOOP;
  NEW.total := round(s, 2);
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_validate_directory() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус контрагента не найден в справочнике';
    END IF;
    IF NEW.source <> '' AND NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'client_source' AND value = NEW.source) THEN
      RAISE EXCEPTION 'Источник клиента не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'deals' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'deal_stage' AND value = NEW.stage) THEN
      RAISE EXCEPTION 'Этап сделки не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'tasks' THEN
    IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'task_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус задачи не найден в справочнике';
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    IF NEW.demo THEN RETURN NEW; END IF;
    IF NEW.kind = 'Договор' THEN
      IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'contract_status' AND value = NEW.status) THEN
        RAISE EXCEPTION 'Статус договора не найден в справочнике';
      END IF;
    ELSIF NEW.kind = 'Контракт' THEN
      IF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'tender_status' AND value = NEW.status) THEN
        RAISE EXCEPTION 'Статус контракта не найден в справочнике';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.directories WHERE kind = 'document_status' AND value = NEW.status) THEN
      RAISE EXCEPTION 'Статус документа не найден в справочнике';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.crm_contract_child() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind IN ('Договор', 'Контракт') AND NOT demo) THEN RAISE EXCEPTION 'Договор недоступен'; END IF;
  IF TG_TABLE_NAME = 'contract_addenda' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM 1 FROM public.documents WHERE id = NEW.document_id FOR UPDATE;
      SELECT coalesce(max(number), 0) + 1 INTO NEW.number FROM public.contract_addenda WHERE document_id = NEW.document_id;
    ELSE NEW.number := OLD.number; NEW.document_id := OLD.document_id; NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.addendum_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_addenda WHERE id = NEW.addendum_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Дополнительное соглашение не относится к этому договору'; END IF;
  -- Field access must stay inside this branch: invoices have no invoice_id.
  IF TG_TABLE_NAME = 'contract_files' THEN
    IF NEW.invoice_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contract_invoices WHERE id = NEW.invoice_id AND document_id = NEW.document_id) THEN RAISE EXCEPTION 'Счёт не относится к этому договору'; END IF;
    IF NEW.kind = 'purchase' AND NOT EXISTS (SELECT 1 FROM public.documents WHERE id = NEW.document_id AND kind = 'Контракт') THEN RAISE EXCEPTION 'Файлы закупки прикрепляются только к контракту'; END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.manage_directory(_action text, _id uuid DEFAULT NULL::uuid, _kind text DEFAULT NULL::text, _value text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  entry public.directories%ROWTYPE;
  result_id uuid;
  new_value text;
  remaining integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Это действие доступно только администратору';
  END IF;
  IF _action = 'add' THEN
    IF _kind NOT IN ('client_status', 'deal_stage', 'task_status', 'document_status', 'contract_status', 'tender_status', 'client_source') THEN
      RAISE EXCEPTION 'Неизвестный справочник';
    END IF;
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    INSERT INTO public.directories (kind, value, position)
      SELECT _kind, new_value, coalesce(max(position), 0) + 10 FROM public.directories WHERE kind = _kind
      RETURNING id INTO result_id;
    RETURN result_id;
  END IF;
  SELECT * INTO entry FROM public.directories WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Значение справочника не найдено';
  END IF;
  IF _action = 'rename' THEN
    new_value := btrim(coalesce(_value, ''));
    IF char_length(new_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Введите значение длиной от 1 до 120 символов';
    END IF;
    UPDATE public.directories SET value = new_value WHERE id = entry.id;
    IF entry.value <> new_value THEN
      IF entry.kind = 'client_status' THEN
        UPDATE public.clients SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'deal_stage' THEN
        UPDATE public.deals SET stage = new_value, updated_at = now() WHERE stage = entry.value;
      ELSIF entry.kind = 'task_status' THEN
        UPDATE public.tasks SET status = new_value, updated_at = now() WHERE status = entry.value;
      ELSIF entry.kind = 'document_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Предложение';
      ELSIF entry.kind = 'contract_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Договор';
      ELSIF entry.kind = 'tender_status' THEN
        UPDATE public.documents SET status = new_value, updated_at = now() WHERE status = entry.value AND kind = 'Контракт';
      ELSIF entry.kind = 'client_source' THEN
        UPDATE public.clients SET source = new_value, updated_at = now() WHERE source = entry.value;
      END IF;
    END IF;
    RETURN entry.id;
  ELSIF _action = 'delete' THEN
    IF entry.behavior IS NOT NULL THEN
      RAISE EXCEPTION 'Это служебное значение нельзя удалить, но его можно переименовать';
    END IF;
    SELECT count(*) INTO remaining FROM public.directories WHERE kind = entry.kind;
    IF remaining <= 1 THEN
      RAISE EXCEPTION 'В справочнике должно остаться хотя бы одно значение';
    END IF;
    IF entry.kind = 'client_status' AND EXISTS (SELECT 1 FROM public.clients WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    ELSIF entry.kind = 'deal_stage' AND EXISTS (SELECT 1 FROM public.deals WHERE stage = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в сделках';
    ELSIF entry.kind = 'task_status' AND EXISTS (SELECT 1 FROM public.tasks WHERE status = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в задачах';
    ELSIF entry.kind = 'document_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Предложение') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в документах';
    ELSIF entry.kind = 'contract_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Договор') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в договорах';
    ELSIF entry.kind = 'tender_status' AND EXISTS (SELECT 1 FROM public.documents WHERE status = entry.value AND kind = 'Контракт') THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в контрактах';
    ELSIF entry.kind = 'client_source' AND EXISTS (SELECT 1 FROM public.clients WHERE source = entry.value) THEN
      RAISE EXCEPTION 'Нельзя удалить значение: оно используется в карточках контрагентов';
    END IF;
    DELETE FROM public.directories WHERE id = entry.id;
    RETURN entry.id;
  END IF;
  RAISE EXCEPTION 'Неизвестное действие со справочником';
END;
$function$;
-- ─────────────── 0032_validate_tender_status.sql ───────────────
ALTER TABLE public.documents ADD CONSTRAINT documents_tender_status_check CHECK (kind <> 'Контракт' OR status IN ('Действует', 'Исполнен'));
CREATE OR REPLACE FUNCTION public.crm_validate_tender_items() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE item jsonb;
BEGIN
 IF NEW.kind <> 'Контракт' THEN RETURN NEW; END IF;
 IF jsonb_array_length(NEW.items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Добавьте от 1 до 100 услуг'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR char_length(btrim(item->>'name')) NOT BETWEEN 1 AND 1000 OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'price') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Проверьте наименование, количество и цену услуг контракта'; END IF;
  IF (item->>'quantity')::numeric < 1 OR (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric) OR (item->>'price')::numeric < 0 THEN RAISE EXCEPTION 'Количество должно быть целым и не меньше 1, цена не может быть отрицательной'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER b_tender_items BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.crm_validate_tender_items();

-- ─────────────── storage: бакеты (в миграциях их не было) ───────────────
insert into storage.buckets (id, name, public)
values ('crm-documents', 'crm-documents', false),
       ('client-files',   'client-files',   false)
on conflict (id) do nothing;

-- ─────────────── 2026-12-25_contract_document_flow.sql ───────────────
-- ============================================================
--  Вид документооборота по договору: бумажный или ЭДО,
--  оператор ЭДО и идентификатор участника.
--  Запускать в Supabase → SQL Editor → Run. Только добавление
--  колонок: существующие строки получают пустые значения.
-- ============================================================

alter table public.documents
  add column if not exists document_flow text not null default ''
    check (document_flow in ('', 'Бумажный', 'ЭДО')),
  add column if not exists edo_operator text not null default ''
    check (edo_operator in ('', 'КОНТУР ДИАЛОГ', 'ТЕНЗОР', 'КАЛУГА АСТРАЛ', 'ТАКСКОМ', 'ДРУГОЕ')),
  add column if not exists edo_identifier text not null default ''
    check (length(edo_identifier) <= 200);

-- Согласованность: бумажный обмен не хранит реквизиты ЭДО, а ЭДО без оператора неполон.
alter table public.documents
  drop constraint if exists documents_edo_consistency;
alter table public.documents
  add constraint documents_edo_consistency check (
    (document_flow in ('', 'Бумажный') and edo_operator = '' and edo_identifier = '')
    or
    (document_flow = 'ЭДО' and edo_operator <> '')
  );

-- Проверка результата
select column_name, data_type, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'documents'
   and column_name in ('document_flow', 'edo_operator', 'edo_identifier')
 order by column_name;

-- ─────────────── 2026-12-25_employee_roles_and_card.sql ───────────────
-- ============================================================
--  Роли «Бухгалтер» и «Методист» + поля карточки сотрудника.
--  Новые роли пока без прав: все проверки доступа смотрят на
--  admin/leader, поэтому бухгалтер и методист работают как менеджеры.
--  Запускать в Supabase → SQL Editor → Run.
-- ============================================================

-- Роли accountant и methodist уже в CREATE TYPE public.app_role выше.

alter table public.employees
  add column if not exists birth_date date,
  add column if not exists hired_at date,
  add column if not exists extension text not null default ''
    check (length(extension) <= 20);

-- Сотрудник не может родиться позже, чем принят на работу: проверка держит карточку непротиворечивой.
alter table public.employees
  drop constraint if exists employees_birth_before_hire;
alter table public.employees
  add constraint employees_birth_before_hire check (
    birth_date is null or hired_at is null or birth_date <= hired_at
  );

-- Проверка результата: значения enum читаем из каталога.
select e.enumlabel as role
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role'
 order by e.enumsortorder;
select column_name, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'employees'
   and column_name in ('birth_date', 'hired_at', 'extension')
 order by column_name;

-- ─────────────── 2026-12-26_contract_access_roles.sql ───────────────
-- ============================================================
--  Права доступа (RLS): бухгалтерия договора, файлы, допсоглашения.
--  Роли: admin, leader, manager, accountant, methodist.
--  Свой договор — documents.owner_id = auth.uid().
--
--  Что меняется:
--   * documents, clients — бухгалтер получает чтение ВСЕХ записей
--     (только чтение; создание/правка/удаление остаются у владельца
--     и руководителя/администратора, как раньше).
--   * contract_invoices — читает менеджер своего договора, бухгалтер,
--     руководитель, администратор; создаёт, меняет и удаляет только
--     бухгалтер и администратор.
--   * contract_files — читает менеджер своего договора, бухгалтер,
--     руководитель, администратор; файлы кроме счетов добавляет/меняет/
--     удаляет владелец договора, руководитель и администратор; файлы счёта
--     (invoice_id не пуст) — только бухгалтер и администратор.
--     INSERT/UPDATE у authenticated отозваны миграцией 0024: записи
--     создаёт сервер сервисной ролью, те же проверки добавлены в код.
--   * contract_addenda — читает менеджер своего договора, бухгалтер,
--     руководитель, администратор; меняет владелец, руководитель, админ;
--     бухгалтер только читает.
--   * document_files — читает владелец договора, бухгалтер, руководитель,
--     администратор (сформированные Word-файлы).
--
--  Что НЕ меняется:
--   * ограничивающие политики *_active_staff (доступ только активным
--     сотрудникам) — не трогаем;
--   * демо-записи: как и раньше, только чтение, детей у демо-договоров нет;
--   * методист работает как менеджер со своими записями;
--   * бакет crm-documents остаётся без политик storage (только сервисная
--     роль), проверки прав добавлены в серверные функции.
--
--  Запускать в Supabase → SQL Editor → Run. Один раз, целиком.
-- ============================================================


-- 1. Бухгалтер читает все документы и контрагентов. Демо — как раньше.
DROP POLICY IF EXISTS documents_read ON public.documents;
CREATE POLICY documents_read ON public.documents FOR SELECT TO authenticated
USING (
  demo
  OR owner_id = (SELECT auth.uid())
  OR (SELECT public.is_supervisor())
  OR (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role))
);

DROP POLICY IF EXISTS clients_read ON public.clients;
CREATE POLICY clients_read ON public.clients FOR SELECT TO authenticated
USING (
  demo
  OR owner_id = (SELECT auth.uid())
  OR (SELECT public.is_supervisor())
  OR (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role))
);

-- 2. Счета. Чтение следует видимости договора (подзапрос идёт под RLS
--    documents: владелец, бухгалтер, руководитель, администратор).
--    Запись — только бухгалтер и администратор.
DROP POLICY IF EXISTS contract_invoices_access ON public.contract_invoices;

CREATE POLICY contract_invoices_read ON public.contract_invoices FOR SELECT TO authenticated
USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo));

CREATE POLICY contract_invoices_insert ON public.contract_invoices FOR INSERT TO authenticated
WITH CHECK (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
);

CREATE POLICY contract_invoices_update ON public.contract_invoices FOR UPDATE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
)
WITH CHECK (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
);

CREATE POLICY contract_invoices_delete ON public.contract_invoices FOR DELETE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
);

-- 3. Допсоглашения. Чтение — по видимости договора; запись — владелец
--    договора, руководитель и администратор (бухгалтер только читает).
DROP POLICY IF EXISTS contract_addenda_access ON public.contract_addenda;

CREATE POLICY contract_addenda_read ON public.contract_addenda FOR SELECT TO authenticated
USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo));

CREATE POLICY contract_addenda_insert ON public.contract_addenda FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

CREATE POLICY contract_addenda_update ON public.contract_addenda FOR UPDATE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

CREATE POLICY contract_addenda_delete ON public.contract_addenda FOR DELETE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

-- 4. Файлы договора. Чтение — по видимости договора. Запись/удаление:
--    файл счёта (invoice_id не пуст либо kind='invoice') — бухгалтер и
--    администратор; прочий файл — владелец договора, руководитель и администратор.
--    INSERT/UPDATE отозваны у authenticated (0024): политики держим
--    согласованными с серверными проверками на случай будущих грантов.
DROP POLICY IF EXISTS contract_files_access ON public.contract_files;

CREATE POLICY contract_files_read ON public.contract_files FOR SELECT TO authenticated
USING (document_id IN (SELECT id FROM public.documents WHERE NOT demo));

CREATE POLICY contract_files_insert ON public.contract_files FOR INSERT TO authenticated
WITH CHECK (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.is_supervisor())))
  )
);

CREATE POLICY contract_files_update ON public.contract_files FOR UPDATE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.is_supervisor())))
  )
)
WITH CHECK (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.is_supervisor())))
  )
);

CREATE POLICY contract_files_delete ON public.contract_files FOR DELETE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.is_supervisor())))
  )
);

-- 5. Сформированные Word-файлы: владелец договора, бухгалтер, руководитель,
--    администратор. Демо-документы исключены, как и раньше.
DROP POLICY IF EXISTS document_files_read ON public.document_files;
CREATE POLICY document_files_read ON public.document_files FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_id AND NOT d.demo
      AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()) OR (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role)))
  )
);


-- Проверка результата: политики шести таблиц. Ограничивающие
-- *_active_staff должны остаться на месте (по одной на таблицу).
SELECT tablename, policyname, cmd, permissive
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('documents', 'clients', 'contract_invoices', 'contract_files', 'contract_addenda', 'document_files')
ORDER BY tablename, policyname;


-- ─────────────── 2026-12-26_contract_positions.sql ───────────────
-- Позиции договора для будущих заявок.
-- 1) documents.payment_mode (режим оплаты) + обязательность перед «Подписан».
-- 2) Постоянный item_id в позициях documents.items (backfill существующих).
-- 3) contract_addenda.items (позиции соглашения) + signed_at (подписание).
-- 4) Подписанное соглашение неизменно (RLS + триггер), учитывается в позициях.
-- 5) Функция contract_positions(document_id): позиции договора с учётом
--    подписанных соглашений по порядку; права наследуются через RLS.
-- Применять к боевой БД вручную. Идемпотентно (IF NOT EXISTS / DROP IF EXISTS).


-- ---------------------------------------------------------------------------
-- 1. Режим оплаты договора.
-- ---------------------------------------------------------------------------
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS payment_mode text;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_payment_mode_check;
ALTER TABLE public.documents ADD CONSTRAINT documents_payment_mode_check
  CHECK (payment_mode IS NULL OR payment_mode IN
    ('prepay', 'postpay_request', 'postpay_month', 'postpay_quarter'));

-- Существующие договоры и контракты получают prepay (текущий дефолт оплаты).
-- КП режим не нужен — остаётся NULL. Новые договоры создаются с NULL и
-- обязаны указать режим до перехода в «Подписан».
UPDATE public.documents SET payment_mode = 'prepay'
  WHERE kind IN ('Договор', 'Контракт') AND payment_mode IS NULL;

CREATE OR REPLACE FUNCTION public.crm_document_payment_mode() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.demo THEN RETURN NEW; END IF;
  -- Режим обязателен для подписанного договора; снять его у подписанного нельзя.
  IF NEW.kind = 'Договор' AND NEW.status = 'Подписан' AND NEW.payment_mode IS NULL THEN
    RAISE EXCEPTION 'Укажите режим оплаты перед подписанием договора';
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS document_payment_mode ON public.documents;
CREATE TRIGGER document_payment_mode BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.crm_document_payment_mode();

-- ---------------------------------------------------------------------------
-- 2. Постоянный item_id в позициях: заполняем существующие записи.
--    Триггер document_calculate перечитает позиции и пересчитает total тем же
--    значением; updated_at не трогаем. Порядок позиций сохраняется.
-- ---------------------------------------------------------------------------
UPDATE public.documents d
SET items = sub.items
FROM (
  SELECT d2.id, (
    SELECT jsonb_agg(
      CASE WHEN elem ? 'item_id' THEN elem
           ELSE elem || jsonb_build_object('item_id', gen_random_uuid()) END
      ORDER BY ord
    )
    FROM jsonb_array_elements(d2.items) WITH ORDINALITY AS t(elem, ord)
  ) AS items
  FROM public.documents d2
  WHERE jsonb_typeof(d2.items) = 'array' AND jsonb_array_length(d2.items) > 0
) sub
WHERE d.id = sub.id AND d.items IS DISTINCT FROM sub.items;

-- ---------------------------------------------------------------------------
-- 3. Позиции и подписание допсоглашений.
-- ---------------------------------------------------------------------------
ALTER TABLE public.contract_addenda ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]';
ALTER TABLE public.contract_addenda DROP CONSTRAINT IF EXISTS contract_addenda_items_array;
ALTER TABLE public.contract_addenda ADD CONSTRAINT contract_addenda_items_array
  CHECK (jsonb_typeof(items) = 'array');
ALTER TABLE public.contract_addenda ADD COLUMN IF NOT EXISTS signed_at date;

-- Структурная проверка позиций + неизменность после подписания (для всех ролей,
-- включая service_role). Подписание — отдельное действие: null -> дата один раз.
CREATE OR REPLACE FUNCTION public.crm_validate_addendum() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Подписанное соглашение нельзя изменить: создайте новое';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Соглашение подписывается отдельным действием после сохранения';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
    IF jsonb_typeof(item->'item_id') <> 'string' OR length(btrim(item->>'item_id')) = 0 THEN
      RAISE EXCEPTION 'У каждой позиции соглашения должен быть item_id';
    END IF;
    IF jsonb_exists(item, 'quantity') AND (item->>'quantity')::numeric < 0 THEN
      RAISE EXCEPTION 'Добавленное количество не может быть отрицательным';
    END IF;
    IF jsonb_exists(item, 'price') AND (item->>'price')::numeric < 0 THEN
      RAISE EXCEPTION 'Цена позиции не может быть отрицательной';
    END IF;
  END LOOP;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS addendum_validate ON public.contract_addenda;
CREATE TRIGGER addendum_validate BEFORE INSERT OR UPDATE ON public.contract_addenda
  FOR EACH ROW EXECUTE FUNCTION public.crm_validate_addendum();

-- ---------------------------------------------------------------------------
-- 4. Политики соглашений: править/удалять только неподписанное; подписывать
--    (ставить signed_at) — владелец договора, руководитель, администратор.
--    Бухгалтер читает (contract_addenda_read без изменений). RESTRICTIVE
--    contract_addenda_active_staff не трогаем.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS contract_addenda_insert ON public.contract_addenda;
CREATE POLICY contract_addenda_insert ON public.contract_addenda FOR INSERT TO authenticated
WITH CHECK (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS contract_addenda_update ON public.contract_addenda;
CREATE POLICY contract_addenda_update ON public.contract_addenda FOR UPDATE TO authenticated
USING (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS contract_addenda_delete ON public.contract_addenda;
CREATE POLICY contract_addenda_delete ON public.contract_addenda FOR DELETE TO authenticated
USING (
  signed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

-- ---------------------------------------------------------------------------
-- 5. Позиции договора с учётом подписанных соглашений.
--    SECURITY INVOKER: RLS documents/contract_addenda сама ограничивает
--    видимость (менеджер — свои; бухгалтер/руководитель/админ — все; методист —
--    свои). Чужой договор -> пустой набор.
--    Количество суммируется (база + добавленное соглашениями), цена — последняя
--    по порядку соглашений (number, date, created_at). Новая позиция соглашения
--    получает собственный item_id и попадает в конец.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.contract_positions(p_document_id uuid)
RETURNS TABLE (
  item_id uuid, name text, doc text, hours numeric, quantity numeric, price numeric,
  unit text, currency text, summa numeric,
  direction_id uuid, direction_name text, direction_order integer,
  service_order integer, service_id uuid,
  added_quantity numeric, source_number integer
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           0 AS ord, pos::integer AS seq, 0 AS source_number
    FROM public.documents d,
         jsonb_array_elements(d.items) WITH ORDINALITY AS t(elem, pos)
    WHERE d.id = p_document_id
  ),
  ag AS (
    SELECT a.id, a.number,
           row_number() OVER (ORDER BY a.number, a.date, a.created_at) AS ord
    FROM public.contract_addenda a
    WHERE a.document_id = p_document_id AND a.signed_at IS NOT NULL
  ),
  delta AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           ag.ord, 0 AS seq, ag.number AS source_number
    FROM ag
    JOIN public.contract_addenda a ON a.id = ag.id
    CROSS JOIN LATERAL jsonb_array_elements(a.items) elem
  ),
  events AS (
    SELECT base.item_id, base.name, base.doc, base.hours, base.quantity, base.price, base.unit, base.currency,
           base.direction_id, base.direction_name, base.direction_order, base.service_order, base.service_id,
           base.ord, base.seq, 0 AS added, base.source_number FROM base
    UNION ALL
    SELECT delta.item_id, delta.name, delta.doc, delta.hours, delta.quantity, delta.price, delta.unit, delta.currency,
           delta.direction_id, delta.direction_name, delta.direction_order, delta.service_order, delta.service_id,
           delta.ord, delta.seq, delta.quantity AS added, delta.source_number FROM delta
  ),
  agg AS (
    SELECT events.item_id,
      sum(events.quantity) AS quantity,
      sum(events.added) AS added_quantity,
      (array_agg(events.price ORDER BY events.ord DESC) FILTER (WHERE events.price IS NOT NULL))[1] AS price,
      (array_agg(events.name ORDER BY events.ord DESC) FILTER (WHERE events.name IS NOT NULL))[1] AS name,
      (array_agg(events.doc ORDER BY events.ord DESC) FILTER (WHERE events.doc IS NOT NULL))[1] AS doc,
      (array_agg(events.hours ORDER BY events.ord DESC) FILTER (WHERE events.hours IS NOT NULL))[1] AS hours,
      (array_agg(events.unit ORDER BY events.ord DESC) FILTER (WHERE events.unit IS NOT NULL))[1] AS unit,
      (array_agg(events.currency ORDER BY events.ord DESC) FILTER (WHERE events.currency IS NOT NULL))[1] AS currency,
      (array_agg(events.direction_id ORDER BY events.ord DESC) FILTER (WHERE events.direction_id IS NOT NULL))[1] AS direction_id,
      (array_agg(events.direction_name ORDER BY events.ord DESC) FILTER (WHERE events.direction_name IS NOT NULL))[1] AS direction_name,
      (array_agg(events.direction_order ORDER BY events.ord DESC) FILTER (WHERE events.direction_order IS NOT NULL))[1] AS direction_order,
      (array_agg(events.service_order ORDER BY events.ord DESC) FILTER (WHERE events.service_order IS NOT NULL))[1] AS service_order,
      (array_agg(events.service_id ORDER BY events.ord DESC) FILTER (WHERE events.service_id IS NOT NULL))[1] AS service_id,
      bool_or(events.ord = 0) AS in_base,
      min(events.source_number) FILTER (WHERE events.ord > 0) AS intro_number,
      min(events.ord) AS first_ord,
      min(events.seq) FILTER (WHERE events.ord = 0) AS first_seq
    FROM events GROUP BY events.item_id
  )
  SELECT agg.item_id, agg.name, coalesce(agg.doc, ''), coalesce(agg.hours, 0),
         agg.quantity, coalesce(agg.price, 0), coalesce(agg.unit, ''),
         coalesce(agg.currency, 'Рубль'), round(agg.quantity * coalesce(agg.price, 0), 2),
         agg.direction_id, agg.direction_name, agg.direction_order,
         agg.service_order, agg.service_id, agg.added_quantity,
         CASE WHEN agg.in_base THEN 0 ELSE coalesce(agg.intro_number, 0) END
  FROM agg
  ORDER BY agg.first_ord, agg.first_seq NULLS LAST, agg.name;
END $function$;

GRANT EXECUTE ON FUNCTION public.contract_positions(uuid) TO authenticated, service_role;


-- ─────────────── 2026-12-26_training_requests.sql ───────────────
-- Заявки на обучение по договору.
-- 1) requests + request_services: состав заявки; названия/цены копируются из contract_positions.
-- 2) amount = обучение + услуги; остаток количества (фикс. стоимость) защищён триггерами.
-- 3) Заявка только по договору в статусе «Подписан»; программа — позиция unit='Человек'.
-- 4) contract_files.request_id: скан заявки; без скана нельзя submitted.
-- 5) registered ставит методист (или руководитель/админ) отдельной SECURITY DEFINER функцией.
-- 6) methodist_requests(): все заявки без цен (компания, программа, кол-во, статус, скан).
-- 7) RLS: менеджер — свои договоры, leader/admin — все, accountant читает, methodist — только функция.
-- Применять к боевой БД вручную. Идемпотентно.


-- ---------------------------------------------------------------------------
-- 1. Таблицы.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  program_name text NOT NULL DEFAULT '',
  unit_price numeric NOT NULL DEFAULT 0,
  learners_count integer NOT NULL DEFAULT 1 CHECK (learners_count >= 1),
  amount numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'registered', 'cancelled')),
  desired_start date,
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 3000),
  invoice_id uuid REFERENCES public.contract_invoices(id) ON DELETE SET NULL,
  reg_number text NOT NULL DEFAULT '' CHECK (char_length(reg_number) <= 80),
  reg_year integer,
  registered_at timestamptz,
  created_by uuid,
  demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS requests_document_idx ON public.requests(document_id, status);
CREATE INDEX IF NOT EXISTS requests_item_idx ON public.requests(document_id, item_id);

CREATE TABLE IF NOT EXISTS public.request_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  name text NOT NULL DEFAULT '',
  unit_price numeric NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  UNIQUE (request_id, item_id)
);
CREATE INDEX IF NOT EXISTS request_services_request_idx ON public.request_services(request_id);

-- Скан заявки.
ALTER TABLE public.contract_files ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS contract_files_request_idx ON public.contract_files(request_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.requests, public.request_services TO authenticated;
GRANT ALL ON public.requests, public.request_services TO service_role;
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_services ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. Позиция договора для заявки (из contract_positions, права через RLS).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_position(p_document_id uuid, p_item_id uuid)
RETURNS TABLE (name text, unit text, price numeric, quantity numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
  SELECT p.name, p.unit, p.price, p.quantity
  FROM public.contract_positions(p_document_id) p
  WHERE p.item_id = p_item_id;
$function$;
GRANT EXECUTE ON FUNCTION public.crm_request_position(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Заявка: копирование названия/цены, amount, остаток, статусы, скан.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' AND (doc.kind <> 'Договор' OR doc.status <> 'Подписан') THEN
    RAISE EXCEPTION 'Заявка создаётся только по договору в статусе «Подписан»';
  END IF;
  SELECT * INTO pos FROM public.crm_request_position(NEW.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция программы не найдена в договоре'; END IF;
  IF pos.unit <> 'Человек' THEN RAISE EXCEPTION 'Программа — позиция с единицей измерения «Человек»'; END IF;
  NEW.program_name := pos.name;
  NEW.unit_price := pos.price;
  -- Остаток программы: неотменённые заявки (включая черновики) резервируют количество.
  IF doc.contract_type = 'С фиксированной стоимостью' THEN
    SELECT coalesce(sum(learners_count), 0) INTO used FROM public.requests
      WHERE document_id = NEW.document_id AND item_id = NEW.item_id AND status <> 'cancelled' AND id <> NEW.id;
    IF used + NEW.learners_count > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток позиции «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  SELECT coalesce(sum(quantity * unit_price), 0) INTO svc_sum FROM public.request_services WHERE request_id = NEW.id;
  NEW.amount := round(NEW.learners_count * NEW.unit_price + svc_sum, 2);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'submitted' AND OLD.status = 'draft'
       AND NOT EXISTS (SELECT 1 FROM public.contract_files WHERE request_id = NEW.id) THEN
      RAISE EXCEPTION 'Прикрепите скан заявки перед отправкой';
    END IF;
    IF NEW.status = 'registered' AND OLD.status <> 'registered' AND current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Регистрация выполняется методистом через отдельную функцию';
    END IF;
    IF OLD.status <> 'draft' AND (NEW.learners_count <> OLD.learners_count OR NEW.item_id <> OLD.item_id
       OR NEW.desired_start IS DISTINCT FROM OLD.desired_start) THEN
      RAISE EXCEPTION 'Заявка уже отправлена: состав и количество меняются только в черновике';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS request_fill ON public.requests;
CREATE TRIGGER request_fill BEFORE INSERT OR UPDATE ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_fill();

-- ---------------------------------------------------------------------------
-- 4. Услуги заявки: копирование названия/цены, остаток, только черновик.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_request_service_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE req record; ctype text; pos record; used numeric;
BEGIN
  SELECT document_id, status INTO req FROM public.requests WHERE id = NEW.request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Заявка не найдена или у вас нет к ней доступа'; END IF;
  IF req.status <> 'draft' THEN RAISE EXCEPTION 'Услуги меняются только в черновике заявки'; END IF;
  SELECT contract_type INTO ctype FROM public.documents WHERE id = req.document_id;
  SELECT * INTO pos FROM public.crm_request_position(req.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция услуги не найдена в договоре'; END IF;
  IF pos.unit = 'Человек' THEN RAISE EXCEPTION 'Услуга — позиция с единицей измерения, отличной от «Человек»'; END IF;
  NEW.name := pos.name;
  NEW.unit_price := pos.price;
  IF ctype = 'С фиксированной стоимостью' THEN
    SELECT coalesce(sum(rs.quantity), 0) INTO used
      FROM public.request_services rs JOIN public.requests r ON r.id = rs.request_id
      WHERE r.document_id = req.document_id AND rs.item_id = NEW.item_id AND r.status <> 'cancelled' AND rs.id <> NEW.id;
    IF used + NEW.quantity > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток услуги «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS request_service_fill ON public.request_services;
CREATE TRIGGER request_service_fill BEFORE INSERT OR UPDATE ON public.request_services
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_service_fill();

-- Пересчёт amount при изменении услуг.
CREATE OR REPLACE FUNCTION public.crm_request_recalc() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE rid uuid;
BEGIN
  rid := coalesce(NEW.request_id, OLD.request_id);
  UPDATE public.requests
    SET amount = round(learners_count * unit_price + coalesce((SELECT sum(quantity * unit_price) FROM public.request_services WHERE request_id = rid), 0), 2),
        updated_at = now()
    WHERE id = rid;
  RETURN NULL;
END $function$;
DROP TRIGGER IF EXISTS request_recalc ON public.request_services;
CREATE TRIGGER request_recalc AFTER INSERT OR UPDATE OR DELETE ON public.request_services
  FOR EACH ROW EXECUTE FUNCTION public.crm_request_recalc();

-- ---------------------------------------------------------------------------
-- 5. Регистрация методистом и окно методиста без цен.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_request(p_id uuid, p_reg_number text, p_reg_year integer)
RETURNS TABLE (id uuid, status text, reg_number text, reg_year integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN
    RAISE EXCEPTION 'Регистрировать заявку может методист, руководитель или администратор';
  END IF;
  IF coalesce(btrim(p_reg_number), '') = '' OR p_reg_year IS NULL THEN
    RAISE EXCEPTION 'Укажите регистрационный номер и год';
  END IF;
  RETURN QUERY
  UPDATE public.requests
    SET status = 'registered', reg_number = btrim(p_reg_number), reg_year = p_reg_year, registered_at = now(), updated_at = now()
    WHERE public.requests.id = p_id AND public.requests.status = 'submitted'
    RETURNING public.requests.id, public.requests.status, public.requests.reg_number, public.requests.reg_year;
  IF NOT FOUND THEN RAISE EXCEPTION 'Регистрировать можно только отправленную заявку'; END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.register_request(uuid, text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.methodist_requests()
RETURNS TABLE (id uuid, company text, program_name text, learners_count integer, status text, scan_name text, scan_file_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN RAISE EXCEPTION 'Недостаточно прав'; END IF;
  RETURN QUERY
  SELECT q.id, c.name, q.program_name, q.learners_count, q.status, f.name, f.id
  FROM public.requests q
  JOIN public.documents d ON d.id = q.document_id
  JOIN public.clients c ON c.id = d.client_id
  LEFT JOIN LATERAL (
    SELECT cf.id, cf.name FROM public.contract_files cf WHERE cf.request_id = q.id ORDER BY cf.created_at DESC LIMIT 1
  ) f ON true
  WHERE NOT q.demo;
END $function$;
GRANT EXECUTE ON FUNCTION public.methodist_requests() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS requests_active_staff ON public.requests;
CREATE POLICY requests_active_staff ON public.requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));
DROP POLICY IF EXISTS request_services_active_staff ON public.request_services;
CREATE POLICY request_services_active_staff ON public.request_services AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.crm_is_active())) WITH CHECK ((SELECT public.crm_is_active()));

DROP POLICY IF EXISTS requests_read ON public.requests;
CREATE POLICY requests_read ON public.requests FOR SELECT TO authenticated
USING (
  demo
  OR EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid()))
  OR (SELECT public.is_supervisor())
  OR (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role))
);
DROP POLICY IF EXISTS requests_insert ON public.requests;
CREATE POLICY requests_insert ON public.requests FOR INSERT TO authenticated
WITH CHECK (
  NOT demo
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);
DROP POLICY IF EXISTS requests_update ON public.requests;
CREATE POLICY requests_update ON public.requests FOR UPDATE TO authenticated
USING (
  NOT demo
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);
DROP POLICY IF EXISTS requests_delete ON public.requests;
CREATE POLICY requests_delete ON public.requests FOR DELETE TO authenticated
USING (
  status = 'draft'
  AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND NOT d.demo
    AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);

DROP POLICY IF EXISTS request_services_read ON public.request_services;
CREATE POLICY request_services_read ON public.request_services FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.requests q WHERE q.id = request_id));
DROP POLICY IF EXISTS request_services_write ON public.request_services;
CREATE POLICY request_services_write ON public.request_services FOR ALL TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.requests q JOIN public.documents d ON d.id = q.document_id
    WHERE q.id = request_id AND q.status = 'draft' AND NOT q.demo
      AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.requests q JOIN public.documents d ON d.id = q.document_id
    WHERE q.id = request_id AND q.status = 'draft' AND NOT q.demo
      AND (d.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor())))
);


-- ─────────────── 2026-12-26_requests_for_tenders.sql ───────────────
-- Заявки на обучение и по КОНТРАКТУ, как по договору:
-- 1) договор — статус «Подписан», контракт — статус «Действует» («Исполнен» — нельзя);
-- 2) остаток количества: у контракта всегда по количеству позиции (фиксированный объём закупки),
--    у договора — только при contract_type = 'С фиксированной стоимостью'.
-- Меняются только два триггера; таблицы, RLS и функции методиста/регистрации не затрагиваются.
-- Применять к боевой БД вручную. Идемпотентно.


CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric; limited boolean;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF doc.kind = 'Договор' AND doc.status <> 'Подписан' THEN
      RAISE EXCEPTION 'Заявка создаётся только по договору в статусе «Подписан»';
    END IF;
    IF doc.kind = 'Контракт' AND doc.status <> 'Действует' THEN
      RAISE EXCEPTION 'Заявка создаётся только по контракту в статусе «Действует»';
    END IF;
    IF doc.kind NOT IN ('Договор', 'Контракт') THEN
      RAISE EXCEPTION 'Заявки создаются только по договору или контракту';
    END IF;
  END IF;
  SELECT * INTO pos FROM public.crm_request_position(NEW.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция программы не найдена в договоре'; END IF;
  IF pos.unit <> 'Человек' THEN RAISE EXCEPTION 'Программа — позиция с единицей измерения «Человек»'; END IF;
  NEW.program_name := pos.name;
  NEW.unit_price := pos.price;
  -- Остаток программы: неотменённые заявки (включая черновики) резервируют количество.
  limited := doc.kind = 'Контракт' OR doc.contract_type = 'С фиксированной стоимостью';
  IF limited THEN
    SELECT coalesce(sum(learners_count), 0) INTO used FROM public.requests
      WHERE document_id = NEW.document_id AND item_id = NEW.item_id AND status <> 'cancelled' AND id <> NEW.id;
    IF used + NEW.learners_count > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток позиции «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  SELECT coalesce(sum(quantity * unit_price), 0) INTO svc_sum FROM public.request_services WHERE request_id = NEW.id;
  NEW.amount := round(NEW.learners_count * NEW.unit_price + svc_sum, 2);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'submitted' AND OLD.status = 'draft'
       AND NOT EXISTS (SELECT 1 FROM public.contract_files WHERE request_id = NEW.id) THEN
      RAISE EXCEPTION 'Прикрепите скан заявки перед отправкой';
    END IF;
    IF NEW.status = 'registered' AND OLD.status <> 'registered' AND current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Регистрация выполняется методистом через отдельную функцию';
    END IF;
    IF OLD.status <> 'draft' AND (NEW.learners_count <> OLD.learners_count OR NEW.item_id <> OLD.item_id
       OR NEW.desired_start IS DISTINCT FROM OLD.desired_start) THEN
      RAISE EXCEPTION 'Заявка уже отправлена: состав и количество меняются только в черновике';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.crm_request_service_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE req record; doc record; pos record; used numeric; limited boolean;
BEGIN
  SELECT document_id, status INTO req FROM public.requests WHERE id = NEW.request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Заявка не найдена или у вас нет к ней доступа'; END IF;
  IF req.status <> 'draft' THEN RAISE EXCEPTION 'Услуги меняются только в черновике заявки'; END IF;
  SELECT kind, contract_type INTO doc FROM public.documents WHERE id = req.document_id;
  SELECT * INTO pos FROM public.crm_request_position(req.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция услуги не найдена в договоре'; END IF;
  IF pos.unit = 'Человек' THEN RAISE EXCEPTION 'Услуга — позиция с единицей измерения, отличной от «Человек»'; END IF;
  NEW.name := pos.name;
  NEW.unit_price := pos.price;
  limited := doc.kind = 'Контракт' OR doc.contract_type = 'С фиксированной стоимостью';
  IF limited THEN
    SELECT coalesce(sum(rs.quantity), 0) INTO used
      FROM public.request_services rs JOIN public.requests r ON r.id = rs.request_id
      WHERE r.document_id = req.document_id AND rs.item_id = NEW.item_id AND r.status <> 'cancelled' AND rs.id <> NEW.id;
    IF used + NEW.quantity > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток услуги «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  RETURN NEW;
END $function$;


-- ─────────────── 2026-12-26_fix_requests_functions.sql ───────────────
-- Корректировка функций после применения 2026-12-26_contract_positions.sql и
-- 2026-12-26_training_requests.sql:
-- 1) contract_positions: устранена неоднозначность имён (RETURNS TABLE vs колонки CTE) — 42702;
--    added_quantity считает только количество, добавленное соглашениями (база = 0).
-- 2) register_request / methodist_requests: проверка роли отсекает и NULL (аноним), иначе обход прав.
-- Применять к боевой БД вручную. Идемпотентно.


CREATE OR REPLACE FUNCTION public.contract_positions(p_document_id uuid)
RETURNS TABLE (
  item_id uuid, name text, doc text, hours numeric, quantity numeric, price numeric,
  unit text, currency text, summa numeric,
  direction_id uuid, direction_name text, direction_order integer,
  service_order integer, service_id uuid,
  added_quantity numeric, source_number integer
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           0 AS ord, pos::integer AS seq, 0 AS source_number
    FROM public.documents d,
         jsonb_array_elements(d.items) WITH ORDINALITY AS t(elem, pos)
    WHERE d.id = p_document_id
  ),
  ag AS (
    SELECT a.id, a.number,
           row_number() OVER (ORDER BY a.number, a.date, a.created_at) AS ord
    FROM public.contract_addenda a
    WHERE a.document_id = p_document_id AND a.signed_at IS NOT NULL
  ),
  delta AS (
    SELECT (elem->>'item_id')::uuid AS item_id,
           elem->>'name' AS name, elem->>'doc' AS doc,
           (elem->>'hours')::numeric AS hours,
           coalesce((elem->>'quantity')::numeric, 0) AS quantity,
           (elem->>'price')::numeric AS price,
           elem->>'unit' AS unit, elem->>'currency' AS currency,
           (elem->>'direction_id')::uuid AS direction_id,
           elem->>'direction_name' AS direction_name,
           (elem->>'direction_order')::integer AS direction_order,
           (elem->>'service_order')::integer AS service_order,
           (elem->>'service_id')::uuid AS service_id,
           ag.ord, 0 AS seq, ag.number AS source_number
    FROM ag
    JOIN public.contract_addenda a ON a.id = ag.id
    CROSS JOIN LATERAL jsonb_array_elements(a.items) elem
  ),
  events AS (
    SELECT base.item_id, base.name, base.doc, base.hours, base.quantity, base.price, base.unit, base.currency,
           base.direction_id, base.direction_name, base.direction_order, base.service_order, base.service_id,
           base.ord, base.seq, 0 AS added, base.source_number FROM base
    UNION ALL
    SELECT delta.item_id, delta.name, delta.doc, delta.hours, delta.quantity, delta.price, delta.unit, delta.currency,
           delta.direction_id, delta.direction_name, delta.direction_order, delta.service_order, delta.service_id,
           delta.ord, delta.seq, delta.quantity AS added, delta.source_number FROM delta
  ),
  agg AS (
    SELECT events.item_id,
      sum(events.quantity) AS quantity,
      sum(events.added) AS added_quantity,
      (array_agg(events.price ORDER BY events.ord DESC) FILTER (WHERE events.price IS NOT NULL))[1] AS price,
      (array_agg(events.name ORDER BY events.ord DESC) FILTER (WHERE events.name IS NOT NULL))[1] AS name,
      (array_agg(events.doc ORDER BY events.ord DESC) FILTER (WHERE events.doc IS NOT NULL))[1] AS doc,
      (array_agg(events.hours ORDER BY events.ord DESC) FILTER (WHERE events.hours IS NOT NULL))[1] AS hours,
      (array_agg(events.unit ORDER BY events.ord DESC) FILTER (WHERE events.unit IS NOT NULL))[1] AS unit,
      (array_agg(events.currency ORDER BY events.ord DESC) FILTER (WHERE events.currency IS NOT NULL))[1] AS currency,
      (array_agg(events.direction_id ORDER BY events.ord DESC) FILTER (WHERE events.direction_id IS NOT NULL))[1] AS direction_id,
      (array_agg(events.direction_name ORDER BY events.ord DESC) FILTER (WHERE events.direction_name IS NOT NULL))[1] AS direction_name,
      (array_agg(events.direction_order ORDER BY events.ord DESC) FILTER (WHERE events.direction_order IS NOT NULL))[1] AS direction_order,
      (array_agg(events.service_order ORDER BY events.ord DESC) FILTER (WHERE events.service_order IS NOT NULL))[1] AS service_order,
      (array_agg(events.service_id ORDER BY events.ord DESC) FILTER (WHERE events.service_id IS NOT NULL))[1] AS service_id,
      bool_or(events.ord = 0) AS in_base,
      min(events.source_number) FILTER (WHERE events.ord > 0) AS intro_number,
      min(events.ord) AS first_ord,
      min(events.seq) FILTER (WHERE events.ord = 0) AS first_seq
    FROM events GROUP BY events.item_id
  )
  SELECT agg.item_id, agg.name, coalesce(agg.doc, ''), coalesce(agg.hours, 0),
         agg.quantity, coalesce(agg.price, 0), coalesce(agg.unit, ''),
         coalesce(agg.currency, 'Рубль'), round(agg.quantity * coalesce(agg.price, 0), 2),
         agg.direction_id, agg.direction_name, agg.direction_order,
         agg.service_order, agg.service_id, agg.added_quantity,
         CASE WHEN agg.in_base THEN 0 ELSE coalesce(agg.intro_number, 0) END
  FROM agg
  ORDER BY agg.first_ord, agg.first_seq NULLS LAST, agg.name;
END $function$;

CREATE OR REPLACE FUNCTION public.register_request(p_id uuid, p_reg_number text, p_reg_year integer)
RETURNS TABLE (id uuid, status text, reg_number text, reg_year integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN
    RAISE EXCEPTION 'Регистрировать заявку может методист, руководитель или администратор';
  END IF;
  IF coalesce(btrim(p_reg_number), '') = '' OR p_reg_year IS NULL THEN
    RAISE EXCEPTION 'Укажите регистрационный номер и год';
  END IF;
  RETURN QUERY
  UPDATE public.requests
    SET status = 'registered', reg_number = btrim(p_reg_number), reg_year = p_reg_year, registered_at = now(), updated_at = now()
    WHERE public.requests.id = p_id AND public.requests.status = 'submitted'
    RETURNING public.requests.id, public.requests.status, public.requests.reg_number, public.requests.reg_year;
  IF NOT FOUND THEN RAISE EXCEPTION 'Регистрировать можно только отправленную заявку'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.methodist_requests()
RETURNS TABLE (id uuid, company text, program_name text, learners_count integer, status text, scan_name text, scan_file_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE role text;
BEGIN
  SELECT r.role INTO role FROM public.user_roles r WHERE r.user_id = auth.uid();
  IF role IS NULL OR role NOT IN ('methodist', 'leader', 'admin') THEN RAISE EXCEPTION 'Недостаточно прав'; END IF;
  RETURN QUERY
  SELECT q.id, c.name, q.program_name, q.learners_count, q.status, f.name, f.id
  FROM public.requests q
  JOIN public.documents d ON d.id = q.document_id
  JOIN public.clients c ON c.id = d.client_id
  LEFT JOIN LATERAL (
    SELECT cf.id, cf.name FROM public.contract_files cf WHERE cf.request_id = q.id ORDER BY cf.created_at DESC LIMIT 1
  ) f ON true
  WHERE NOT q.demo;
END $function$;

GRANT EXECUTE ON FUNCTION public.contract_positions(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_request(uuid, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.methodist_requests() TO authenticated, service_role;


-- ─────────────── 2026-12-28_requests_status_guard.sql ───────────────
-- Заявки: защита статусов от прямого изменения через API.
-- 1) INSERT: новая заявка — только draft или cancelled (нельзя сразу submitted/registered).
-- 2) Матрица переходов (UPDATE): draft -> submitted | cancelled;
--    submitted -> registered (только через register_request) | cancelled;
--    registered -> cancelled; cancelled — конечный статус. Возврат в draft запрещён.
-- 3) reg_number / reg_year / registered_at меняет только регистрация (submitted -> registered
--    через register_request); после регистрации они заморожены.
-- 4) Заявку нельзя перенести на другой договор.
-- Применять к боевой БД вручную. Идемпотентно.


CREATE OR REPLACE FUNCTION public.crm_request_fill() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE doc record; pos record; used numeric; svc_sum numeric; limited boolean;
BEGIN
  SELECT kind, status, contract_type INTO doc FROM public.documents WHERE id = NEW.document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Договор не найден или у вас нет к нему доступа'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'cancelled') THEN
      RAISE EXCEPTION 'Новую заявку можно создать только черновиком или отменённой';
    END IF;
    IF doc.kind = 'Договор' AND doc.status <> 'Подписан' THEN
      RAISE EXCEPTION 'Заявка создаётся только по договору в статусе «Подписан»';
    END IF;
    IF doc.kind = 'Контракт' AND doc.status <> 'Действует' THEN
      RAISE EXCEPTION 'Заявка создаётся только по контракту в статусе «Действует»';
    END IF;
    IF doc.kind NOT IN ('Договор', 'Контракт') THEN
      RAISE EXCEPTION 'Заявки создаются только по договору или контракту';
    END IF;
  END IF;
  SELECT * INTO pos FROM public.crm_request_position(NEW.document_id, NEW.item_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Позиция программы не найдена в договоре'; END IF;
  IF pos.unit <> 'Человек' THEN RAISE EXCEPTION 'Программа — позиция с единицей измерения «Человек»'; END IF;
  NEW.program_name := pos.name;
  NEW.unit_price := pos.price;
  -- Остаток программы: неотменённые заявки (включая черновики) резервируют количество.
  limited := doc.kind = 'Контракт' OR doc.contract_type = 'С фиксированной стоимостью';
  IF limited AND NEW.status <> 'cancelled' THEN
    SELECT coalesce(sum(learners_count), 0) INTO used FROM public.requests
      WHERE document_id = NEW.document_id AND item_id = NEW.item_id AND status <> 'cancelled' AND id <> NEW.id;
    IF used + NEW.learners_count > pos.quantity THEN
      RAISE EXCEPTION 'Превышен остаток позиции «%»: доступно %', pos.name, greatest(pos.quantity - used, 0);
    END IF;
  END IF;
  SELECT coalesce(sum(quantity * unit_price), 0) INTO svc_sum FROM public.request_services WHERE request_id = NEW.id;
  NEW.amount := round(NEW.learners_count * NEW.unit_price + svc_sum, 2);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.document_id IS DISTINCT FROM OLD.document_id THEN
      RAISE EXCEPTION 'Заявку нельзя перенести на другой договор';
    END IF;
    -- Матрица статусов. Повторная запись того же статуса разрешена (это обычное обновление полей).
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'cancelled' THEN
        NULL; -- отмена разрешена из любого статуса, кроме уже отменённой
      ELSIF NEW.status = 'submitted' THEN
        IF OLD.status <> 'draft' THEN
          RAISE EXCEPTION 'Отправить можно только черновик заявки';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.contract_files WHERE request_id = NEW.id) THEN
          RAISE EXCEPTION 'Прикрепите скан заявки перед отправкой';
        END IF;
      ELSIF NEW.status = 'registered' THEN
        IF OLD.status <> 'submitted' THEN
          RAISE EXCEPTION 'Зарегистрировать можно только отправленную заявку';
        END IF;
        IF current_user NOT IN ('postgres', 'supabase_admin') THEN
          RAISE EXCEPTION 'Регистрация выполняется методистом через отдельную функцию';
        END IF;
      ELSE
        RAISE EXCEPTION 'Нельзя перевести заявку из статуса «%» в «%»', OLD.status, NEW.status;
      END IF;
    END IF;
    -- Регистрационные данные проставляет только register_request (submitted -> registered).
    IF (NEW.reg_number IS DISTINCT FROM OLD.reg_number
        OR NEW.reg_year IS DISTINCT FROM OLD.reg_year
        OR NEW.registered_at IS DISTINCT FROM OLD.registered_at)
       AND NOT (OLD.status = 'submitted' AND NEW.status = 'registered'
                AND current_user IN ('postgres', 'supabase_admin')) THEN
      RAISE EXCEPTION 'Регистрационные данные заявки меняет только регистрация';
    END IF;
    IF OLD.status <> 'draft' AND (NEW.learners_count <> OLD.learners_count OR NEW.item_id <> OLD.item_id
       OR NEW.desired_start IS DISTINCT FROM OLD.desired_start) THEN
      RAISE EXCEPTION 'Заявка уже отправлена: состав и количество меняются только в черновике';
    END IF;
  END IF;
  RETURN NEW;
END $function$;


-- Проверка результата: триггер на заявках один (request_fill) и смотрит на статусы.
select tgname, pg_get_triggerdef(t.oid) as definition
  from pg_trigger t
 where t.tgrelid = 'public.requests'::regclass and not t.tgisinternal
 order by tgname;


-- ─────────────── 2026-12-29_list_clients.sql ───────────────
-- Списки CRM на сервере: «Контрагенты» (этап 2.2).
-- crm_list_match(value, term) — совпадение значения с поисковым запросом:
--   подстрока без учёта регистра; если в запросе больше 3 цифр — сравнение
--   по одним цифрам (телефоны, ИНН и т. п.).
-- crm_list_clients(search, status, employee, limit, offset) — страница
--   контрагентов: основное контактное лицо (primary, иначе первое
--   «Действует») приезжает в строке (main_contact), total — число
--   совпадений (count(*) over(), RLS применяется и к строкам, и к total).
-- Обе функции — SECURITY INVOKER: политики RLS вызывающего работают как при
-- обычном SELECT.

CREATE OR REPLACE FUNCTION public.crm_list_match(p_value text, p_term text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(p_value, '') <> ''
     AND coalesce(btrim(p_term), '') <> ''
     AND (
       position(lower(btrim(p_term)) in lower(p_value)) > 0
       OR (
         length(regexp_replace(p_term, '[^0-9]', '', 'g')) > 3
         AND position(
           regexp_replace(p_term, '[^0-9]', '', 'g')
           in regexp_replace(p_value, '[^0-9]', '', 'g')
         ) > 0
       )
     )
$$;

CREATE OR REPLACE FUNCTION public.crm_list_clients(
  p_search text DEFAULT '',
  p_status text DEFAULT '',
  p_employee_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  short_name text,
  status text,
  employee_id uuid,
  owner_id uuid,
  last_contact date,
  created_at timestamptz,
  demo boolean,
  main_contact jsonb,
  total bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH term AS (SELECT btrim(coalesce(p_search, '')) AS value)
  SELECT
    c.id, c.name, c.short_name, c.status, c.employee_id, c.owner_id,
    c.last_contact, c.created_at, c.demo,
    CASE WHEN mc.id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', mc.name,
      'phones', to_jsonb(mc.phones),
      'emails', to_jsonb(mc.emails)
    ) END AS main_contact,
    count(*) OVER () AS total
  FROM public.clients c
  -- Основное контактное лицо: primary, иначе первое «Действует» (как mainContactLink
  -- во вью); если primary нет и все связи «Уволен» — контактного лица нет.
  LEFT JOIN LATERAL (
    SELECT ct.id, ct.name, ct.phones, ct.emails
      FROM public.client_contacts cc
      JOIN public.contacts ct ON ct.id = cc.contact_id
     WHERE cc.client_id = c.id
       AND (cc.is_primary OR cc.status = 'Действует')
     ORDER BY cc.is_primary DESC, cc.created_at, cc.id
     LIMIT 1
  ) mc ON true
  CROSS JOIN term t
  WHERE (coalesce(p_status, '') = '' OR c.status = p_status)
    AND (p_employee_id IS NULL OR c.employee_id = p_employee_id)
    AND (
      t.value = ''
      OR public.crm_list_match(c.name, t.value)
      OR public.crm_list_match(c.short_name, t.value)
      OR public.crm_list_match(c.inn, t.value)
      OR public.crm_list_match(c.email, t.value)
      OR EXISTS (SELECT 1 FROM unnest(c.phones) AS ph WHERE public.crm_list_match(ph, t.value))
      OR (
        mc.id IS NOT NULL
        AND (
          public.crm_list_match(mc.name, t.value)
          OR EXISTS (SELECT 1 FROM unnest(mc.phones) AS ph WHERE public.crm_list_match(ph, t.value))
          OR EXISTS (SELECT 1 FROM unnest(mc.emails) AS em WHERE public.crm_list_match(em, t.value))
        )
      )
    )
  ORDER BY c.updated_at DESC, c.id
  LIMIT greatest(coalesce(p_limit, 10), 1)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE EXECUTE ON FUNCTION public.crm_list_match(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_match(text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.crm_list_clients(text, text, uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_clients(text, text, uuid, integer, integer) TO authenticated, service_role;

-- Проверка результата: обе функции на месте и обе SECURITY INVOKER (security_definer = false).
select p.proname, p.prosecdef as security_definer
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('crm_list_clients', 'crm_list_match')
 order by p.proname;


-- ─────────────── 2026-12-29_list_documents.sql ───────────────
-- Списки CRM на сервере: «Документы» (этап 2.2).
-- crm_list_documents(domain, kind, search, status, limit, offset) — страница
--   документов раздела и вида (вкладка): поиск по номеру, контрагенту и
--   контактному лицу (crm_list_match), фильтр по статусу; в строке doc —
--   документ целиком и подписи списка (client_name, client_short_name,
--   contact_name, contact_position, proposal_number), total — число совпадений
--   (count(*) over(), RLS применяется и к строкам, и к total).
-- Порядок: КП и контракты — свежие по created_at, договоры — по номеру (год,
-- затем номер числом); нераспознанные номера — в конце.
-- Функция — SECURITY INVOKER: политики RLS вызывающего работают как при обычном SELECT.

CREATE OR REPLACE FUNCTION public.crm_list_documents(
  p_domain text DEFAULT '',
  p_kind text DEFAULT '',
  p_search text DEFAULT '',
  p_status text DEFAULT '',
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (doc jsonb, total bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH term AS (SELECT btrim(coalesce(p_search, '')) AS value),
  base AS (
    SELECT
      d,
      cl.name AS client_name,
      cl.short_name AS client_short_name,
      ct.name AS contact_name,
      cc.position AS contact_position,
      pr.number AS proposal_number,
      -- Год и номер документа так же, как documentNumberOrder в crm-rules.ts:
      -- договор «<номер>-<год>/…» (хвост после года необязателен), КП «КП-<год>/<номер>».
      CASE
        WHEN btrim(d.number) ~ '^[0-9]+-[0-9]{4}(/|$)'
          THEN (regexp_match(btrim(d.number), '^([0-9]+)-([0-9]{4})(/|$)'))[2]::numeric
        WHEN btrim(d.number) ~ '^КП-[0-9]{4}/[0-9]+([^0-9]|$)'
          THEN (regexp_match(btrim(d.number), '^КП-([0-9]{4})/([0-9]+)([^0-9]|$)'))[1]::numeric
      END AS number_year,
      CASE
        WHEN btrim(d.number) ~ '^[0-9]+-[0-9]{4}(/|$)'
          THEN (regexp_match(btrim(d.number), '^([0-9]+)-([0-9]{4})(/|$)'))[1]::numeric
        WHEN btrim(d.number) ~ '^КП-[0-9]{4}/[0-9]+([^0-9]|$)'
          THEN (regexp_match(btrim(d.number), '^КП-([0-9]{4})/([0-9]+)([^0-9]|$)'))[2]::numeric
      END AS number_seq
    FROM public.documents d
    LEFT JOIN public.clients cl ON cl.id = d.client_id
    LEFT JOIN public.contacts ct ON ct.id = d.contact_id
    LEFT JOIN public.client_contacts cc
      ON cc.client_id = d.client_id AND cc.contact_id = d.contact_id
    LEFT JOIN public.documents pr ON pr.id = d.proposal_id
    CROSS JOIN term t
    WHERE (coalesce(p_domain, '') = '' OR d.domain = p_domain)
      AND (coalesce(p_kind, '') = '' OR d.kind = p_kind)
      AND (coalesce(p_status, '') = '' OR d.status = p_status)
      AND (
        t.value = ''
        OR public.crm_list_match(d.number, t.value)
        OR public.crm_list_match(cl.name, t.value)
        OR public.crm_list_match(cl.short_name, t.value)
        OR public.crm_list_match(ct.name, t.value)
      )
  )
  SELECT
    to_jsonb(b.d) || jsonb_build_object(
      'client_name', b.client_name,
      'client_short_name', b.client_short_name,
      'contact_name', b.contact_name,
      'contact_position', b.contact_position,
      'proposal_number', b.proposal_number
    ) AS doc,
    count(*) OVER () AS total
  FROM base b
  ORDER BY
    -- КП и контракты — сначала самые свежие по созданию; у договоров порядок по номеру.
    CASE WHEN coalesce(p_kind, '') <> 'Договор' THEN (b.d).created_at END DESC NULLS LAST,
    (b.number_year IS NULL),
    b.number_year DESC NULLS LAST,
    b.number_seq DESC NULLS LAST,
    (b.d).date DESC,
    (b.d).number,
    (b.d).id
  LIMIT greatest(coalesce(p_limit, 10), 1)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE EXECUTE ON FUNCTION public.crm_list_documents(text, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_documents(text, text, text, text, integer, integer) TO authenticated, service_role;

-- Проверка результата: функция на месте и SECURITY INVOKER (security_definer = false).
select p.proname, p.prosecdef as security_definer
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'crm_list_documents'
 order by p.proname;
commit;

-- ─────────────── проверка результата ───────────────
select 'таблиц public' as metric, count(*)::text as value
  from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
union all
select 'RLS-политик', count(*)::text from pg_policies where schemaname='public'
union all
select 'триггеров', count(*)::text from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
union all
select 'бакетов', count(*)::text from storage.buckets;

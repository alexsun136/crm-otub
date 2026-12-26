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
--     удаляет владелец договора и администратор; файлы счёта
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

BEGIN;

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
--    администратор; прочий файл — владелец договора и администратор.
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
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))))
  )
);

CREATE POLICY contract_files_update ON public.contract_files FOR UPDATE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))))
  )
)
WITH CHECK (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))))
  )
);

CREATE POLICY contract_files_delete ON public.contract_files FOR DELETE TO authenticated
USING (
  document_id IN (SELECT id FROM public.documents WHERE NOT demo)
  AND (
    ((invoice_id IS NOT NULL OR kind = 'invoice') AND (SELECT public.has_role((SELECT auth.uid()), 'accountant'::public.app_role) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
    OR (invoice_id IS NULL AND kind <> 'invoice' AND (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = (SELECT auth.uid())) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))))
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

COMMIT;

-- Проверка результата: политики шести таблиц. Ограничивающие
-- *_active_staff должны остаться на месте (по одной на таблицу).
SELECT tablename, policyname, cmd, permissive
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('documents', 'clients', 'contract_invoices', 'contract_files', 'contract_addenda', 'document_files')
ORDER BY tablename, policyname;

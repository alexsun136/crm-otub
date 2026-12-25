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

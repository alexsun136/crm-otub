# deploy — база данных

Всё, что нужно для установки и сопровождения схемы Supabase.

## Файлы

- `supabase_setup.sql` — полная схема для нового проекта Supabase: базовая схема (миграции 0000–0032)
  плюс все миграции из `migrations/` по 2026-12-29 включительно. Одна транзакция: при ошибке
  не применится ничего.
- `migrations/` — миграции по датам. Применяются к боевой базе вручную: Supabase → SQL Editor →
  New query → вставить файл целиком → Run. Каждая миграция идемпотентна (можно запускать повторно).
- `tests/` — SQL-тесты схемы (psql или SQL Editor на тестовом проекте). Каждый файл идёт одной
  транзакцией и заканчивается `ROLLBACK`, поэтому данные после прогона не остаются.
- `schema_check.sql` — проверка, что все миграции применены (только чтение, можно запускать на проде).

## Порядок миграций (он же порядок секций в `supabase_setup.sql`)

1. Базовая схема 0000–0032 (отдельными файлами не хранится — она уже внутри `supabase_setup.sql`).
2. `migrations/2026-12-25_contract_document_flow.sql` — вид документооборота (бумажный / ЭДО).
3. `migrations/2026-12-25_employee_roles_and_card.sql` — роли `accountant` и `methodist`, карточка сотрудника.
4. `migrations/2026-12-26_contract_access_roles.sql` — права бухгалтера, политики счетов, файлов и допсоглашений.
5. `migrations/2026-12-26_contract_positions.sql` — `payment_mode`, `item_id`, позиции договора с учётом соглашений.
6. `migrations/2026-12-26_training_requests.sql` — заявки (`requests`, `request_services`), скан, окно методиста.
7. `migrations/2026-12-26_requests_for_tenders.sql` — заявки по контрактам, остатки позиций.
8. `migrations/2026-12-26_fix_requests_functions.sql` — исправления `contract_positions`, `register_request`, `methodist_requests`.
9. `migrations/2026-12-28_requests_status_guard.sql` — защита статусов заявок (INSERT, переходы, заморозка `reg_*`).
10. `migrations/2026-12-29_list_clients.sql` — RPC списка контрагентов: `crm_list_match`, `crm_list_clients`.
11. `migrations/2026-12-29_list_documents.sql` — RPC списка документов: `crm_list_documents`.

Правило: новая миграция добавляется в конец `supabase_setup.sql` отдельной секцией
`-- ─────────────── имя_файла.sql ───────────────`, чтобы установка с нуля и боевая база совпадали.

## Новая миграция

1. Создать `migrations/YYYY-MM-DD_тема.sql`: `BEGIN; … COMMIT;`, идемпотентно (`if not exists`,
   `create or replace`, `drop … if exists`), в конце — проверочный `select`.
2. Перенести её текст в `supabase_setup.sql` перед финальным `commit;` — **без** собственных
   `BEGIN` / `COMMIT`.
3. Применить к боевой базе в SQL Editor.
4. Если менялись триггеры, политики или функции — обновить/добавить тест в `tests/` и прогнать его.

Особенность одной транзакции: значение enum, добавленное через `ALTER TYPE … ADD VALUE`, нельзя
использовать до конца транзакции. Поэтому в `supabase_setup.sql` все пять ролей `app_role`
перечислены сразу в `CREATE TYPE`.

## Установка на новый проект Supabase

1. Создать проект.
2. SQL Editor → New query → вставить `supabase_setup.sql` целиком → Run. В конце скрипт выводит
   счётчики: таблицы, политики, триггеры, бакеты (должно быть 28 таблиц, 2 бакета).
3. Прогнать SQL-тесты из `tests/` — на новом проекте они должны пройти.
4. Заполнить `.env` значениями из Settings → API (список переменных — в корневом `README.md`).

## SQL-тесты

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-28_base_rls_smoke.test.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-28_requests_status_guard.test.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-29_list_clients.test.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/tests/2026-12-29_list_documents.test.sql
```

Или в Supabase SQL Editor на **тестовом** проекте: вставить файл целиком → Run. Успешные проверки
печатают `NOTICE: ок: …`, провал — `ERROR: ПРОВАЛ: …` и откат транзакции.

- `tests/2026-12-28_base_rls_smoke.test.sql` — RLS включён везде, anon без доступа, менеджер видит
  только своё, чужого ответственного назначить нельзя, неактивный сотрудник ничего не видит,
  бухгалтер только читает, роль себе не повысить, `contract_positions()` работает.
- `tests/2026-12-28_requests_status_guard.test.sql` — заявки: INSERT только `draft`/`cancelled`,
  матрица переходов, скан при отправке, регистрация только через `register_request` методистом,
  заморозка `reg_*`, запрет возврата в `draft` и удаления не-черновиков, резерв остатка позиции.
- `tests/2026-12-29_list_clients.test.sql` — RPC `crm_list_clients`: RLS и `total`, поиск по
  реквизитам, телефонам, почте и основному контактному лицу, цифровой режим, фильтры, страницы,
  выбор `main_contact`, anon и заблокированный сотрудник.
- `tests/2026-12-29_list_documents.test.sql` — RPC `crm_list_documents`: RLS и `total`, поиск по
  номеру, контрагенту и контакту, фильтры раздел/вид/статус, порядок (КП по `created_at`, договоры
  по номеру год/номер числом), подписи списка в строке, страницы, anon и заблокированный сотрудник.

Тесты пишут фикстуры во временные таблицы в рамках своей транзакции (`auth.users` и триггеры
создают профиль, сотрудника и роль; клиенты, договоры). На боевой базе их лучше не запускать:
последовательности номеров (`clients`, счётчики договоров) не откатываются и получат пропуски.

## Резервные копии

См. [BACKUPS.md](BACKUPS.md).

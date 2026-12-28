# CRM «Управление Безопасности»

CRM учебного центра «Управление Безопасности»: клиентская база, коммерческие предложения,
договоры и контракты, допсоглашения, счета и акты, сделки, задачи, заявки на обучение,
сотрудники и роли.

**Продакшен:** https://crm-otub.vercel.app/ (деплой на Vercel из ветки `main`).

## Стек

- **TanStack Start + React 19** — SSR и серверные функции (`src/lib/*.functions.ts` → `*.server.ts`).
- **Supabase** — Postgres, Auth, Storage. Права доступа живут в базе (RLS-политики и триггеры);
  серверные функции дополнительно проверяют права там, где пишут сервисной ролью.
- **Tailwind CSS 4** — стили (`src/styles.css` + компоненты `src/components/ui`).
- **Vite + Nitro** — сборка (на Vercel пресет определяется автоматически).
- **Vitest** — тесты (`src/test`), **Bun** — пакетный менеджер (`bun.lock`).

## Запуск локально

Нужны Node.js 22+ и Bun 1.5+ (можно npm).

```bash
bun install
cp .env.example .env   # заполнить значениями проекта Supabase
bun run dev
```

Проверки (то же самое делает CI):

```bash
bun run lint          # ESLint + Prettier
bun run format:check  # Prettier
bun run typecheck     # tsc --noEmit
bun run test          # Vitest
bun run build         # сборка
```

## Переменные окружения

Задаются в Vercel → Settings → Environment Variables и локально в `.env` (пример — `.env.example`):

| Переменная                                        | Где используется                                                     | Обязательна  |
| ------------------------------------------------- | -------------------------------------------------------------------- | ------------ |
| `VITE_SUPABASE_URL`                               | браузер (встраивается при сборке)                                    | да           |
| `VITE_SUPABASE_PUBLISHABLE_KEY`                   | браузер (встраивается при сборке)                                    | да           |
| `SUPABASE_URL`                                    | сервер и SSR                                                         | да           |
| `SUPABASE_PUBLISHABLE_KEY`                        | сервер и SSR                                                         | да           |
| `SUPABASE_SERVICE_ROLE_KEY`                       | только сервер: обходит RLS (бакет `crm-documents`, служебные записи) | да           |
| `DADATA_API_KEY`                                  | только сервер: проверка и подсказки по ИНН (DaData)                  | для поля ИНН |
| `SUPABASE_PROJECT_ID`, `VITE_SUPABASE_PROJECT_ID` | кодом не читаются (можно не задавать)                                | нет          |

Секреты в репозиторий не коммитить. `SUPABASE_SERVICE_ROLE_KEY` никогда не должен получать префикс `VITE_`.

## Структура проекта

- `src/routes/` — файловые маршруты TanStack Router: `_authenticated/*` — разделы CRM, публичны только `auth.tsx` и `reset-password.tsx`.
- `src/components/crm/` — оболочка, виды разделов, формы и карточки CRM.
- `src/components/ui/` — базовые компоненты (shadcn/ui).
- `src/lib/` — доменная логика: серверные функции (`*.functions.ts`), серверный код (`*.server.ts`), правила и генераторы документов.
- `src/integrations/supabase/` — клиенты Supabase и middleware.
- `src/vendor/` — вендоренные ES-модули вместо CommonJS-пакетов (docx-preview, petrovich).
- `src/test/` — тесты Vitest.
- `deploy/migrations/` — SQL-миграции (применяются вручную по порядку дат через Supabase SQL Editor).
- `deploy/supabase_setup.sql` — установочная схема для нового проекта Supabase.
- `deploy/tests/` — SQL-тесты схемы (RLS, триггеры, RPC); `deploy/schema_check.sql` — проверка, что миграции применены.

## База данных

- Новая миграция: `deploy/migrations/YYYY-MM-DD_<тема>.sql`; в том же изменении обновляется `deploy/supabase_setup.sql`.
- Бакеты Storage: `client-files` (файлы контрагентов, политики по доступу к клиенту) и
  `crm-documents` (шаблоны и сформированные документы; политик нет — только серверные функции).
- `deploy/supabase_setup.sql` пересобран из всех миграций `deploy/migrations/` по 2026-12-28 включительно.
  Порядок миграций, SQL-тесты и резервные копии — в [deploy/README.md](deploy/README.md).

## Роли

`admin`, `leader`, `manager`, `accountant`, `methodist`. Учётные записи создаёт администратор в разделе
«Сотрудники». Владелец записи, руководитель и администратор видят всё; бухгалтер читает все договоры
и ведёт счета; ограничивающие политики пускают только активных сотрудников. Демо-записи доступны
только для чтения.

## Документация

- [AGENTS.md](AGENTS.md) — правила архитектуры и разработки.
- [roadmap.md](roadmap.md) — план работ по этапам.
- [deploy/README.md](deploy/README.md) — миграции, установка схемы, SQL-тесты, [резервные копии](deploy/BACKUPS.md).

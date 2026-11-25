# Запуск без Docker (Windows, уже установленный PostgreSQL)

Вариант для ноутбука, где нет Docker, но есть PostgreSQL. База Docker-варианта и эта настраиваются
одинаково, разница только в первом шаге: вместо `bun run db:up` скрипт `bun run db:bootstrap`
создаёт в вашем PostgreSQL владельца `su_owner` и базы `smartuni` и `smartuni_test`.

Проверено 2026-11-25 на чистом PostgreSQL 17 (Linux, порт не 5433): bootstrap → migrate → seed,
215 тестов, страница входа. На самом Windows шаги не прогонялись — если что-то упадёт, пришлите вывод.

## Что нужно

- **Git** — https://git-scm.com/download/win
- **Bun** — в PowerShell: `powershell -c "irm bun.sh/install.ps1 | iex"`, потом откройте новое окно терминала.
- **PostgreSQL 17** (уже стоит). Версию покажет pgAdmin → Query Tool → `SELECT version();`.
  Проект проверен на 17; на 15–16 скорее всего заработает, но не проверялось.
- Два значения, которые вы задали при установке PostgreSQL: **порт** (обычно `5432`) и
  **пароль пользователя `postgres`**.

## Первый запуск (PowerShell)

```powershell
git clone https://github.com/DieLoves/smart-university.git
cd smart-university
bun install
Copy-Item .env.example .env
notepad .env
```

В `.env` поменяйте три вещи и сохраните файл:

1. В четырёх строках `DATABASE_URL`, `MIGRATE_DATABASE_URL`, `TEST_DATABASE_URL`,
   `TEST_MIGRATE_DATABASE_URL` замените порт `5433` на порт вашего PostgreSQL (обычно `5432`).
2. Уберите `# ` в начале строки `SU_DB_PORT=5432` (и поставьте свой порт, если он другой).
3. Уберите `# ` в начале строки `PG_SUPERUSER_URL=…` и впишите вместо `ПАРОЛЬ_ПРИ_УСТАНОВКЕ`
   пароль пользователя `postgres`. Если в пароле есть `@ : / # ? %`, замените их на
   `%40 %3A %2F %23 %3F %25`.

**Пользователей в URL не меняйте:** в `*_DATABASE_URL` остаются `su_app` и `su_owner` (их создают
`db:bootstrap` и `db:migrate`), пользователь `postgres` нужен только в `PG_SUPERUSER_URL`.
Остальные пароли (`change-me…`) можно оставить: они для ролей проекта внутри вашей локальной базы.

Дальше:

```powershell
bun run db:bootstrap   # роль su_owner и базы smartuni, smartuni_test (можно запускать повторно)
bun run db:migrate     # таблицы, триггеры, роли su_app/su_admin/…
bun run db:seed        # демо-данные
bun run dev            # сайт: http://localhost:3000
```

Вход: `student@smartuni.local`, `teacher@smartuni.local` или `admin@smartuni.local`, пароль `demo12345`.

Проверки перед сдачей задания:

```powershell
bun run typecheck
bun run lint
bun run test           # ~30 с; сам пересоздаёт базу smartuni_test, smartuni не трогает
```

## Если что-то не так

| Сообщение | Что сделать |
|---|---|
| `password authentication failed for user "postgres"` | неверный пароль в `PG_SUPERUSER_URL` |
| `ECONNREFUSED` / `connect … 5432` | служба PostgreSQL не запущена (Win+R → `services.msc` → `postgresql-x64-17` → Запустить) или порт в `.env` другой |
| `refusing to reset … 5433` в тестах | не раскомментирован `SU_DB_PORT` или порт в нём не тот |
| `база уже заполнена` при `db:seed` | данные уже есть — всё в порядке; начать с нуля: `bun run db:reset` |
| `… должен подключаться как su_owner, а не «postgres»` | в `MIGRATE_DATABASE_URL` / `TEST_MIGRATE_DATABASE_URL` верните пользователя и пароль из `.env.example`, затем `bun run db:reset` |
| `таблицы и функции базы созданы пользователем «postgres»…`, `SU_FORBIDDEN` или `SU_NOT_COURSE_TEACHER` при `db:seed` | миграции однажды прошли не под `su_owner`: проверьте `.env` (строка выше) и выполните `bun run db:reset` |
| `bun` не найден | закройте и снова откройте терминал после установки Bun |

`bun run db:reset` пересоздаёт базу `smartuni` с нуля (миграции + роли + демо-данные).

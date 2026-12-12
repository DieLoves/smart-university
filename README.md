# Smart University

Интеллектуальная информационная система управления университетом: студенты, преподаватели, группы,
дисциплины, расписание, электронный журнал, тесты и экзамены, отчёты. Курсовой проект по дисциплине
«Системы управления базами данных»; главный акцент — реляционная база данных: **бизнес-правила
реализованы в PostgreSQL** (триггеры, функции, процедуры, представления, роли и права), а веб-интерфейс
— тонкий слой поверх неё.

Три роли: администратор, преподаватель, студент. Интерфейс на русском, светлая и тёмная темы.

**Онлайн-версия:** https://smart-university-nine.vercel.app — сайт на Vercel, база PostgreSQL на сервере,
подключение по TLS с проверкой сертификата ([docs/deploy-vercel.md](docs/deploy-vercel.md)). Демо-аккаунты те же,
что ниже.

## Что внутри

| | |
|---|---|
| Таблицы | 30 (3НФ) |
| Представления | 10 |
| Функции и процедуры | 21 (16 функций, 5 процедур; + 26 триггерных функций) |
| Триггеры | 51 |
| Индексы | 96 (включая trigram GIN и частичные уникальные) |
| Роли СУБД | `su_owner`, `su_app`, `su_admin`, `su_teacher`, `su_reader`, личные логины преподавателей |
| Демо-данные | 60 студентов, 12 преподавателей, 5 факультетов, 8 групп, 12 дисциплин; нагрузочный набор +5000 студентов |

## Стек

Next.js 16 (App Router), React 19, TypeScript, Tailwind 4 + shadcn/ui, Prisma 7 (только схема и
миграции), PostgreSQL 17, zod, argon2id, Vitest, Playwright, Bun.

## Быстрый старт (Docker)

Нужны Git, [Bun](https://bun.sh) и Docker.

```bash
git clone https://github.com/DieLoves/smart-university.git
cd smart-university
bun install
cp .env.example .env     # замените пароли change-me на свои
bun run db:up            # PostgreSQL 17 в контейнере (порт 5433)
bun run db:migrate       # таблицы, триггеры, роли и права СУБД
bun run db:seed          # демо-данные
bun run dev              # http://localhost:3000
```

Без Docker (установленный PostgreSQL, например на Windows) — вместо `db:up` команда `bun run db:bootstrap`,
подробности в [docs/setup-without-docker.md](docs/setup-without-docker.md).

## Демо-аккаунты

Пароль у всех демонстрационный — `demo12345` (реальных паролей в проекте нет).

| Роль | Логин |
|---|---|
| Администратор | `admin@smartuni.local` |
| Преподаватель | `teacher@smartuni.local` |
| Студент | `student@smartuni.local` |

Остальные: `teacher2…teacher12@smartuni.local`, `student2…student60@smartuni.local`; учётные записи со
статусом «ожидает активации» — `new.student1@smartuni.local` и далее.

## Скрипты

| Команда | Назначение |
|---|---|
| `bun run dev` / `build` / `start` | разработка, сборка, запуск сборки |
| `bun run typecheck` / `lint` | проверка типов и стиля |
| `bun run test` | Vitest (на отдельной базе `smartuni_test`) |
| `bun run e2e` | Playwright (сборка + сервер на порту 3100, ≈8 мин) |
| `bun run db:up` | запустить контейнер PostgreSQL |
| `bun run db:bootstrap` | создать владельца и базы в установленном PostgreSQL (без Docker) |
| `bun run db:migrate` | применить миграции и выдать права ролям СУБД |
| `bun run db:admin` | заново применить роли и права (`db/admin/*.sql`) |
| `bun run db:seed` | демо-данные |
| `bun run db:seed:load` | нагрузочные данные: +5000 студентов, ≈90 000 строк |
| `bun run db:reset` | пересоздать базу `smartuni` (миграции + права + seed), **стирает данные** |
| `bun run db:backup` | резервная копия `backups/smartuni-ГГГГММДД.dump` |
| `bun run db:restore:check` | восстановить копию во временную базу и сверить данные |
| `bun run db:demo [NN]` | демонстрации администрирования СУБД, вывод в `docs/db/demo-output/` |
| `bun run db:test:reset` | пересоздать тестовую базу |

## Документы

| Документ | Содержание |
|---|---|
| [docs/db/er-diagram.md](docs/db/er-diagram.md), [er-diagram.svg](docs/db/er-diagram.svg) | ER-диаграмма и таблица связей |
| [docs/db/schema.sql](docs/db/schema.sql) | DDL всей базы (`pg_dump --schema-only`) |
| [docs/db/normalization.md](docs/db/normalization.md) | 3НФ, решения, таблицы, ключи и ограничения |
| [docs/db/sql-objects.md](docs/db/sql-objects.md) | представления, функции, процедуры, триггеры, индексы |
| [docs/db/demo-output/](docs/db/demo-output/) | вывод демонстраций: права, транзакции, целостность, `EXPLAIN`, нагрузка, аудит |
| [docs/user-guide.md](docs/user-guide.md) | руководство пользователя по ролям, со скриншотами |
| [docs/admin-guide.md](docs/admin-guide.md) | запуск, миграции, роли СУБД, бэкап и восстановление, журналы |
| [docs/testing-report.md](docs/testing-report.md) | отчёт о тестировании, найденные и исправленные ошибки |
| [docs/defense-scenario.md](docs/defense-scenario.md) | сценарий защиты по контрольному списку ТЗ |
| [docs/deploy-vercel.md](docs/deploy-vercel.md) | развёртывание: сайт на Vercel, база на сервере по TLS |
| [docs/specs/smart-university.md](docs/specs/smart-university.md) | спецификация проекта |
| [docs/plans/](docs/plans/) | планы волн разработки |
| `prisma/migrations/` | SQL-миграции 0001–0020: источник всех SQL-объектов |
| `backups/` | резервные копии `bun run db:backup` (в репозиторий не попадают: в копии журнал входов с IP-адресами) |

## Структура репозитория

```
prisma/            схема таблиц, миграции (SQL-слой), seed
db/admin/          роли и права СУБД; db/demo/ — сценарии демонстрации
scripts/           db:* — резервные копии, сброс, нагрузочные данные
src/server/        домены: schemas → queries → service → actions (бизнес-логика, вызовы БД)
src/app/           страницы Next.js по ролям: admin, teacher, student, auth
src/components/    общие компоненты интерфейса
tests/, e2e/       Vitest (БД, сервисы, авторизация) и Playwright
docs/              документация и скриншоты
```

## Как устроена защита данных

Приложение подключается к PostgreSQL ролью `su_app` без права менять структуру. В каждой транзакции оно
сообщает базе, кто действует (`app.user_id`); дальше решают триггеры и процедуры: преподаватель может
ставить оценки и отметки только по своим курсам, расписание меняет только администратор, ответ в тесте
после дедлайна отклоняется, журналы действий и оценок записываются только триггерами. Поэтому правила
действуют и при обращении к базе мимо сайта. Подробности — [docs/db/sql-objects.md](docs/db/sql-objects.md)
и [docs/admin-guide.md](docs/admin-guide.md).

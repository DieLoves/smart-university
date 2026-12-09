<!-- handoff-v2
{
  "body_sha256": "ade1acf7fc8d7bed2b90bc6696e348e7ccec86f566cd5f6b72ef392abe144070",
  "saved_at": "2026-11-26T08:21:21Z",
  "snapshot": {
    "files": {
      ".superpowers/sdd/2026-11-19-smart-university-wave1/progress.md": {
        "kind": "file",
        "sha256": "d9d6d34456878dbccbe507d9697c8b9dc29eb2d2b69960f256828e9abcd0cad5"
      },
      "AGENTS.md": {
        "kind": "file",
        "sha256": "da25544ba534ff14c8a626b804bef9e3718fed53ace8a33f8f64b6bcd8e66ec0"
      },
      "docs/plans/2026-11-19-smart-university-wave1.md": {
        "kind": "file",
        "sha256": "610563d700175595aaa17cbda19fd3ab19befd0ba1c3e82690f12b4bec8c4050"
      },
      "docs/setup-without-docker.md": {
        "kind": "file",
        "sha256": "94ca6379388d90b018ff8d5959ad41a2bb9004902b20af08fe335fefd9bdf3b2"
      },
      "docs/specs/smart-university.md": {
        "kind": "file",
        "sha256": "6137cd32fc82f5c7c47d4fabf0bd9b309a7ec927b595b5df4a1c3a2888bf78fa"
      },
      "docs/tasks/F01-register-forgot.md": {
        "kind": "file",
        "sha256": "51c5df821085d85c8143e5b6ca57d81a8861fe8157e11c7f31f58aeb1bdcbd33"
      },
      "package.json": {
        "kind": "file",
        "sha256": "6df441ba8e84b9edbe371ca6ec8457c4b4bde474633b3724cfa360d07bace1a8"
      },
      "prisma/seed.ts": {
        "kind": "file",
        "sha256": "1e815a008bfd2b72efeb8a71846fef8cc0eaa0c1c873ccb15a48e8b40b839f70"
      },
      "scripts/db-admin.ts": {
        "kind": "file",
        "sha256": "e49e16dd8ea2ae19710877a46142453fe8fea25ad9ddeb4da7a98a6ffdfaa7c2"
      },
      "scripts/db-bootstrap.ts": {
        "kind": "file",
        "sha256": "b37c0ec34e5c5c8b2ac2a24e17b31847bcd556adb7f943e83273febd23bc9c6b"
      },
      "scripts/prisma-reset.ts": {
        "kind": "file",
        "sha256": "4b491141225a7ea2df19c31e452c1455e729fd53cd22b596b7bcfefc51d98b02"
      }
    },
    "repository": {
      "branch": "master",
      "dirty": false,
      "head": "5cb1fa99f5a2713c77216c630d939724996a2c85",
      "kind": "git",
      "status_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    }
  },
  "version": 2
}
-->

# Handoff

## Objective

Курсовой проект по СУБД «Smart University» (ТЗ: `docs/Смарт Университет.docx`). Это веб-система университета на Next.js 16 + Prisma 7 + PostgreSQL 17, срок сдачи **2026-12-19**.

Волна 1 (фундамент) закрыта и опубликована. Ближайшие цели:
1. Помочь пользователю запустить проект на его ноутбуке: Windows, PostgreSQL уже установлен, Docker пока поставить нельзя.
2. Пользователь делает задание F01 на своём компьютере.
3. Параллельно — план волны 2 (ориентир по дорожной карте: 2026-11-26 – 12-02).

## Current state

- **Волна 1 полностью завершена.** Все 13 задач, финальное ревью (Opus + Codex), одна волна исправлений A–E и scoped re-review. Re-review нашёл, что все пункты закрыты и новых Critical/Important нет.
- **Слияние.** Ветка `feat/wave1-foundation` влита в `master` fast-forward и удалена (решение пользователя: «можно локально влить в мастер»).
- **Публикация.** По просьбе пользователя создан **приватный** репозиторий https://github.com/DieLoves/smart-university, `master` запушен и отслеживает `origin/master`.
- **Как пользователь работает.** Задания F## он делает на **своём компьютере**, не на этом сервере: клон → ветка `task/F01-register-forgot` → push → сообщение «готово F01». После этого контроллер делает fetch и ревью на сервере.
- **Вариант без Docker** сделан и запушен, инструкция для Windows: `docs/setup-without-docker.md`.
  - На ноутбуке `db:seed` дважды падал: сначала `SU_FORBIDDEN`, затем `SU_NOT_COURSE_TEACHER`.
  - Причина воспроизведена контроллером на временном PG17: `MIGRATE_DATABASE_URL` был под `postgres`, поэтому объекты базы принадлежат `postgres`, а исключения для `su_owner` не срабатывают.
  - Пользователю сказано: вернуть `su_owner`/`su_app` в `*_DATABASE_URL` и выполнить `bun run db:reset`. **Ответа пользователя ещё нет, починка на ноутбуке не подтверждена.**
- **Гейт G1.** Скриншоты повторно отправлены в чат 2026-11-25 (в прошлый раз пользователь их не увидел). **Отзыва пока нет.**
- **F01** выдано, страховка 2026-11-30. Пользователю объяснено, что делать: порядок forgot → reset → register, эталон `src/app/(auth)/login/login-form.tsx`.
- **План волны 2 не начат.**
- Фоновых агентов, процессов и временных контейнеров (`su-nodocker-check`, `su-repro`) нет — удалены.

## Completed

- **Волна исправлений** (`36a3804..04e4b46`), миграция `prisma/migrations/0009_final_review_fixes`. Отчёт и re-review: `.superpowers/sdd/2026-11-19-smart-university-wave1/fix-wave-report.md`, `fix-wave-rereview.md`.
- **`72607aa` — запуск без Docker:**
  - `scripts/db-bootstrap.ts` (`bun run db:bootstrap`): через `PG_SUPERUSER_URL` создаёт роль `su_owner` (SUPERUSER) и базы `smartuni` и `smartuni_test`;
  - `SU_DB_PORT` задаёт порт для guard сброса в `scripts/prisma-reset.ts`, по умолчанию 5433;
  - `prisma migrate reset` запускается через `process.execPath` + `node_modules/prisma/build/index.js` (для Windows);
  - `.env.example` дополнен, ссылка добавлена в `docs/tasks/README.md`.
- **`5cb1fa9` — проверка владельца:**
  - `assertOwnerUrl` и `assertSchemaOwnedByOwner` в `scripts/db-admin.ts`;
  - вызываются в `db:migrate` (флаг `--check-owner` перед deploy), `prisma-reset`, `db-test-reset`, `seed.ts`, `seed-load.ts`;
  - сообщения по-русски указывают на `bun run db:reset`;
  - тесты в `tests/scripts/db-admin.test.ts`.

## Key decisions

- **Решения пользователя, остаются в силе:**
  - подход A — правила в БД;
  - ровно 3 роли;
  - фронтенд-задания F## делает пользователь, контроллер их не пишет до даты страховки;
  - исполнение subagent-driven;
  - сброс БД агентами — только локальные `smartuni` и `smartuni_test`, через скрипты проекта;
  - push только по явной просьбе (в этой сессии такая просьба была для публикации и обоих фиксов tooling).
- **2026-11-25:** репозиторий приватный, имя `smart-university`.
- **Guard сброса:** порт теперь берётся из `SU_DB_PORT` (по умолчанию 5433). На сервере `SU_DB_PORT` не задан, поведение не изменилось. Пользователю это сообщено.
- **Исправления после ревью** — новой миграцией 0009, а не правкой 0001–0008. Причина: dev-БД `smartuni` с нагрузочными данными обновляется через `db:migrate`.
- **Workspace SDD** `.superpowers/sdd/2026-11-19-smart-university-wave1/` **намеренно не удалён**, хотя скилл SDD велит удалить. Там триаж отложенных пунктов по волнам 2–5 (`final-review-opus.md`, `progress.md`) и скриншоты G1, а в git этого нет. Удалить после переноса триажа в план волны 2.
- **Rulings волны 1** (полный список, 48 пунктов) сообщены пользователю в чате и записаны в `progress.md`.

## Rejected approaches

- **Docker на ноутбуке** — пользователь пока не может его установить.
- **SSH-туннель к базе сервера** — вместо него используется локальный PostgreSQL на ноутбуке.
- **`pkill -f "<шаблон>"` внутри той же bash-команды** убивает собственный shell (exit 144). PID искать через `ps aux | grep "[x]..."`.
- **Ожидание `until ! pgrep -f "playwright test"`** зависает навсегда (из прошлых сессий).

## Relevant files

- `docs/specs/smart-university.md` — спецификация, главный источник требований.
- `docs/plans/2026-11-19-smart-university-wave1.md` — план волны 1 (выполнен), Global Constraints, дорожная карта волн 2–5.
- `docs/specs/design-direction.md` — токены дизайна.
- `docs/setup-without-docker.md` — запуск на Windows без Docker.
- `docs/tasks/README.md`, `docs/tasks/F01-register-forgot.md` — задания пользователя.
- `.superpowers/sdd/2026-11-19-smart-university-wave1/` (git-ignored, только на сервере):
  - `progress.md` — ledger со всеми rulings;
  - `final-review-opus.md` — триаж «Wave 2/3/4/5»;
  - `final-review-codex.md`;
  - `fix-wave-*.md`;
  - `screens/` — скриншоты G1.
- `prisma/migrations/0009_final_review_fixes/migration.sql`.
- `scripts/db-bootstrap.ts`, `scripts/db-admin.ts`, `scripts/prisma-reset.ts`, `prisma/seed.ts`.

## Repository state

- Ветка `master`, HEAD `5cb1fa9` = `origin/master` (https://github.com/DieLoves/smart-university, private).
- Локальной ветки `feat/wave1-foundation` больше нет.
- Незакоммичены только файлы handoff: `docs/handoffs/current.md` и два архива в `docs/handoffs/archive/`.

## Validation

- `PASSED` — контроллер, 2026-11-25, на `04e4b46` (ветка), затем на `master`:
  - `bun run test` — 214/214;
  - `bun run e2e` — 7/7;
  - `lint`, `typecheck`, `build` — чисто.
- `PASSED` — контроллер, 2026-11-25, временный контейнер PG17 на 127.0.0.1:5434 (имитация установки без Docker), копия проекта:
  - `db:bootstrap` дважды (идемпотентен), `db:migrate`, `db:seed`;
  - `bun run test` — 215/215;
  - `next dev`, страница `/login` открывается.
- `PASSED` — воспроизведение ошибки ноутбука на том же типе стенда:
  - migrate под `postgres` → seed даёт `SU_FORBIDDEN`;
  - seed под `su_owner` на объектах `postgres` даёт `SU_NOT_COURSE_TEACHER`;
  - после правки обе ситуации дают понятные сообщения, `db:reset` под `su_owner` чинит базу.
- `PASSED` — контроллер, 2026-11-25, на `5cb1fa9`:
  - `bun run test` — 219/219;
  - `lint`, `typecheck` — чисто;
  - `bun run db:migrate` на dev-БД сервера — ок.
- `NOT RUN`:
  - e2e и build после `72607aa`/`5cb1fa9` (меняли только скрипты, тесты и документацию);
  - любые шаги на самом Windows-ноутбуке, кроме ошибок, которые прислал пользователь.
- `UNKNOWN`: версия PostgreSQL на ноутбуке пользователя.

## Known issues / blockers

- **Ноутбук пользователя.** Починка через `bun run db:reset` не подтверждена. Другие шаги на Windows (`bun run test`, `next dev`) тоже не проверены.
- **Остатки ревью, перенесены:**
  - restore студента после смены статуса в архиве снова делает активными архивные записи текущего периода → первая задача волны 2;
  - глобальное закрытие просроченных попыток на каждом дашборде студента без индекса → волна 4;
  - запись `login_history` «успешный вход» при отклонённой гонке → волна 4;
  - промежуточный коммит `36a3804` не зелёный, историю не переписывали.
- `README.md` всё ещё шаблон create-next-app (волна 5).

## Remaining work

1. Дождаться результата `bun run db:reset` на ноутбуке; при ошибке разобрать вывод (systematic-debugging).
2. Отзыв пользователя по G1.
3. **План волны 2** в `docs/plans/`, по спеке и дорожной карте. В него входят:
   - студенты (архив, перевод), преподаватели, структура, дисциплины, аудитории, учебные планы, назначения;
   - заготовки для F02–F04;
   - первая задача — фикс restore;
   - чек-лист DB-guard для каждого пути записи;
   - пункты «Wave 2» из `final-review-opus.md`.

   После переноса триажа удалить workspace SDD волны 1. План — пользователю на одобрение до старта.
4. Ревью F01 по «готово F01»: fetch ветки `task/F01-register-forgot` с GitHub. Страховка 2026-11-30.
5. Закоммитить файлы handoff, когда это будет уместно (сейчас не закоммичены).

## Next recommended step

Получить от пользователя результат `bun run db:reset` на ноутбуке.

Шаг завершён, когда:
- в выводе есть строка `seed: готово за … — студентов 60, …`;
- `bun run dev` открывает http://localhost:3000/login.

Если вместо этого пришла ошибка, разобрать её по выводу до любых правок кода.

# Smart University — финиш к сдаче 2026-12-12: админка пользователей, журнал, отчёты, уведомления, администрирование СУБД и документы — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** закрыть все обязательные пункты ТЗ (`docs/Смарт Университет.docx` §4.1, §4.9, §5, §6, §8, §9) к сдаче в субботу 2026-12-12. Сюда сжаты волны 4 и 5.

**Architecture:** как в волнах 1–3 (Server Components + Server Actions → zod → `withActor()` → триггеры и VIEW в БД). Работа идёт двумя дорожками:
- **A (приложение):** задачи A1–A4 в основной рабочей папке, по очереди.
- **D (СУБД и документы):** задачи D1–D2 в отдельном git worktree, параллельно с A. D не трогает `src/` и `smartuni_test`. Демонстрации идут на dev-БД `smartuni` (с ROLLBACK), восстановление — в отдельную БД `smartuni_restore`.

**Tech Stack:** Next.js 16, React 19, Prisma 7, PostgreSQL 17, zod 4, Tailwind 4, shadcn base-nova, Vitest, Playwright, Bun.

**Spec:** `docs/specs/smart-university.md`, ТЗ `docs/Смарт Университет.docx`. Предыдущие планы и разделы «Перенесено из волны N»: `docs/plans/2026-11-26-smart-university-wave2.md`, `docs/plans/2026-12-10-smart-university-wave3.md`.

## Global Constraints

Действуют все Global Constraints волн 1–3. Дополнительно:

- **Срок: суббота 2026-12-12 (сообщение пользователя 2026-12-10).** Берём только обязательное по ТЗ. F08 (необязательный отчёт с графиком) не делаем. Перенесённые мелочи волн 2–3 не чиним, если они не мешают демонстрации. Задание F08 в `docs/tasks/README.md` → «отменено: срок сдачи перенесён на 2026-12-12».
- Новые SQL-объекты кладутся только в новые миграции, начиная с `0016_…`. Старые миграции не трогаем. Каждый ручной индекс дублируется в `schema.prisma`, `migrate diff` после задачи должен быть пустым.
- Действия: админ → `adminAction`, остальные роли → `teacherAction` / `studentAction` (`src/server/role-action.ts`) с `operation`. Личность берётся только из сессии.
- Отчёты читают VIEW и функции БД (`v_student_rating`, `v_top`, `v_academic_debts`, `v_attendance_stats`, `v_student_performance`, `v_exam_results_summary`, `v_teacher_load` и т. п.). Агрегаты в TypeScript не пересчитываем.
- Экспорт отчётов: CSV в UTF-8 с BOM и разделителем `;` (Excel открывает его с кириллицей) и печать или PDF через `window.print()` с print-CSS.
- e2e: `bun run e2e` в одиночку, без циклов ожидания через `pgrep`. Субагенты не запускают `next dev`/`next start` руками. Коммитить конкретные пути, без `git commit -a`.
- Дорожка D не меняет `src/`, `e2e/`, `tests/` (кроме `tests/scripts/` для своих скриптов) и не запускает `bun run test` или `bun run e2e`.

## Review Focus

1. Блокировка пользователя сразу гасит его сессии; заблокированный и `pending` не входят; админ не может заблокировать сам себя (БД или сервис).
2. Активация с привязкой к карточке по `pending_card_no`: номер не найден или карточка уже связана с другим пользователем — понятная ошибка, ничего не записано.
3. Отчёты на нагрузочных данных (≥5000 студентов) открываются без таймаута: пагинация на 25 строк, без выборки всего в память.
4. CSV-экспорт выгружает текущий фильтр отчёта целиком, кириллица в Excel не ломается, а значения с `;` и кавычками экранированы.
5. Скрипт восстановления проверяет данные (контрольные `COUNT(*)` по ключевым таблицам совпадают), а не только код возврата.

---

### Task A1: Пользователи — список, активация с привязкой, блокировка, профиль со сменой пароля

**Files:**
- Create: `src/server/users/{schemas,queries,service,actions}.ts`, `tests/server/users.test.ts`, `src/app/(app)/admin/users/{page.tsx,user-actions.tsx,activate-dialog.tsx}`, `src/app/(app)/profile/{page.tsx,change-password-form.tsx}`, `e2e/admin-users.spec.ts`.
- Modify: `nav-config.tsx` (убрать `soon` у «Пользователи»; ссылка «Профиль» в меню пользователя в шапке), при необходимости миграция `0016_users_admin` (если правила блокировки или привязки ещё не в БД).

**Interfaces:**
- `listUsers({ q, role, status, page })` — 25 строк: e-mail, имя, роль, статус, дата регистрации, привязанная карточка, `pendingCardNo`.
- `activateUser(actor, { userId, cardNo? })` — студенту или преподавателю привязать карточку (`students.user_id` / `teachers.user_id`) по номеру студбилета (для преподавателя — по e-mail карточки или выбору из списка без учётки; что проще и надёжнее в текущей схеме, решить и записать в отчёт), статус → `active`, в одной транзакции.
- `setStatus(actor, { userId, status: "active" | "blocked" })` — использует `setUserStatus` из `src/server/auth/service.ts`.
- Профиль: `changePasswordAction` (текущий пароль + новый дважды) через `changePassword`, после смены гасятся другие сессии пользователя (перенос из волны 1).

- [ ] **Step 1:** Тесты:
  - `pending student activated with matching card_no is linked and active`;
  - `unknown card_no → field error, nothing written`;
  - `card already linked to another user → error`;
  - `block deletes the user's sessions`;
  - `admin cannot block himself`;
  - `teacher actor cannot activate` (БД-guard через `appPool`, если он есть; иначе добавить его в `0016`);
  - `changePassword wrong current → field error`;
  - `changePassword kills other sessions`.
- [ ] **Step 2:** Страница `/admin/users`: фильтры статус и роль, поиск, бейджи статусов, действия «Активировать» (диалог с привязкой), «Заблокировать» / «Разблокировать» (`ConfirmAction`). Страница `/profile` для всех ролей.
- [ ] **Step 3:** e2e:
  - админ активирует демо-`pending`-учётку (из seed) с привязкой;
  - блокирует и разблокирует её;
  - пользователь меняет пароль и возвращает его;
  - самоочистка.
- [ ] **Step 4:** typecheck / lint / test; `bun run e2e` зелёный. Commit `feat(admin): users activation, blocking, profile password change`.

### Task A2: Журнал входов и действий

**Files:** Create: `src/server/audit/queries.ts`, `tests/server/audit.test.ts`, `src/app/(app)/admin/audit/page.tsx` (вкладки «Входы» / «Действия» в URL), `e2e/admin-audit.spec.ts`. Modify: `nav-config.tsx`.

- [ ] **Step 1:** `listLogins({ q, success, from, to, page })` из `login_history`; `listActions({ table, operation, actor, from, to, page })` из `audit_logs` — читаемое описание: таблица по-русски, операция, кто, когда, краткий diff `old_data → new_data` (только изменённые поля). Тесты: фильтры и пагинация, diff показывает только изменённые поля.
- [ ] **Step 2:** Страница с `DataTable`, `FilterBar`, `Pagination`; строка действия раскрывается, показывая полный diff.
- [ ] **Step 3:** e2e: после входа админа во «Входах» есть его успешный вход; во «Действиях» после правки в журнале преподавателя видна запись `attendance` или `grades`.
- [ ] **Step 4:** Commit `feat(admin): login and action journal`.

### Task A3: Отчёты (ТЗ §4.9) с экспортом CSV и печатью

**Files:** Create: `src/server/reports/{queries,csv}.ts`, `src/app/(app)/admin/reports/page.tsx` + вкладки, `src/app/(app)/admin/reports/export/route.ts` (GET → CSV, только админ), `tests/server/reports.test.ts`, `e2e/admin-reports.spec.ts`. Modify: `nav-config.tsx`, print-CSS (скрыть меню и кнопки при печати).

Шесть вкладок (`?tab=`):
1. **Студенты** по факультетам, специальностям и группам — фильтры, количество.
2. **Рейтинг и неуспевающие** — `v_student_rating` / `v_top` (топ-10) и список с низкой успеваемостью или долгами (`v_academic_debts`).
3. **Посещаемость** — `v_attendance_stats` по группам и дисциплинам.
4. **Успеваемость** по факультетам, группам, дисциплинам — `v_student_performance` с группировкой.
5. **Результаты экзаменов** — `v_exam_results_summary`.
6. **Нагрузка преподавателей** — `v_teacher_load`.

- [ ] **Step 1:** Тесты:
  - каждый отчёт возвращает строки на демо-мире;
  - фильтр сужает выборку;
  - `toCsv` экранирует `;`, `"`, перевод строки и начинается с BOM;
  - export-route отказывает не админу (401/redirect).
- [ ] **Step 2:** Страница: таблица на 25 строк, итоги сверху (`StatCard`), кнопки «Скачать CSV (Excel)» и «Печать / PDF».
- [ ] **Step 3:** e2e: каждая вкладка открывается со строками; скачивание CSV даёт файл с заголовком отчёта.
- [ ] **Step 4:** Проверить время открытия каждой вкладки на dev-БД с нагрузочными данными (запрос < 2 с; если медленнее — индекс в новой миграции + запись для отчёта EXPLAIN в D1). Commit `feat(admin): six reports with CSV export and print`.

### Task A4: Уведомления

**Files:** Create: `src/server/notifications/{queries,service,actions,schemas}.ts`, `tests/server/notifications.test.ts`, `src/app/(app)/{student,teacher}/notifications/page.tsx`, `src/app/(app)/admin/notifications/page.tsx` (рассылка), `src/components/notifications/inbox.tsx`, `e2e/notifications.spec.ts`. Modify: `nav-config.tsx` (у всех пунктов волны 4 нет `soon`), колокольчик с числом непрочитанных в шапке.

- [ ] **Step 1:** `listMyNotifications(user)`, `markRead(actor, id | "all")` (только свои — guard в БД `trg_notification_guard` уже есть, проверить), `sendNotification(actor, { audience: group | role | user, title, body })`. Отправляют админ — кому угодно, и преподаватель — только своим группам (правило в БД: новая миграция, если `notification_guard` этого не покрывает). Тесты: чужое уведомление не отметить; преподаватель не шлёт чужой группе; низкий средний балл приходит студенту (`trg_low_gpa_notify`).
- [ ] **Step 2:** Входящие для студента и преподавателя (непрочитанные выделены, «Отметить все прочитанными»). Форма «Уведомить группу» у преподавателя на той же странице. Рассылка у админа.
- [ ] **Step 3:** e2e: преподаватель шлёт уведомление своей группе → студент видит его и отмечает прочитанным.
- [ ] **Step 4:** Commit `feat(notifications): inbox, group and broadcast sending`.

### Task D1: Администрирование СУБД — скрипты демонстрации (ТЗ §6, worktree)

**Files:**
- Create:
  - `db/demo/01_users_and_privileges.sql` — роли и права: `\du`, гранты, отказы `su_teacher` на DELETE студентов и на оценку чужого курса;
  - `db/demo/02_transactions.sql` — COMMIT и ROLLBACK, в том числе откат при нарушении правила;
  - `db/demo/03_integrity.sql` — нарушения PK / FK / UNIQUE / CHECK / NOT NULL с ожидаемыми ошибками;
  - `db/demo/04_explain.sql` — EXPLAIN ANALYZE до и после: поиск ФИО с trigram и без, `v_student_rating`, `v_academic_debts` на нагрузочных данных; индекс «до» имитируется `SET enable_indexscan/bitmapscan = off` в транзакции;
  - `db/demo/05_load_test.sql` или `scripts/load-test.ts` — замер N повторов ключевых запросов на ≥5000 студентов, таблица времени;
  - `db/demo/06_audit_and_triggers.sql` — аудит, история оценок, уведомление о низком балле, конфликт расписания, автозапись;
  - `scripts/db-backup.ts` (`pg_dump -Fc` → `backups/smartuni-YYYYMMDD.dump`, без паролей в выводе);
  - `scripts/db-restore-check.ts` (`pg_restore` в `smartuni_restore`, сравнение `COUNT(*)` по ключевым таблицам с исходной, итог OK/FAIL);
  - `package.json` scripts `db:backup`, `db:restore:check`;
  - `tests/scripts/db-backup.test.ts` (если можно без docker-in-docker; иначе ручная проверка в отчёте).
- Где лежит `pg_dump`: локально или в контейнере (`docker compose exec`)? Посмотреть `docker-compose.yml` и сделать оба варианта, как `db-bootstrap` для запуска без Docker.

- [ ] **Step 1:** Каждый SQL-скрипт запускается `psql -f` на dev-БД и ничего не оставляет после себя (ROLLBACK или временные данные). Вывод каждого запуска сохранить в `docs/db/demo-output/NN_*.txt`.
- [ ] **Step 2:** Бэкап и восстановление выполнены по-настоящему. Файл бэкапа демо-БД (без нагрузочных данных, если иначе > 50 МБ) положить в `backups/` и закоммитить (ТЗ §8 требует резервную копию).
- [ ] **Step 3:** Commit `feat(db): administration demo scripts, backup and restore check`.

### Task D2: Документы к сдаче (ТЗ §8, worktree)

**Files:**
- Create:
  - `docs/db/er-diagram.md` (Mermaid `erDiagram` всех таблиц со связями) + `docs/db/er-diagram.svg` (рендер через Playwright-страницу с mermaid или `@mermaid-js/mermaid-cli`, если ставится);
  - `docs/db/schema.sql` (`pg_dump --schema-only` dev-БД);
  - `docs/db/normalization.md` (3НФ с пояснением решений, список таблиц, ключей и ограничений);
  - `docs/db/sql-objects.md` (VIEW, функции, процедуры, триггеры, индексы — что делает каждый и где используется в приложении);
  - `docs/user-guide.md` (по ролям, со скриншотами из `docs/screenshots/`);
  - `docs/admin-guide.md` (запуск с Docker и без, миграции, seed, роли СУБД, бэкап и восстановление, журналы);
  - `docs/testing-report.md` (виды тестов, числа, примеры проверок, найденные и исправленные ошибки из ревью волн 1–3 — по `git log` и разделам «Перенесено»);
  - `docs/defense-scenario.md` (каждый пункт §9 → страница или скрипт, 1–2 минуты, порядок показа).
- Modify: `README.md` (вместо шаблона create-next-app: что это, быстрый старт, демо-аккаунты, ссылки на документы).

- [ ] **Step 1:** Написать документы. Факты брать из кода и БД, а не из памяти. Скриншоты для руководства снять временным Playwright-спеком в worktree (не коммитить спек) или взять готовые из scratchpad-папок `shots-g2`/`shots-g3`, которые укажет контроллер.
- [ ] **Step 2:** Commit `docs: ER diagram, DDL, guides, testing report, defense scenario, README`.

### Task F: Сведение и презентация (контроллер)

- [ ] Слить ветку дорожки D в ветку A. Полный прогон: typecheck, lint, test, затем e2e, build, migrate diff.
- [ ] Финальное ревью ветки (одно, сильная модель) и одна волна фиксов.
- [ ] Презентация (10–12 слайдов: задача, архитектура, ER, SQL-механизмы, права, бэкап, производительность, демо-сценарий) — артефакт Slides с выгрузкой в PPTX/PDF.
- [ ] Скриншоты G4, сообщение пользователю, решение о слиянии в master и push.

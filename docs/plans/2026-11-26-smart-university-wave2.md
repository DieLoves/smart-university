# Smart University — Волна 2: студенты, преподаватели, структура, дисциплины, аудитории, назначения — план реализации

> **Статус: ЗАВЕРШЁН (2026-12-09).** Задачи 1–11 и страницы F02/F04/F09 сделаны и приняты ревью; финальное ревью ветки `feat/wave2-admin` закрыто волной исправлений (I1, M1–M4, M8, M9; миграция 0011). Перенос в следующие волны — в конце файла, раздел «Перенесено из волны 2».

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** администратор ведёт в интерфейсе всё «справочное» ядро университета: структуру (факультеты → специальности → группы), дисциплины, учебные планы, аудитории, преподавателей, студентов (список, карточка, архив, восстановление, перевод, смена статуса) и назначения «преподаватель × дисциплина × группа × семестр». Каждая запись защищена правилом в БД, а не только проверкой в TypeScript.

**Architecture:** как в волне 1: чтение — Server Components + `prisma`/`$queryRaw` по VIEW, запись — Server Actions → zod → `withActor()` → триггеры/процедуры БД. Новая миграция `0010` добавляет общий DB-guard «справочники меняет только администратор», чинит остаток ревью (`sp_restore_student`) и уточняет VIEW рейтинга/долгов. Домены лежат в `src/server/<домен>/{schemas,queries,service,actions}.ts`; `service.ts` принимает `Actor` и тестируется напрямую на `smartuni_test`, `actions.ts` — тонкая обёртка с `requireRole('admin')`.

**Tech Stack:** Next.js 16 (App Router, cacheComponents), React 19, Prisma 7 + `@prisma/adapter-pg`, PostgreSQL 17, zod 4, Tailwind 4, shadcn (стиль base-nova, Base UI), Vitest, Playwright, Bun.

**Spec:** `docs/specs/smart-university.md` (+ `docs/specs/design-direction.md`); предыдущий план с Global Constraints и дорожной картой — `docs/plans/2026-11-19-smart-university-wave1.md`.

## Global Constraints

Действуют все Global Constraints волны 1 (`docs/plans/2026-11-19-smart-university-wave1.md`, раздел «Global Constraints»). Дополнительно:

- **Решение пользователя 2026-11-28 (уточняет решение 2026-11-26 «F02–F08 делает исполнитель»):** пользователь сам делает **страницы** трёх задач — F04 «Специальности и группы» (часть Task 4), F09 «Дисциплины и аудитории» (Task 5), F02 «Карточка студента» (Task 9). Для них исполнитель делает всё серверное (`schemas/queries/service/actions` + тесты `tests/server/*`), маршрут с `<TaskStub id="F##" />` и карточку `docs/tasks/F##-*.md` по образцу F01; страницу, e2e и UI-критерии делает пользователь, затем ревью по «готово F##» (`docs/tasks/README.md`). Остальные задания (F03, F05–F08) делает исполнитель. Бейджи `F##` в меню остаются только у F02/F04/F09.
- Даты страховки: F04 — 2026-12-03, F09 — 2026-12-04, F02 — 2026-12-06. До даты страховки исполнитель страницы этих заданий не пишет.
- Новые SQL-объекты — только в новой миграции `prisma/migrations/0010_wave2_admin_guards/migration.sql` (0001–0009 не трогать). Правила AGENTS.md: каждый ручной btree-индекс дублируется `@@index(..., map:)` в `schema.prisma`; строку `DROP INDEX "students_fio_trgm_idx";` из сгенерированных миграций удалять; `bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` после задачи — пусто.
- Нарушение правила в БД — `RAISE EXCEPTION 'SU_FORBIDDEN: <русский текст>'`; новых кодов ошибок не вводим.
- Права записи: **все пути записи волны 2 — только администратор.** Проверка в двух местах: `requireRole('admin')` в action и триггер в БД (Task 1). Тесты DB-guard идут через `appPool` (под `su_owner` guard намеренно не срабатывает — так работают seed и процедуры `sp_*`).
- Поиск студентов по ФИО — только выражением индекса: `(last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%…%'` (не по `v_student_card.full_name`, у которого другое выражение и индекс не используется).
- Списки: размер страницы 25; состояние фильтров, поиска и страницы — в URL (`?q=&faculty=&group=&status=&archived=1&page=2`); пустые параметры в URL не пишутся.
- UI-тексты по-русски; цвета только токенами; каждая форма — по образцу `src/app/(auth)/login/login-form.tsx` (`useActionState`, ошибки под полями через `FieldError`, `aria-invalid`/`aria-describedby`, блокировка кнопки на время отправки); ошибки, которые вернула БД (`SU_FORBIDDEN …`, конфликт расписания, «есть связанные записи»), показываются общим `Alert` в форме/диалоге.
- После успешной записи данные на странице обновляются без ручной перезагрузки, а пользователь видит toast (sonner) с результатом.
- Перед кодом Next — прочитать нужные разделы `node_modules/next/dist/docs/` (Server Actions и обновление данных после мутации при `cacheComponents: true`, `searchParams` как Promise внутри `<Suspense>`).
- shadcn-компоненты добавлять `bunx shadcn@latest add <имя>`; файлы `spinner`, `sidebar`, `sheet`, `use-mobile` правлены вручную — **не** перезаписывать (`--overwrite` запрещён).
- e2e (Task 2 и далее) работает на `smartuni_test` с демо-seed, порт 3100; демо-данные дев-БД `smartuni` e2e больше не трогает. `bun run test` и `bun run e2e` не запускать одновременно (оба пересоздают `smartuni_test`).
- Исполнение: subagent-driven; локальный коммит после каждой задачи; push — только по просьбе пользователя.

## Review Focus

1. Удаление записи, на которую есть ссылки (факультет со специальностями, группа со студентами, дисциплина в учебном плане, аудитория с занятиями, преподаватель с назначениями): понятное «Нельзя удалить: …», а не 500 (Task 3 `writeErrorState` + тесты удаления в Task 4–7, 10).
2. Повтор уникального значения (код факультета, № студбилета, e-mail преподавателя, название аудитории, назначение той же дисциплины той же группе в том же семестре): ошибка под нужным полем, введённое не пропадает (Task 3, тесты дублей в Task 4–8, 10).
3. Поиск с другим регистром и лишними пробелами («  иванов » находит «Иванов»), пустая выдача — `EmptyState`, а не пустая таблица; номер страницы за пределом — последняя страница, а не пустота (Task 8, тесты `listStudents`).
4. Действие над студентом в «неподходящем» состоянии: перевод архивного, архивирование уже архивного, смена статуса архивного — кнопки нет в UI, а прямой вызов service получает понятный отказ БД (Task 9).
5. Преподаватель или студент, отправивший запрос к admin-action напрямую (или подменивший id в форме), получает отказ в БД, даже если проверку в action обойти (Task 1 тесты guard через `appPool`; тесты `teacher actor cannot …` в service-тестах Task 4, 5, 7, 10).

---

## Карта файлов

```
prisma/migrations/0010_wave2_admin_guards/migration.sql — guard справочников, restore, VIEW, CHECK control_form
prisma/schema.prisma                                    — @@index для новых индексов (если появятся)
e2e/global-setup.ts, playwright.config.ts               — e2e на smartuni_test (reset + seed)
src/server/forms.ts                                     — FormState, fieldErrorsOf, rawForm, writeErrorState
src/server/admin-action.ts                              — adminAction(): requireRole + zod + withActor + ошибки
src/lib/search-params.ts                                — разбор searchParams списков
src/components/common/{filter-bar,pagination,form-dialog,confirm-action,data-table}.tsx
src/server/structure/{schemas,queries,service,actions}.ts   — факультеты, специальности, группы
src/server/catalog/{schemas,queries,service,actions}.ts     — дисциплины, аудитории, учебные планы
src/server/teachers/{schemas,queries,service,actions}.ts
src/server/students/{schemas,queries,service,actions}.ts
src/server/assignments/{schemas,queries,service,actions}.ts
src/app/(app)/admin/{structure,curricula,classrooms,teachers,teachers/[id],students,students/[id],assignments}/…
tests/db/admin-guards.test.ts, tests/server/{forms,structure,catalog,teachers,students,assignments}.test.ts
e2e/admin-{structure,catalog,teachers,students,assignments}.spec.ts
```

Страница-маршрут — серверный компонент (заголовок + `<Suspense>` + список); формы и диалоги — клиентские компоненты рядом, в папке маршрута (`*-form.tsx`, `*-dialog.tsx`).

---

### Task 1: Миграция 0010 — guard справочников, исправление restore, VIEW, CHECK

**Files:**
- Create: `prisma/migrations/0010_wave2_admin_guards/migration.sql`, `tests/db/admin-guards.test.ts`
- Modify: `tests/db/students.test.ts` (тест restore), `tests/db/views.test.ts` (рейтинг/долги)

**Interfaces — Produces (SQL):**
- `fn_require_admin() RETURNS void` — пропускает, если `fn_actor_role() = 'admin'` или `session_user = 'su_admin'` (DBMS-администратор из psql); иначе `SU_FORBIDDEN: изменять справочники может только администратор`.
- Триггер-функция `admin_only_write()` (вызывает `fn_require_admin()`, возвращает `COALESCE(NEW, OLD)`); триггеры `trg_admin_only_<table>` BEFORE INSERT OR UPDATE OR DELETE, `FOR EACH ROW WHEN (current_user <> 'su_owner')` на таблицах: `faculties, specialties, groups, subjects, classrooms, academic_periods, curricula, curriculum_subjects, teacher_subjects, teachers, students`. (Внутри `sp_*` SECURITY DEFINER `current_user = 'su_owner'` — guard не мешает процедурам; `enrollments` не охраняем — их пишут триггеры автозаписи.)
- `sp_restore_student` (CREATE OR REPLACE): строки `enrollments.status = 'archived'` становятся `active`, только если студент `studying` **или** период курса закончился (`academic_periods.ends_on < CURRENT_DATE`); остальные `archived` → `dropped`. Затем, как сейчас, `fn_enroll_into_group_courses`.
- `v_student_rating` (CREATE OR REPLACE, те же колонки): только `archived_at IS NULL AND status = 'studying'`. `v_top10_students` следует автоматически.
- `v_academic_debts` (CREATE OR REPLACE, те же колонки): в `base` добавить `st.status IN ('studying', 'academic_leave')`.
- `curriculum_subjects_control_form_check`: `CHECK (control_form IN ('экзамен', 'зачёт', 'дифференцированный зачёт'))` (значения seed — `экзамен`/`зачёт`).

- [x] **Step 1: Написать падающие тесты** `tests/db/admin-guards.test.ts` (подключение `appPool`, фикстуры через `makeWorld` на `ownerPool` в транзакции с откатом — по образцу `tests/db/users.test.ts`):
  - `teacher actor cannot insert faculty` → ошибка содержит `SU_FORBIDDEN`;
  - `student actor cannot update group name` → `SU_FORBIDDEN`;
  - `teacher actor cannot delete classroom` → `SU_FORBIDDEN`;
  - `teacher actor cannot insert teacher_subjects` → `SU_FORBIDDEN`;
  - `admin actor can insert, update and delete a faculty`;
  - `actor-less su_app write to subjects` → `SU_FORBIDDEN` (нет актора — не админ);
  - `owner writes without actor` (seed-путь) — успех;
  - `control_form outside the list rejected` → имя `curriculum_subjects_control_form_check`.
  В `tests/db/students.test.ts`: `restore of a student expelled while archived drops current enrollments` (archive → `UPDATE status='expelled'` владельцем → restore → строка текущего периода `dropped`, не `active`) и `restore of a studying student re-activates archived rows` (регрессия).
  В `tests/db/views.test.ts`: `expelled non-archived student is not in rating`; `graduated student has no debts`; `academic_leave student keeps debts`.
- [x] **Step 2:** `bun run test tests/db` → новые тесты FAIL.
- [x] **Step 3:** Написать `migration.sql` (руками, без `migrate dev`: схема Prisma не меняется), применить к dev-БД `bun run db:migrate`.
- [x] **Step 4:** `bun run test` → всё PASS (проверить, что seed-тест и тесты `tests/server`/`tests/auth` не сломались guard-ом; если тест пишет справочники через `appPool` без админа — это баг теста, перевести на admin-актора). `bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` → пусто.
- [x] **Step 5:** Commit `feat(db): admin-only guard on reference tables, restore and rating fixes`.

### Task 2: Инструменты и документы: e2e на тестовой БД, меню без заданий

**Files:**
- Create: `e2e/global-setup.ts`
- Modify: `playwright.config.ts`, `e2e/auth.spec.ts` (только если что-то зависит от дев-БД), `src/components/shell/nav-config.tsx`, `src/components/shell/app-sidebar.tsx`, `docs/tasks/README.md`, `docs/specs/smart-university.md` (таблица «Решения»)

**Interfaces — Produces:** `TaskStub` знает F02, F04, F09 (заголовок + путь карточки). `bun run e2e` сам готовит `smartuni_test`: `resetTestDatabase()` из `scripts/db-test-reset.ts`, затем `prisma/seed.ts` с `MIGRATE_DATABASE_URL=$TEST_MIGRATE_DATABASE_URL` и `DATABASE_URL=$TEST_DATABASE_URL`. `webServer`: `bun run dev --port 3100` с `DATABASE_URL=$TEST_DATABASE_URL`, `APP_URL=http://localhost:3100`, `reuseExistingServer: false`. `NavItem` без поля `taskId`.

- [x] **Step 1:** `e2e/global-setup.ts` + правка `playwright.config.ts` (порт по умолчанию 3100, `globalSetup`, env webServer). Комментарий в конфиге: «e2e пишет только в smartuni_test; не запускать вместе с `bun run test`».
- [x] **Step 2:** `bun run e2e` → 11/11 PASS (7 auth + 4 F01). Проверить, что в дев-БД `smartuni` не появилось новых строк `login_history` за время прогона (`SELECT max(id)` до и после).
- [x] **Step 3:** Меню: бейдж `taskId` оставить только у «Структура» (F04) и «Дисциплины и планы» (F09); у «Преподаватели», «Расписание», «Отчёты», «Кабинет», «История попыток» убрать; заменить `aria-disabled` на role-less `div` пунктов `soon` корректной разметкой (не-ссылка с `aria-disabled` только у элементов с ролью; простой вариант — `<span>` с `title`/подписью «скоро» без aria-disabled). В `TaskStub` добавить F02, F04, F09. В `docs/tasks/README.md`: таблица заданий — F02, F04, F09 у пользователя (даты страховки выше), F03, F05–F08 — «делает исполнитель». В спеке, таблица «Решения»: строка «2026-11-28: пользователь делает страницы F02, F04, F09; F03, F05–F08 — исполнитель — пользователь».
- [x] **Step 4:** `bun run typecheck && bun run lint && bun run e2e` → чисто.
- [x] **Step 5:** Commit `chore: e2e on test database, drop task badges`.

### Task 3: Общие блоки админки: формы, ошибки, списки, диалоги

**Files:**
- Create: `src/server/forms.ts`, `src/server/admin-action.ts`, `src/lib/search-params.ts`, `src/components/common/{filter-bar,pagination,form-dialog,confirm-action,data-table}.tsx`, `tests/server/forms.test.ts`
- Modify: `src/server/auth/actions.ts` (импорт `FormState`/`fieldErrorsOf` из `forms.ts`, реэкспорт `FormState` для существующих форм), `src/app/layout.tsx` (`<Toaster />`)
- shadcn: `bunx shadcn@latest add table dialog tabs badge sonner textarea alert-dialog`

**Interfaces — Produces:**
- `forms.ts`: `type FormState = { ok?: boolean; message?: string; fieldErrors?: Record<string, string[]> }`; `fieldErrorsOf(error: z.ZodError): FormState`; `rawForm(formData: FormData): Record<string, FormDataEntryValue>`; `writeErrorState(e: unknown, unique?: Record<string, { field: string; message: string }>): FormState` — `SU_*` → `{ ok: false, message }` (текст после кода); нарушение UNIQUE (Prisma `P2002` или pg `23505`) → `fieldErrors[field] = [message]` по имени ограничения/колонки из `unique`, иначе общее «Такая запись уже есть»; нарушение FK (`P2003` или `23503`) → `{ ok: false, message: "Нельзя удалить: есть связанные записи" }`; нарушение CHECK (`23514`) → «Значение вне допустимого диапазона»; прочее — пробросить дальше.
- `admin-action.ts`: `adminAction<S extends z.ZodType>(opts: { schema: S; formData: FormData; run: (actor: Actor, data: z.output<S>) => Promise<string | void>; success: string; unique?: Parameters<typeof writeErrorState>[1]; revalidate: string[] }): Promise<FormState>` — `requireRole('admin')` → `safeParse(rawForm(formData))` (ошибки → `fieldErrorsOf`) → `run({ userId, role: 'admin' }, data)` → обновление данных путей `revalidate` → `{ ok: true, message: <строка из run> ?? success }`; исключение → `writeErrorState`.
- `search-params.ts`: `type SP = Record<string, string | string[] | undefined>`; `spString(sp: SP, key: string): string | undefined` (trim, пустое → undefined); `spInt(sp: SP, key: string): number | undefined` (только целое > 0); `spPage(sp: SP): number` (≥ 1, по умолчанию 1); `PAGE_SIZE = 25`; `clampPage(page: number, total: number): number`.
- Компоненты: `<DataTable columns rows empty />` (обёртка shadcn `Table`: `columns: { key: string; header: string; className?: string }[]`, `rows: { id: number | string; cells: Record<string, React.ReactNode> }[]`, `empty: React.ReactNode`); `<FilterBar search?: { placeholder: string } filters: { key: string; label: string; options: { value: string; label: string }[] }[] />` (клиентский: пишет в URL через `router.replace`, поиск с задержкой 300 мс, при смене фильтра сбрасывает `page`); `<Pagination page total pageSize />` (ссылки, сохраняют остальные параметры); `<FormDialog trigger title description action: (prev: FormState, fd: FormData) => Promise<FormState> children />` (Dialog + `useActionState`; при `ok` закрывается и показывает `toast.success(message)`; общая ошибка — `Alert`; детям передаёт `fieldErrors` через render-prop `children(state)`); `<ConfirmAction title description confirmLabel action hidden?: Record<string,string> destructive? />` (AlertDialog + скрытые поля + toast).

- [x] **Step 1: Тесты** `tests/server/forms.test.ts` (на `smartuni_test`, `vi.mock("server-only")`):
  - `SU error becomes form message` — ошибка `new Error("SU_FORBIDDEN: только администратор")` → `{ ok: false, message: "только администратор" }`;
  - `unique violation lands under its field` — настоящий дубль `faculties.code` через `withActor(admin)` → `writeErrorState(e, { faculties_code_key: { field: "code", message: "Код уже занят" } }).fieldErrors.code[0] === "Код уже занят"`;
  - `fk violation on delete` — удаление факультета со специальностью → `message === "Нельзя удалить: есть связанные записи"`;
  - `unknown error is rethrown`;
  - `spPage("abc")=1`, `spPage("-3")=1`, `spInt("7x")=undefined`, `spString("  иванов ")="иванов"`, `clampPage(9, 30)=2`, `clampPage(1, 0)=1`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Реализовать файлы, перевести `auth/actions.ts` на `forms.ts`, добавить `<Toaster richColors={false} />` в корневой layout (тема — токенами).
- [x] **Step 4:** `bun run test tests/server tests/auth && bun run typecheck && bun run lint` → PASS; `bun run e2e` → 11/11.
- [x] **Step 5:** Commit `feat(ui): admin form, list and dialog building blocks`.

### Task 4: Структура: факультеты (эталон) + сервер и карточка задания F04 «Специальности и группы»

**Делят работу:** исполнитель — весь сервер (факультеты, специальности, группы), страница с блоком факультетов как **эталон CRUD-диалогов**, e2e факультетов, карточка `docs/tasks/F04-specialties-groups.md`. Пользователь — диалоги и блоки специальностей и групп на той же странице (`specialty-dialog.tsx`, `group-dialog.tsx`) и e2e к ним. До готовности F04 на месте блоков специальностей/групп в карточке факультета — `<TaskStub id="F04" />`.

**Files:**
- Create: `src/server/structure/{schemas,queries,service,actions}.ts`, `src/app/(app)/admin/structure/{page.tsx,faculty-dialog.tsx,specialty-dialog.tsx,group-dialog.tsx}`, `tests/server/structure.test.ts`, `e2e/admin-structure.spec.ts`
- Modify: `nav-config.tsx` (убрать `soon` у «Структура»)

**Interfaces — Produces:**
- `queries.ts`: `getStructure(): Promise<FacultyNode[]>`, `FacultyNode = { id; name; code; specialties: { id; name; code; groups: { id; name; admissionYear; studentsCount: number }[] }[] }` (студенты — неархивные); `listGroupsForSelect(): Promise<{ id: number; name: string; facultyId: number }[]>`; `listFacultiesForSelect()`, `listSpecialtiesForSelect()` — `{ id, name }[]` (используют Task 6–8, 10).
- `schemas.ts`: `facultySchema { id?: number; name: 1..200; code: 1..20, верхний регистр }`, `specialtySchema { id?; facultyId; name; code }`, `groupSchema { id?; specialtyId; name: 1..50; admissionYear: 2000..текущий+1 }`, `deleteSchema { id: number }`.
- `service.ts`: `saveFaculty(actor: Actor, input): Promise<void>` (create при отсутствии `id`, иначе update), `deleteFaculty(actor, id)`, то же для `Specialty`/`Group`. Все через `withActor`.
- `actions.ts`: `saveFacultyAction`, `deleteFacultyAction`, `saveSpecialtyAction`, `deleteSpecialtyAction`, `saveGroupAction`, `deleteGroupAction` — `(prev: FormState, fd: FormData) => Promise<FormState>` через `adminAction`, `revalidate: ["/admin/structure"]`, `unique`: `faculties_code_key`/`faculties_name_key`/`specialties_code_key`/`groups_name_key` → соответствующие поля.

Страница: дерево по факультетам (карточка факультета → список специальностей → группы чипами с числом студентов), кнопки «Добавить факультет/специальность/группу», «Изменить», «Удалить» (через `ConfirmAction`). Удаление непустого — сообщение из БД, ничего не пропадает.

- [x] **Step 1: Тесты** `tests/server/structure.test.ts`: `admin creates faculty, specialty and group, getStructure returns the tree`; `teacher actor cannot save faculty` → исключение `SU_FORBIDDEN` из БД; `duplicate faculty code` → ошибка `23505`/`P2002`; `cannot delete faculty with specialties` → FK; `group studentsCount ignores archived`; **e2e** `e2e/admin-structure.spec.ts`: админ создаёт факультет «E2E Факультет» (код `E2E`) → видит его и toast → переименовывает → удаляет; повтор кода `E2E` показывает ошибку под полем «Код»; удаление демо-факультета со специальностями показывает «Нельзя удалить: есть связанные записи».
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Реализовать сервер и страницу (эталон для остальных CRUD-страниц: подробные комментарии, как в `login-form.tsx`, только по неочевидному).
- [x] **Step 4:** `bun run test tests/server/structure.test.ts && bun run e2e e2e/admin-structure.spec.ts && bun run typecheck && bun run lint` → PASS.
- [x] **Step 5:** Commit `feat(admin): structure — faculties, specialties, groups`.

### Task 5: Сервер и карточка задания F09 «Дисциплины и аудитории»

**Делят работу:** исполнитель — `src/server/catalog/*` для дисциплин и аудиторий + `tests/server/catalog.test.ts`, маршрут `/admin/classrooms` и вкладка «Дисциплины» на `/admin/curricula` с `<TaskStub id="F09" />`, карточка `docs/tasks/F09-subjects-classrooms.md` (эталоны: факультеты из Task 4, `DataTable`/`FormDialog` из Task 3). Пользователь — страницы, диалоги, e2e `e2e/admin-catalog.spec.ts` (сценарии ниже — критерии приёмки карточки).

**Files:**
- Create: `src/server/catalog/{schemas,queries,service,actions}.ts` (дисциплины, аудитории; учебные планы добавит Task 6), `src/app/(app)/admin/curricula/{page.tsx,subject-dialog.tsx}`, `src/app/(app)/admin/classrooms/{page.tsx,classroom-dialog.tsx}`, `tests/server/catalog.test.ts`, `e2e/admin-catalog.spec.ts`
- Modify: `nav-config.tsx` (`soon` убрать у «Аудитории»; «Дисциплины и планы» — в Task 6)

**Interfaces — Produces:**
- `listSubjects(): Promise<{ id; name; code; credits; hours; usedInCurricula: number; coursesCount: number }[]>`; `listSubjectsForSelect()`; `listClassrooms(): Promise<{ id; name; building; capacity; lessonsCount: number }[]>`.
- `subjectSchema { id?; name 1..200; code 1..20; credits int 1..30; hours int 1..1000 }`; `classroomSchema { id?; name 1..50; building 1..100; capacity int 1..1000 }`.
- `saveSubject`, `deleteSubject`, `saveClassroom`, `deleteClassroom` (service, `Actor`); соответствующие `*Action`.

Страница `/admin/curricula` в этой задаче — вкладка «Дисциплины» (Tabs; вкладку «Учебные планы» добавит Task 6). `/admin/classrooms` — таблица `DataTable` + диалоги.

- [x] **Step 1: Тесты:** `admin creates subject; credits 0 rejected by zod`; `credits 0 written directly rejected by CHECK` (`subjects_credits_check`); `cannot delete subject used in a curriculum`; `cannot delete classroom with lessons`; `teacher actor cannot save classroom` → `SU_FORBIDDEN`; e2e: создать/изменить/удалить аудиторию «E2E-101»; удаление демо-аудитории с занятиями → «Нельзя удалить…».
- [x] **Step 2–4:** FAIL → реализация → PASS (+ typecheck, lint).
- [x] **Step 5:** Commit `feat(admin): subjects and classrooms`.

### Task 6: Учебные планы

**Files:**
- Create: `src/app/(app)/admin/curricula/{curricula-tab.tsx,curriculum-subject-dialog.tsx}`
- Modify: `src/server/catalog/*`, `src/app/(app)/admin/curricula/page.tsx`, `tests/server/catalog.test.ts`, `e2e/admin-catalog.spec.ts`, `nav-config.tsx` (`soon` убрать у «Дисциплины и планы»)

**Interfaces — Produces:**
- `getCurricula(specialtyId: number): Promise<{ semesterNo: number; curriculumId: number | null; items: { id; subjectId; subjectName; hours; credits; controlForm }[] }[]>` — всегда 8 семестров, пустые с `curriculumId: null`.
- `CONTROL_FORMS = ["экзамен", "зачёт", "дифференцированный зачёт"] as const` (совпадает с CHECK из Task 1).
- `curriculumSubjectSchema { id?; specialtyId; semesterNo 1..8; subjectId; hours 1..1000; credits 1..30; controlForm: enum CONTROL_FORMS }`.
- `saveCurriculumSubject(actor, input)` — находит или создаёт `curricula(specialty_id, semester_no)` в той же транзакции, затем insert/update строки; `deleteCurriculumSubject(actor, id)`; пустой `curricula` после удаления последней дисциплины не удаляем (YAGNI).
- Вкладка: выбор специальности (`?specialty=` в URL), сетка 8 семестров карточками, в каждой — дисциплины и итог «часов/кредитов за семестр», кнопка «Добавить дисциплину».

- [x] **Step 1: Тесты:** `curriculum is created on first subject of a semester`; `same subject twice in one semester` → ошибка под полем `subjectId` («Дисциплина уже есть в этом семестре», ограничение UNIQUE `curriculum_subjects`); `getCurricula returns 8 semesters`; e2e: открыть план демо-специальности, добавить дисциплину в пустой семестр, удалить её.
- [x] **Step 2–4:** FAIL → реализация → PASS.
- [x] **Step 5:** Commit `feat(admin): curricula by specialty and semester`.

### Task 7: Преподаватели: список и карточка (бывшее F03)

**Files:**
- Create: `src/server/teachers/{schemas,queries,service,actions}.ts`, `src/app/(app)/admin/teachers/{page.tsx,teacher-dialog.tsx}`, `src/app/(app)/admin/teachers/[id]/page.tsx`, `tests/server/teachers.test.ts`, `e2e/admin-teachers.spec.ts`
- Modify: `nav-config.tsx`

**Interfaces — Produces:**
- `listTeachers(p: { q?: string; department?: string; page: number }): Promise<{ rows: { id; fullName; department; position; email; coursesCount: number; hasAccount: boolean }[]; total: number; departments: string[] }>` — поиск `ILIKE` по ФИО и e-mail (преподавателей десятки, индекс не нужен), сортировка по фамилии.
- `getTeacher(id: number): Promise<TeacherCard | null>`, `TeacherCard = { id; lastName; firstName; middleName; email; phone; department; position; dbLogin: string | null; account: { email; status } | null; load: { periodLabel: string; coursesCount; groupsCount; hoursTotal }[] /* v_teacher_load */; courses: { id; subject; group; period; hours }[] }`.
- `teacherSchema { id?; lastName; firstName; middleName?; email; phone; department; position }`; `saveTeacher`, `deleteTeacher` (FK-отказ при назначениях); `listTeachersForSelect()` для Task 10.
- Карточка: шапка (ФИО, должность, кафедра, статус учётки бейджем), блок «Нагрузка» (`StatCard` по текущему периоду), таблица курсов со ссылкой на назначения; `notFound()` для чужого/несуществующего id.

- [x] **Step 1: Тесты:** `search by part of surname is case-insensitive`; `filter by department`; `getTeacher returns load from v_teacher_load`; `duplicate email` → под полем `email`; `cannot delete teacher with assignments`; e2e: список демо-преподавателей → поиск → карточка показывает нагрузку; создать и удалить «E2E Преподаватель».
- [x] **Step 2–4:** FAIL → реализация → PASS.
- [x] **Step 5:** Commit `feat(admin): teachers list and card`.

### Task 8: Студенты: список (эталон списков) и создание/редактирование

**Files:**
- Create: `src/server/students/{schemas,queries,service,actions}.ts`, `src/app/(app)/admin/students/{page.tsx,student-dialog.tsx}`, `tests/server/students.test.ts`, `e2e/admin-students.spec.ts`
- Modify: `nav-config.tsx`

**Interfaces — Produces:**
- `STUDENT_STATUSES = { studying: "Учится", academic_leave: "Академ. отпуск", expelled: "Отчислен", graduated: "Выпускник" } as const`; `type StudentStatus = keyof typeof STUDENT_STATUSES`.
- `listStudents(p: { q?: string; facultyId?: number; groupId?: number; status?: StudentStatus; archived: boolean; page: number }): Promise<{ rows: { id; fullName; cardNo; groupName; facultyName; status; isArchived }[]; total: number; page: number /* после clampPage */ }>` — `$queryRaw` по `students` + join групп/специальностей/факультетов; поиск по выражению trigram-индекса (Global Constraints) **или** по `card_no ILIKE`; `archived=false` → `archived_at IS NULL`, `true` → только архивные; сортировка `last_name, first_name, id`; `LIMIT 25 OFFSET`.
- `studentSchema { id?; lastName; firstName; middleName?; birthDate (дата < сегодня); phone; email; cardNo 1..50; groupId (только при создании); admissionYear }`; `saveStudent(actor, input)` — при update `groupId` не меняется (перевод — только `sp_transfer_student`, Task 9).
- Страница: `FilterBar` (поиск «ФИО или № студбилета», факультет, группа, статус, переключатель «Архив»), `DataTable`, `Pagination`, «Добавить студента». Ссылку строки на карточку `/admin/students/[id]` добавляет Task 9.

- [x] **Step 1: Тесты** `tests/server/students.test.ts`: `search "  иванов " finds Иванов` (регистр + пробелы); `search by card number`; `filter by group and status`; `archived flag switches lists`; `page beyond the end returns the last page`; `query plan uses students_fio_trgm_idx` (`EXPLAIN` текста запроса `listStudents` с `SET LOCAL enable_seqscan = off` содержит имя индекса); `duplicate card_no` → под полем `cardNo`; `update ignores groupId`; e2e: поиск демо-студента, фильтр по группе меняет URL и таблицу, «Назад» в браузере возвращает фильтр; создать «E2E Студент» с № `E2E-0001`.
- [x] **Step 2–4:** FAIL → реализация → PASS. Ручная проверка на дев-БД с нагрузочными данными (≈5060 студентов): поиск отвечает < 300 мс.
- [x] **Step 5:** Commit `feat(admin): students list with search, filters and paging`.

### Task 9: Сервер и карточка задания F02 «Карточка студента» (архив, восстановление, перевод, статус)

**Делят работу:** исполнитель — `getStudentCard` и service/actions действий + тесты, маршрут `/admin/students/[id]` с `<TaskStub id="F02" />`, ссылка из списка студентов, карточка `docs/tasks/F02-student-card.md` (эталоны: список студентов из Task 8, диалоги факультетов из Task 4). Пользователь — страница, вкладки, диалоги действий, e2e (сценарий ниже — критерий приёмки карточки).

**Files:**
- Create: `src/app/(app)/admin/students/[id]/{page.tsx,student-actions.tsx,transfer-dialog.tsx,status-dialog.tsx}`
- Modify: `src/server/students/*`, `tests/server/students.test.ts`, `e2e/admin-students.spec.ts`

**Interfaces — Produces:**
- `getStudentCard(id: number): Promise<StudentCard | null>`, `StudentCard = { card: v_student_card-строка + birthDate, phone, email, archivedAt; gpa: number | null /* fn_student_gpa */; performance: { courseId; subjectName; avgGrade; attendancePercent; finalGrade }[] /* v_student_performance */; debts: { subjectName; reason }[] /* v_academic_debts */; history: { at: Date; kind: "status" | "group" | "archive"; text: string }[] }` — история из `student_status_history` + `audit_logs` (`table_name='students'`, изменения `group_id`/`archived_at`), новые сверху.
- service: `archiveStudent(actor, id)` → `CALL sp_archive_student($1)`; `restoreStudent(actor, id)` → `CALL sp_restore_student`; `transferStudent(actor, id, groupId)` → `CALL sp_transfer_student`; `setStudentStatus(actor, id, status)` → `UPDATE students SET status` (архивному — отказ в service: «Сначала восстановите студента»); actions к каждому.
- Страница: шапка (ФИО, группа, статус, «В архиве» бейджем), Tabs «Данные» (поля + «Изменить» через диалог из Task 8) / «Успеваемость» (средний балл, таблица курсов, долги бейджами) / «История». Кнопки: «Перевести в группу» (выбор группы, кроме текущей), «Изменить статус», «В архив» / «Восстановить» — набор зависит от состояния (архивному — только «Восстановить»).

- [x] **Step 1: Тесты:** `archive then restore returns student and enrollments` (через service); `transfer moves to new group and history shows it`; `transfer into same group` → сообщение `SU_SAME_GROUP`; `transfer of archived student` → `SU_FORBIDDEN` (сообщение БД); `status change writes history`; `status change of archived student refused`; `getStudentCard of unknown id is null`; e2e: открыть карточку демо-студента → вкладки → перевести в другую группу и обратно (видны toast и строки «История») → архивировать → в списке без «Архива» его нет → восстановить.
- [x] **Step 2–4:** FAIL → реализация → PASS.
- [x] **Step 5:** Commit `feat(admin): student card with archive, restore, transfer, status`.

### Task 10: Назначения «преподаватель × дисциплина × группа × семестр»

**Files:**
- Create: `src/server/assignments/{schemas,queries,service,actions}.ts`, `src/app/(app)/admin/assignments/{page.tsx,assignment-dialog.tsx,reassign-dialog.tsx}`, `tests/server/assignments.test.ts`, `e2e/admin-assignments.spec.ts`
- Modify: `nav-config.tsx`

**Interfaces — Produces:**
- `listAssignments(p: { periodId?: number; groupId?: number; teacherId?: number }): Promise<{ periods: { id; label: string /* «Осень 2026» */; current: boolean }[]; rows: { id; teacher; teacherId; subject; group; hours; lessonsCount; studentsCount }[] }>` — по умолчанию текущий период (`CURRENT_DATE BETWEEN starts_on AND ends_on`, иначе последний).
- `assignmentSchema { teacherId; subjectId; groupId; periodId; hours 1..1000 }`; `createAssignment(actor, input)` (триггер автозаписи запишет студентов группы — в toast: «Назначено, записано студентов: N»); `reassignTeacher(actor, id, teacherId)` (UPDATE `teacher_id`; конфликт расписания → сообщение `SU_SCHEDULE_TEACHER_BUSY` из БД); `deleteAssignment(actor, id)` (FK-отказ при занятиях/оценках).
- `unique`: `teacher_subjects_subject_id_group_id_period_id_key` → поле `subjectId`, «Эта дисциплина уже назначена группе в этом семестре».

- [x] **Step 1: Тесты:** `create assignment enrolls group students` (число = студенты группы `studying`, неархивные); `duplicate subject×group×period` → под `subjectId`; `reassign to busy teacher` → `SU_SCHEDULE_TEACHER_BUSY`; `reassign to free teacher keeps lessons`; `cannot delete assignment with lessons`; `teacher actor cannot create assignment` → `SU_FORBIDDEN`; e2e: назначить демо-дисциплину E2E-группе (создать группу в тесте), увидеть число записанных, удалить назначение и группу.
- [x] **Step 2–4:** FAIL → реализация → PASS.
- [x] **Step 5:** Commit `feat(admin): course assignments with teacher re-assignment`.

### Task 11: Закрытие волны (гейт G2)

**Files:** Modify: `docs/tasks/README.md` (статусы), `docs/plans/2026-11-26-smart-university-wave2.md` (отметки), этот план — «ЗАВЕРШЁН»; Delete: `.superpowers/sdd/2026-11-19-smart-university-wave1/` (git-ignored, триаж перенесён ниже).

- [x] **Step 1:** Полный прогон: `bun run test`, затем `bun run e2e`, `bun run typecheck`, `bun run lint`, `bun run build`, `bunx prisma migrate diff …` → всё чисто; `bun run db:migrate` на дев-БД уже применён (0010).
- [x] **Step 2:** Проверить: в меню админа у разделов волны 2 нет «скоро»; у разделов волн 3–4 — есть. Задания F02/F04/F09 сданы и прошли ревью — либо прошла дата страховки и исполнитель доделал страницу (пользователь решает, разбирать ли решение). Волна не закрывается с `TaskStub` на маршруте.
- [x] **Step 3:** Скриншоты для пользователя (светлая/тёмная, 1440 и 390 px): структура, учебные планы, преподаватели (список+карточка), студенты (список+карточка), назначения — в scratchpad, показать пользователю простыми словами, что теперь можно делать.
- [x] **Step 4:** Удалить workspace SDD волны 1 (триаж ниже), commit `docs: close wave 2`.

**Гейт G2:** пользователь смотрит админку справочников. Волна 2 закрыта.

---

## Перенесено из волны 1 (триаж ревью; workspace `.superpowers/sdd/2026-11-19-smart-university-wave1/` удаляется в Task 11)

**Решено в этой волне:** restore для студента, сменившего статус в архиве (Task 1); DB-guard справочников (Task 1); рейтинг/топ-10/долги без отчисленных и выпускников (Task 1); поиск по выражению trigram-индекса (Task 8); `aria-disabled` в меню (Task 2); e2e больше не пишет в дев-БД (Task 2).

**Волна 3 (расписание, журнал, экзамены):** DB-guard на `schedule` INSERT/DELETE (сейчас только смена `course_id` при наличии журнала) — правило «расписание меняет администратор»; аудит/история `attendance` (история ячейки журнала, `trg_audit_attendance`); опубликованные вопросы редактируются до первой попытки (решить: запрет после публикации); `trg_low_gpa_notify` срабатывает на правку одного комментария.

**Волна 4 (отчёты, админка пользователей, уведомления):** set-based `v_academic_debts` и `v_student_performance` (сейчас 4,5 с на нагрузке; EXPLAIN до/после для защиты); `fn_close_expired_attempts` на каждом дашборде студента без индекса (частичный индекс `status='in_progress'` или sweep по студенту); `login_history` пишет «успех» при отклонённой гонке сессии; страница «Запросы на сброс» — админ выдаёт новую ссылку, показанную один раз (в БД только хеш); `middleName` при регистрации теряется; `changePassword` не гасит другие сессии; очистка истёкших `sessions`/`password_resets`; e2e pending-аккаунта зависит от `new.student1` (на тестовой БД после Task 2 — стабильно); архивный студент может входить — политика учётки при архиве (блокировать вместе с архивом или нет) решается на странице пользователей; активация с привязкой к карточке по № студбилета.

**Волна 5 (СУБД-администрирование и сдача):** README (сейчас шаблон create-next-app), запуск без Docker уже есть — дописать порядок `db:up → db:migrate (вкл. db:admin) → db:seed (db:seed:load по желанию)`; `su_owner` обязателен (захардкожен в `fn_current_actor` и WHEN триггеров); `su_admin` из psql работает без актора (документировать; guard справочников его пропускает); правило trigram `DROP INDEX`; период «Осень 2026» фиксирован (после 2026-12-31 автозапись/перевод ничего не делают — описать или выводить период из даты); гонка автозаписи с архивом/переводом (X4) — описание конкурентности и демонстрация; промежуточный коммит `36a3804` не зелёный (история не переписывается); `set_updated_at` search_path; ANALYZE после COMMIT в `seed-load.ts`; тесты seed-load и тестовая гигиена (аудит-тест проверяет строку `students`, а не `users`); landmarks шапки и cookie `sidebar_state`; ручные правки shadcn-файлов (не `--overwrite`); с нагрузочными данными топ-10 — все `LD-*` с 5,00 (решить про демо-данные); нет ограничения частоты входов; `X-Forwarded-For` доверяется.

**Приняты как есть:** переименование триггеров (T4), лишний cast (T5), неиспользуемые savepoint-ы (T8), общий счётчик дней (T9), N+1 в seed, актор `admin` у оценок нагрузочного seed, таймаут seed-теста 60 с, ленивый dummy-хеш (T12), su_admin не запускает движок экзаменов (T7), dev-лог NEXT_REDIRECT (T13), su_teacher читает ключи ответов и чужие уведомления по плану грантов, перезапись `teachers.db_login` требует прав администратора СУБД.

---

## Перенесено из волны 2 (финальное ревью ветки, 2026-12-09; workspace `.superpowers/sdd/2026-11-26-smart-university-wave2/` удалён)

**Первая задача волны 3 (до новых форм):**
- M6: один `src/components/common/select-field.tsx` (API `id,name,label,options,defaultValue,error`) вместо двух версий и трёх inline-копий; `src/lib/form-fields.ts` — общие zod-помощники (`blankToUndefined`, `optionalId`, `requiredId` с `INT4_MAX`, `text`), один `deleteSchema`, один `byRu`, `periodLabel` в общем модуле. Заодно понять источник предупреждения Base UI «uncontrolled Select default value».
- M10: константы (`CONTROL_FORMS`, `STUDENT_STATUSES`) в `…/constants.ts` без zod, чтобы zod не попадал в клиентский бандл.
- M16: один способ clamp страницы в списках; `listGroupsForSelect` один раз на рендер студентов.
- Тест: `CONTROL_FORMS` совпадает с CHECK `curriculum_subjects_control_form_check`.
- Новые actions обязаны передавать `operation: "save" | "delete"` в `adminAction` (сообщение FK зависит от операции).

**Волна 3:** M5 — no-op «Статус изменён» / «Преподаватель заменён» (сравнивать или исключать текущее значение из опций); M7 — выбор специальности показывает `код · название`; M12 — ключ долгов `courseId:reason`, история перевода из отдельных `old_value`/`new_value` вместо разбора `' > '`; M14 — FilterBar игнорирует значения не из `options`.

**Волна 4:** M13 — удаление преподавателя с учётной записью (блокировать или предупреждать при `user_id`); M15 — пагинация `/admin/assignments` (или PAGE_SIZE как у студентов); правка e-mail преподавателя не меняет `users.email` (привязка учёток).

**Волна 5:** M11 — единая сортировка и закреплённая collation (`ICU_LOCALE 'ru-RU'` при создании БД); триггеры не покрывают TRUNCATE (описать права); `TEST_DATABASE_URL ?? ""` → fail-fast; подсказка «Скоро» только через title; дата рождения сравнивается с UTC-«сегодня»; порядок-зависимые тесты записи; одинаковый бейдж `academic_leave`/`graduated`; иконки чипов групп 24 px.

**Приняты как есть:** upsert учебного плана доверяет скрытым полям (только админ); e2e при сбое посередине оставляет демо-данные (тестовая БД пересоздаётся); «Изменить» у архивного студента (правка анкеты полезна, действия состояния скрыты); весь `TeacherCard` в клиентском диалоге (страница и так только для админа); count и страница двумя запросами; dev-лог NEXT_REDIRECT.

**e2e:** теперь идёт на `next build` + `next start` (5 мин), не запускать вместе с `next dev` в той же папке и вместе с `bun run test`.

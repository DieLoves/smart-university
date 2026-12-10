# Smart University — Волна 3: расписание, журнал, тесты и экзамены — план реализации

> **Статус: ЗАВЕРШЁН (2026-12-10).** Задачи 1–13 и страницы F05/F06/F07 сделаны. Ограничение «одна миграция» ослаблено по ходу волны: кроме `0012` добавлены `0013_schedule_guard_order` (порядок проверок guard расписания), `0014_exam_unpublish_guard` (запрет снимать с публикации тест с попытками) и, по финальному ревью, `0015_published_exam_freeze` (вопросы и ответы опубликованного теста менять нельзя). Финальное ревью ветки закрыто волной исправлений (I1, T8-m1, T11-m5, M1, M11). Перенос в следующие волны — в конце файла, раздел «Перенесено из волны 3».

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** администратор составляет расписание и видит конфликты, преподаватель ведёт журнал (оценки, посещаемость, история ячейки, должники) и составляет тесты, студент видит своё расписание, оценки, проходит тест с таймером и смотрит историю попыток. Каждое правило проверяет БД.

**Architecture:** как в волнах 1–2. Чтение идёт через Server Components и `prisma`/`$queryRaw` по VIEW и функциям. Запись идёт так: Server Action → zod → `withActor()` → триггеры и `sp_*` в БД. Новая миграция `0012` ставит guard на расписание и аудит посещаемости и чинит `trg_low_gpa_notify`. Домены лежат в `src/server/<домен>/{schemas,queries,service,actions}.ts`. `service.ts` принимает `Actor` и тестируется на `smartuni_test`, `actions.ts` — тонкая обёртка.

**Tech Stack:** Next.js 16 (App Router, cacheComponents), React 19, Prisma 7 + `@prisma/adapter-pg`, PostgreSQL 17, zod 4, Tailwind 4, shadcn (base-nova, Base UI), Vitest, Playwright, Bun.

**Spec:** `docs/specs/smart-university.md` (разделы «Экраны», «Тестирование») и `docs/specs/design-direction.md`. Предыдущие планы: `docs/plans/2026-11-19-smart-university-wave1.md` (Global Constraints, SQL-ядро задач 5–7) и `docs/plans/2026-11-26-smart-university-wave2.md` (Global Constraints, раздел «Перенесено из волны 2»).

## Global Constraints

Действуют все Global Constraints волн 1 и 2. Дополнительно:

- **Решение пользователя 2026-12-10: «Продолжай работу за меня. У меня не хватит времени».** Задания F05 (переключатель расписания), F06 (кабинет студента) и F07 (история попыток) делает исполнитель. Карточек заданий нет, бейджей и `TaskStub` нет. В `docs/tasks/README.md` статус «сделано исполнителем в волне 3».
- Новые SQL-объекты кладутся только в `prisma/migrations/0012_wave3_schedule_journal/migration.sql`, а 0001–0011 не трогаем. Каждый ручной btree-индекс дублируется в `schema.prisma` через `@@index`/`@@unique(..., map:)`. После задачи `bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` должен быть пустым.
- Нарушение правила в БД — `RAISE EXCEPTION '<CODE>: <русский текст>'`, только существующими кодами (`SU_FORBIDDEN`, `SU_NOT_COURSE_TEACHER`, `SU_NOT_ENROLLED`, `SU_SCHEDULE_*`, `SU_EXAM_*`).
- Кто действует, определяет сервер: `teacherId` и `studentId` берутся из сессии (`requireRole` → `users.id` → `teachers.user_id` / `students.user_id`), а не из формы. Подмена id курса, занятия, попытки или студента в форме отклоняется в БД (тесты через `appPool` с актором чужой роли или чужого курса).
- Действия преподавателя и студента идут через общий хелпер с тем же контрактом, что `adminAction` (Task 1): zod → `run(actor, data)` → `writeErrorState` → `revalidatePath`. Каждое действие передаёт `operation: "save" | "delete"`.
- Неделя: параметр `?week=YYYY-MM-DD` — понедельник недели в `APP_TIMEZONE` (`Asia/Almaty`). Если его нет или он неверный, берётся текущая неделя. Сетка пар — `PAIRS` из `src/server/seed-data.ts`: пять пар, 09:00–10:30 … Её переносим в `src/lib/pairs.ts`, а seed импортирует оттуда. В сетке колонки Пн–Пт; колонка «Сб» появляется, только если в субботу есть занятия. Занятия не по сетке пар идут списком «Вне сетки» под таблицей.
- Посещаемость: `present`, `absent`, `late`, `excused` → в UI «+», «н», «оп», «у» (цвета по `design-direction.md`: «н» и «оп» — цвет пропуска, «у» — вторичный текст). Оценка текущая — `kind='current'`, 2–5, плашки цветов оценок.
- Списки на 25 строк; фильтры, неделя, курс и вкладка хранятся в URL, пустые параметры в URL не пишутся.
- UI-тексты по-русски, цвета только токенами. Формы делаются по образцу `login-form.tsx` и диалогов волны 2 (`FormDialog`, общий `SelectField` из Task 1). Ошибки БД показываются `Alert` в форме, успех — toast.
- Перед кодом Next прочитать нужные разделы `node_modules/next/dist/docs/` (Server Actions, `revalidatePath` при `cacheComponents`, `searchParams` как Promise внутри `<Suspense>`, клиентские компоненты).
- shadcn-компоненты добавлять `bunx shadcn@latest add <имя>`, без `--overwrite`. Файлы `spinner`, `sidebar`, `sheet`, `use-mobile` не перезаписывать.
- e2e: `bun run e2e` (production build + `smartuni_test`, ≈5 мин). **Субагенты никогда не запускают `next dev`/`next start` вручную** и не запускают `bun run test` одновременно с e2e. Коммитить конкретные файлы (`git add <пути>`), **никогда `git commit -a`**: `docs/handoffs/` в коммит задачи не попадает.
- Исполнение: subagent-driven; локальный коммит после каждой задачи; push и merge — только по согласию пользователя.

## Review Focus

1. Преподаватель отправляет action журнала с чужим `courseId`, `lessonId` или со студентом не из группы: отказ БД (`SU_NOT_COURSE_TEACHER` / `SU_NOT_ENROLLED`), ячейка не меняется. Тесты в Task 7 через `appPool`.
2. Студент закрыл вкладку посреди теста или сидит на странице после дедлайна. Повторное открытие показывает результат (попытка закрыта и оценена), ответ после дедлайна отклоняет БД. Таймер считается от `deadline_at` из БД, а не от часов браузера: перезагрузка страницы не продлевает время. Тесты в Task 11 и e2e.
3. Админ переносит занятие на соседнюю пару или в ту же пару другой аудитории. Само с собой занятие не конфликтует; конфликт с занятием преподавателя, аудитории или группы показывает текст БД под формой, введённое не пропадает. Удаление занятия с отметками запрещено БД, а не молча стирает посещаемость. Тесты в Task 3 и Task 4.
4. Неделя без занятий, преподаватель без курсов, тест без вопросов, курс без студентов дают `EmptyState` с понятным следующим шагом, а не пустую таблицу или 500. Неделя `?week=мусор` даёт текущую неделю. Тесты queries и e2e в задачах.
5. Повторная запись той же ячейки (то же значение) не плодит историю и уведомления о низком балле; правка только комментария не шлёт уведомление «низкий средний балл». Тесты в Task 2.

---

### Task 1: Общие помощники форм и действий (перенос M6, M10, M16 из волны 2)

**Files:**
- Create: `src/components/common/select-field.tsx` (один на весь проект), `src/lib/form-fields.ts`, `src/server/role-action.ts`, `src/lib/sort.ts` (если `byRu` ещё не в общем модуле), `tests/server/control-forms.test.ts`
- Modify: все места со старыми `SelectField` (две версии и три inline-копии: найти `grep -rn "SelectField\|<Select" src/app`), все `schemas.ts` в `src/server/*` (общие zod-помощники, один `deleteSchema`), `src/server/admin-action.ts` (тонкая обёртка над `roleAction`), `CONTROL_FORMS`/`STUDENT_STATUSES` → `src/server/catalog/constants.ts`, `src/server/students/constants.ts`, `periodLabel` → `src/lib/periods.ts`, clamp страницы в списках → одна функция.

**Interfaces — Produces:**
- `SelectField({ id, name, label, options: {value: string; label: string}[], defaultValue?, error?, placeholder?, disabled? })`
- `form-fields.ts`: `blankToUndefined`, `optionalId`, `requiredId(message)` (с `.max(INT4_MAX)`), `text(max)`, `deleteSchema`
- `roleAction<S>(role: RoleCode, opts)` с тем же контрактом, что сейчас у `adminAction` (operation, unique, revalidate, success; `run(actor, data)` получает `Actor` с ролью из сессии). Плюс `adminAction = (opts) => roleAction("admin", opts)`, `teacherAction`, `studentAction`.
- `clampPage(page: number, total: number, pageSize: number): number`

- [x] **Step 1:** Тесты: `tests/server/control-forms.test.ts` — `CONTROL_FORMS equals the values of CHECK curriculum_subjects_control_form_check` (прочитать CHECK из `pg_constraint`); `tests/server/form-fields.test.ts` — `requiredId rejects 0, negative, > INT4_MAX and blank`, `optionalId maps blank to undefined`; `clampPage` — `page beyond last → last`, `0 → 1`, `total 0 → 1`.
- [x] **Step 2:** Запустить и убедиться, что они падают. Затем реализовать и перевести все вхождения. Клиентские модули не импортируют zod: проверка `grep -rln "from \"zod\"" src/app src/components` выводит только файлы с `"use server"` или серверные модули.
- [x] **Step 3:** Разобраться с предупреждением Base UI «uncontrolled Select default value» (в консоли e2e или при рендере диалога) и устранить его в общем `SelectField`. Если оно не воспроизводится, записать это в отчёт.
- [x] **Step 4:** `bun run typecheck && bun run lint && bun run test` чистые; `bun run e2e` зелёный (поведение админки не менялось).
- [x] **Step 5:** Commit `refactor: shared SelectField, form-field helpers, roleAction (wave 2 carry-over)`.

### Task 2: Мелкие правки админки (перенос M5, M7, M12, M14 из волны 2)

**Files:** Modify: `src/app/(app)/admin/students/[id]/status-dialog.tsx`, `transfer-dialog.tsx`, `src/app/(app)/admin/assignments/*` (диалог замены преподавателя), выбор специальности в `structure/group-dialog.tsx`, `src/server/students/queries.ts` (ключ долгов, история перевода), `src/components/common/filter-bar.tsx`; тесты рядом с существующими (`tests/server/students.test.ts`, e2e при необходимости).

- [x] **Step 1:** Тесты: `status dialog does not offer the current status` / `service rejects status equal to current` (сообщение «Статус не изменился» под полем, без записи в историю); то же для «преподаватель не изменился» в назначениях; `debts keyed by courseId:reason` (два долга одного курса — две строки без дублей ключа React); `transfer history uses old_value/new_value` (без разбора `' > '`); `FilterBar ignores a URL value that is not in options` (показывает «Все»).
- [x] **Step 2:** Реализовать. Выбор специальности показывает `код · название`.
- [x] **Step 3:** typecheck/lint/test чистые; `bun run e2e` зелёный.
- [x] **Step 4:** Commit `fix(admin): no-op status/teacher changes, specialty labels, debt keys, filter values`.

### Task 3: Миграция 0012 — правила расписания и журнала в БД

**Files:** Create: `prisma/migrations/0012_wave3_schedule_journal/migration.sql`, `tests/db/wave3-guards.test.ts`. Modify: `prisma/schema.prisma` (новый частичный уникальный индекс), при необходимости `prisma/seed.ts` и `scripts/seed-load.ts` (если нарушают новый индекс).

**Interfaces — Produces (SQL):**
- `schedule_write_guard()` + `trg_schedule_write_guard` (BEFORE INSERT OR UPDATE OR DELETE ON schedule, `WHEN (current_user <> 'su_owner')`):
  - INSERT и DELETE делает только администратор (`fn_require_admin()`);
  - UPDATE: администратор меняет что угодно; преподаватель курса (`fn_teacher_can_grade(actor, OLD.course_id)`) меняет только `topic`, а любое другое поле → `SU_FORBIDDEN: преподаватель может менять только тему занятия`;
  - DELETE занятия, у которого есть `attendance` или `grades` → `SU_FORBIDDEN: у занятия есть отметки посещаемости или оценки — удалить его нельзя, перенесите его`.
  
  Существующий `trg_lesson_course_locked` не трогаем.
- `trg_audit_attendance` (AFTER INSERT OR UPDATE OR DELETE ON attendance → существующая `audit_row()`) — история ячейки журнала по посещаемости.
- `trg_low_gpa_notify` пересоздать как `AFTER INSERT OR UPDATE OF value ON grades` + `WHEN`-условие на изменение значения для UPDATE (два триггера `…_ins` / `…_upd`, если иначе нельзя). Функцию `low_gpa_notify()` не менять.
- `grade_history_row()`: UPDATE, у которого не изменились ни `value`, ни `comment`, историю не пишет (`CREATE OR REPLACE`, остальное как было).
- Уникальность текущей оценки за занятие: `CREATE UNIQUE INDEX grades_lesson_current_unique ON grades (lesson_id, student_id) WHERE kind = 'current' AND lesson_id IS NOT NULL` + `@@unique(..., map:, where: raw(...))` в схеме. Перед этим проверить дубли в демо-seed и нагрузочном seed. Если они есть, исправить seed, а не убирать индекс.

- [x] **Step 1:** Тесты (`appPool`, акторы из `tests/db/factory.ts`): `admin inserts and deletes a lesson`; `teacher cannot insert a lesson` → SU_FORBIDDEN; `teacher of the course updates topic`; `teacher cannot move own lesson (starts_at)` → SU_FORBIDDEN; `teacher of another course cannot update topic` → SU_FORBIDDEN; `lesson with attendance cannot be deleted`; `lesson without marks is deleted`; `attendance insert/update/delete writes audit_log rows`; `comment-only update sends no low_gpa notification`; `same-value update writes no grade_history row`; `second current grade for the same lesson and student violates grades_lesson_current_unique`; `seed has no duplicate current grades per lesson` (через `tests/db/seed.test.ts`).
- [x] **Step 2:** FAIL → миграция → `bun run db:test:reset` (или как требует `tests/db/setup.ts`) → PASS. Применить к dev-БД `bun run db:migrate`. `migrate diff` пуст на обеих БД.
- [x] **Step 3:** Весь `bun run test` зелёный (старые тесты расписания и оценок могли писать занятия не админом — привести их акторов в соответствие с правилом, а не ослаблять правило).
- [x] **Step 4:** Commit `feat(db): schedule write guard, attendance audit, quieter grade triggers (0012)`.

### Task 4: Расписание — сервер и недельная сетка

**Files:** Create: `src/lib/pairs.ts`, `src/lib/week.ts`, `src/server/schedule/{schemas,queries,service,actions}.ts`, `tests/server/schedule.test.ts`, `tests/lib/week.test.ts`. Modify: `src/server/seed-data.ts`, `prisma/seed.ts` (импорт `PAIRS` из `src/lib/pairs.ts`).

**Interfaces — Produces:**
- `src/lib/pairs.ts`: `PAIRS: readonly [string, string][]`, `pairOf(startsAt: Date): number | null` (по местному времени `APP_TIMEZONE`, null — вне сетки), `pairRange(date: string, pair: number): { startsAt: Date; endsAt: Date }`.
- `src/lib/week.ts`: `parseWeek(param: string | undefined, now?: Date): string` (понедельник `YYYY-MM-DD`; мусор → текущая неделя), `weekDays(monday: string): string[]` (Пн–Сб), `shiftWeek(monday: string, delta: number): string`, `weekLabel(monday: string): string` («8–14 декабря 2026»).
- `queries.ts`:
  - `type ScheduleView = "group" | "teacher" | "room"`;
  - `type WeekLesson = { lessonId; courseId; startsAt: Date; endsAt: Date; day: string; pair: number | null; subject; groupId; groupName; teacherId; teacherName; classroomId; classroomName; topic: string | null }`;
  - `getWeek(p: { view: ScheduleView; id: number; week: string }): Promise<WeekLesson[]>` (по `v_schedule_full` + `topic`; границы недели в `APP_TIMEZONE`);
  - `listScheduleTargets(): Promise<{ groups; teachers; rooms }>` (опции для переключателя);
  - `listCoursesForLesson(periodId?)` (назначения текущего семестра: «Дисциплина · группа · преподаватель»);
  - `getWeekConflicts(week)` (`fn_schedule_conflicts` за неделю).
- `service.ts`: `createLesson(actor, { courseId, classroomId, date, pair, topic? })`, `updateLesson(actor, { lessonId, classroomId, date, pair, topic? })`, `deleteLesson(actor, lessonId)`.
- `actions.ts`: `createLessonAction`, `updateLessonAction`, `deleteLessonAction` через `adminAction`; `revalidate: ["/admin/schedule", "/teacher/schedule", "/student/schedule"]`. Коды `SU_SCHEDULE_*` показываются общим Alert с текстом БД.

- [x] **Step 1:** Тесты: `parseWeek` (`garbage → current Monday`, `Wednesday → its Monday`, граница недели в Алматы: воскресенье 23:30 местного — ещё та же неделя); `pairOf(09:00 local) → 0`, `pairOf(08:00) → null`; `getWeek by group returns only that group's lessons inside the week`, тот же тест для teacher и room; `createLesson conflicting with a teacher's lesson → SU_SCHEDULE_TEACHER_BUSY`, `room busy`, `group busy`; `moving a lesson to the next pair does not conflict with itself`; `deleteLesson with attendance → refused`; `teacher actor cannot createLesson` (DB guard).
- [x] **Step 2:** FAIL → реализация → PASS; typecheck/lint.
- [x] **Step 3:** Commit `feat(schedule): week queries, pair grid and lesson write actions`.

### Task 5: Расписание администратора — эталон сетки и переключатель (F05)

**Files:** Create: `src/components/schedule/week-grid.tsx` (Server Component: таблица пар × дней; карточка занятия — дисциплина, группа/преподаватель/аудитория в зависимости от `view`, время; текущий день выделен `accent`; на 390 px — список по дням вместо таблицы), `src/components/schedule/week-nav.tsx` (← неделя → «Сегодня», ссылки `?week=`), `src/app/(app)/admin/schedule/{page.tsx,schedule-switcher.tsx,lesson-dialog.tsx,lesson-actions.tsx}`, `e2e/admin-schedule.spec.ts`. Modify: `nav-config.tsx` (убрать `soon` у «Расписание» админа).

**Interfaces — Consumes:** Task 4 целиком. **Produces:** `WeekGrid({ lessons, week, view, renderActions? })` и `WeekNav({ week, basePath, params })` — их переиспользуют Task 6 и Task 10.

- [x] **Step 1:** Страница `/admin/schedule?view=group&id=…&week=…`:
  - переключатель вида (вкладки «Группа / Преподаватель / Аудитория») и выбор объекта (`SelectField`), всё в URL;
  - без `id` берётся первая группа;
  - кнопка «Добавить занятие» открывает диалог: курс, аудитория, дата, пара, тема;
  - у карточки занятия есть «Изменить» (перенос: дата, пара, аудитория, тема) и «Удалить» (`ConfirmAction`);
  - если `getWeekConflicts` не пуст, сверху баннер «Найдены пересечения» со списком.
- [x] **Step 2:** e2e `admin-schedule.spec.ts` (smoke из спеки: «админ — создать занятие с конфликтом»):
  - выбрать группу и неделю с занятиями;
  - добавить занятие в слот, где у преподавателя уже есть пара → текст «SU_SCHEDULE_TEACHER_BUSY…» в Alert диалога, введённое сохранилось;
  - выбрать свободный слот → toast, карточка в сетке;
  - перенести на соседнюю пару;
  - удалить;
  - самоочистка в `finally`;
  - `?week=abc` → текущая неделя.
- [x] **Step 3:** typecheck/lint/test; `bun run e2e` зелёный.
- [x] **Step 4:** Commit `feat(admin): schedule week grid with view switcher and lesson dialogs (F05)`.

### Task 6: Расписание преподавателя и студента

**Files:** Create: `src/app/(app)/teacher/schedule/page.tsx`, `src/app/(app)/student/schedule/page.tsx`, `src/server/schedule/my-week.ts` (`getMyWeek(user, week)`: учитель → `teacher_id` по `user_id`; студент → группа по `students.user_id`; нет карточки → `null`), `tests/server/my-week.test.ts`, `e2e/my-schedule.spec.ts`. Modify: `nav-config.tsx` (убрать `soon` у «Моё расписание» и «Расписание» студента).

- [x] **Step 1:** Тесты: `teacher sees only own lessons`, `student sees own group's lessons`, `archived student sees no lessons` (или EmptyState-причину), `user without card → null`.
- [x] **Step 2:** Страницы на `WeekGrid` + `WeekNav`, только чтение. Пустая неделя → `EmptyState` «На этой неделе занятий нет» со ссылкой на следующую неделю. Без карточки → `EmptyState`, как на дашборде.
- [x] **Step 3:** e2e: преподаватель `teacher@smartuni.local` и студент `student@smartuni.local` видят на текущей неделе хотя бы одно занятие (демо-seed покрывает текущий семестр) и листают неделю вперёд-назад.
- [x] **Step 4:** Commit `feat(schedule): teacher and student week pages`.

### Task 7: Журнал — сервер

**Files:** Create: `src/server/journal/{schemas,queries,service,actions}.ts`, `tests/server/journal.test.ts`.

**Interfaces — Produces:**
- `listMyCourses(teacherUserId, periodId?)`: `{ courseId, subject, groupName, periodLabel, hours, students, lessons, avg: number | null }[]` (текущий семестр по умолчанию).
- `getCourseRoster(teacherUserId, courseId)`: студенты курса (активная запись) — ФИО, № студбилета, средний (`fn_course_avg`), посещаемость (`fn_attendance_percent`), долги (`v_academic_debts` по курсу). Чужой курс → `null`.
- `getGradebook(teacherUserId, courseId)`: `{ course, lessons: {lessonId, startsAt, topic}[] (прошедшие и сегодняшние, по возрастанию), students: {studentId, fullName, avg, attendancePercent, debt: boolean, final: number | null}[], cells: Record<`${studentId}:${lessonId}`, { attendance: AttendanceStatus | null; grade: number | null; comment: string | null }> }` или `null`.
- `saveCell(actor, { courseId, lessonId, studentId, attendance: AttendanceStatus | "none", grade: 2|3|4|5 | null, comment })`: одна `withActor`-транзакция; upsert/удаление `attendance` и текущей оценки `kind='current'` за занятие (по `grades_lesson_current_unique`); если ничего не поменялось, ничего не пишется.
- `getCellHistory(teacherUserId, { courseId, lessonId, studentId })`: объединённый список (время, кто, «оценка 3 → 4», «посещаемость: н → оп», комментарий) из `grade_history` и `audit_log` (attendance).
- `setLessonTopic(actor, { lessonId, topic })`.
- `actions.ts`: `saveCellAction`, `setLessonTopicAction` через `teacherAction`; `revalidate: ["/teacher/gradebook", "/teacher/courses", "/student/grades", "/student"]`.

- [x] **Step 1:** Тесты:
  - `saveCell writes grade and attendance in one transaction`;
  - `saveCell with attendance none deletes the mark`;
  - `same cell saved twice writes no extra history`;
  - `teacher of another course → SU_NOT_COURSE_TEACHER, nothing written`;
  - `student not enrolled → SU_NOT_ENROLLED`;
  - `lessonId of another course rejected` (сервис сверяет занятие и курс до записи; при подмене — отказ БД);
  - `getGradebook of a foreign course → null`;
  - `history shows grade 3 → 4 and attendance absent → late in time order`;
  - `debt flag follows v_academic_debts`.
- [x] **Step 2:** FAIL → реализация → PASS.
- [x] **Step 3:** Commit `feat(journal): gradebook queries, cell save with history`.

### Task 8: Курсы и журнал преподавателя (UI)

**Files:** Create: `src/app/(app)/teacher/courses/page.tsx`, `src/app/(app)/teacher/courses/[id]/page.tsx` (+ `not-found.tsx`), `src/app/(app)/teacher/gradebook/{page.tsx,gradebook-grid.tsx,cell-dialog.tsx,cell-history.tsx,topic-dialog.tsx}`, `e2e/teacher-gradebook.spec.ts`. Modify: `nav-config.tsx` (убрать `soon` у «Курсы и студенты», «Журнал»), ссылки с дашборда преподавателя.

- [x] **Step 1:** `/teacher/courses` — таблица курсов (дисциплина, группа, студентов, занятий, средний), ссылки «Журнал» и «Студенты». `/teacher/courses/[id]` — ростер с бейджем «долг».
- [x] **Step 2:** `/teacher/gradebook?course=…`:
  - выбор курса (без курса — первый);
  - липкая первая колонка с ФИО, колонки занятий (дата, тема по клику);
  - справа «Средний», «Посещ.», «Итог»;
  - ячейка — кнопка с плашкой оценки и меткой посещаемости. Клик открывает диалог: посещаемость (RadioGroup: «Был», «Нет (н)», «Опоздал (оп)», «Уважит. (у)», «Не отмечено»), оценка (2–5 или «—»), комментарий, вкладка «История»;
  - строки должников подсвечены;
  - клавиатура: ячейки — кнопки в порядке Tab, у каждой `aria-label` «Иванов И. И., 3 декабря: оценка 4, был».
  
  На 390 px таблица прокручивается горизонтально с закреплённой колонкой ФИО.
- [x] **Step 3:** e2e (smoke спеки «препод — оценка в журнале»): преподаватель открывает журнал демо-курса, ставит в пустую ячейку «4» и «оп» → toast, ячейка показывает 4/оп, средний студента пересчитан; вкладка «История» показывает запись; самоочистка (вернуть «Не отмечено» и «—»).
- [x] **Step 4:** typecheck/lint/test; `bun run e2e` зелёный.
- [x] **Step 5:** Commit `feat(teacher): courses, roster and gradebook grid with cell history`.

### Task 9: Тесты и экзамены — сервер преподавателя

**Files:** Create: `src/server/exams/{schemas,queries,service,actions}.ts`, `tests/server/exams-teacher.test.ts`.

**Interfaces — Produces:**
- `listMyExams(teacherUserId)`: `{ examId, courseId, subject, groupName, kind, title, status: "draft" | "published", opensAt, closesAt, questions, attempts, avgScore: number | null }[]`.
- `getExamForEdit(teacherUserId, examId)`: экзамен + вопросы по `position` + ответы по `position` + `hasAttempts: boolean`; чужой → `null`.
- `saveExam(actor, { examId?, courseId, kind, title, description?, opensAt?, closesAt?, durationMin, maxAttempts?, passPercent })` (create/update; `created_by` = актор). zod: `closesAt > opensAt`, `durationMin` 1–300, `passPercent` 1–100, `maxAttempts` пусто или 1–10.
- `saveQuestion(actor, { examId, questionId?, text, type, points, answers: { text, isCorrect }[] })`: в одной транзакции перезаписывает ответы вопроса. Ответы приходят как повторяющиеся поля формы `answers.N.text` / `answers.N.isCorrect`, парсинг в schemas. zod: 2–8 ответов, у `single` ровно один верный, у `multiple` хотя бы один.
- `deleteQuestion(actor, questionId)`, `moveQuestion(actor, questionId, "up" | "down")`, `deleteExam(actor, examId)`, `publishExam(actor, examId)` / `unpublishExam(actor, examId)` (снять публикацию можно, только пока нет попыток — сервис проверяет, БД guard уже есть).
- `getExamResults(teacherUserId, examId)`: строки по студентам курса — лучший результат, число попыток, сдал/нет, статус последней попытки; сводка из `v_exam_results_summary`.
- `actions.ts` через `teacherAction`, `revalidate: ["/teacher/exams", "/student/exams"]`.

- [x] **Step 1:** Тесты:
  - `teacher creates exam for own course`;
  - `teacher cannot create exam for another course` → SU_NOT_COURSE_TEACHER;
  - `saveQuestion replaces answers atomically`;
  - `single with two correct answers rejected by zod` (fieldErrors);
  - `publish without questions → SU_FORBIDDEN (DB text)`;
  - `edit question after first attempt → SU_FORBIDDEN`;
  - `moveQuestion swaps positions`;
  - `results list every enrolled student, best attempt wins`.
- [x] **Step 2:** FAIL → реализация → PASS.
- [x] **Step 3:** Commit `feat(exams): teacher exam builder service`.

### Task 10: Тесты и экзамены — страницы преподавателя

**Files:** Create: `src/app/(app)/teacher/exams/page.tsx`, `exam-dialog.tsx`, `src/app/(app)/teacher/exams/[id]/{page.tsx,question-editor.tsx,question-card.tsx,publish-bar.tsx,results-tab.tsx,not-found.tsx}`, `e2e/teacher-exams.spec.ts`. Modify: `nav-config.tsx` (убрать `soon` у «Тесты и экзамены» преподавателя).

- [x] **Step 1:** Список, сгруппированный по курсам: бейдж «Черновик / Опубликован», вид «Тест / Экзамен», окно, попытки. Кнопка «Создать тест» открывает диалог `saveExam` и после создания ведёт в конструктор.
- [x] **Step 2:** Конструктор `/teacher/exams/[id]?tab=questions|results`:
  - карточки вопросов: текст, тип, баллы, ответы с отметкой верного; кнопки «Изменить», «↑», «↓», «Удалить»;
  - редактор вопроса — клиентский компонент со списком ответов: добавить и удалить ответ, у `single` переключатель радио, у `multiple` чекбоксы;
  - если `hasAttempts`, редактирование выключено с пояснением «По тесту уже есть попытки — вопросы менять нельзя»;
  - панель публикации: «Опубликовать» (ошибка БД показывается в Alert) и «Снять с публикации»;
  - вкладка «Результаты»: таблица по студентам и сводка.
- [x] **Step 3:** e2e: создать тест в демо-курсе преподавателя → добавить вопрос `single` с 3 ответами → «Опубликовать» → бейдж «Опубликован»; попытка опубликовать пустой тест показывает текст БД; удалить созданный тест (нет попыток) в `finally`.
- [x] **Step 4:** typecheck/lint/test; `bun run e2e` зелёный.
- [x] **Step 5:** Commit `feat(teacher): exam list, builder and results`.

### Task 11: Прохождение теста студентом и история попыток (F07)

**Files:** Create: `src/server/exams/student.ts` (queries + service), `src/server/exams/student-actions.ts`, `tests/server/exams-student.test.ts`, `src/app/(app)/student/exams/page.tsx`, `src/app/(app)/student/exams/attempt/[id]/{page.tsx,attempt-form.tsx,timer.tsx,not-found.tsx}`, `src/app/(app)/student/attempts/page.tsx`, `e2e/student-exam.spec.ts`. Modify: `nav-config.tsx` (убрать `soon` у «Экзамены», «История попыток» студента).

**Interfaces — Produces:**
- `listMyExams(studentUserId)`: `{ available, upcoming, done }` — опубликованные экзамены курсов студента. У каждого: курс, вид, окно, длительность, попытки «использовано / максимум», лучший результат, `canStart`, `inProgressResultId`.
- `startExam(actor, examId) → resultId` (`CALL`/`SELECT sp_start_exam`; повторный старт возвращает ту же незавершённую попытку).
- `getAttempt(studentUserId, resultId)`: чужая → `null`. Если `in_progress` и `deadline_at < now()`, сначала закрывает попытку (`sp_finish_attempt` под актором студента) и возвращает её уже закрытой. Возвращает: вопросы без `is_correct`, выбранные ответы, `deadlineAt`, `status`, `scorePercent`, `passed`.
- `saveAnswer(actor, { resultId, questionId, answerIds: number[] })`: заменяет выбор по вопросу; после дедлайна БД отвечает `SU_EXAM_CLOSED`, а UI показывает «Время вышло» и переводит на результат.
- `finishAttempt(actor, resultId)`.
- `listMyAttempts(studentUserId)` (F07): экзамен, курс, № попытки, начало, конец, статус (бейдж «Идёт / Завершена / Время вышло»), результат %, «Сдано / Не сдано».

- [x] **Step 1:** Тесты:
  - `start returns attempt with deadline`;
  - `second start resumes`;
  - `attempt limit → SU_EXAM_ATTEMPTS_EXCEEDED`;
  - `getAttempt hides is_correct`;
  - `foreign attempt → null`;
  - `saveAnswer replaces selection`;
  - `saveAnswer after deadline → SU_EXAM_CLOSED` (дедлайн сдвинуть owner-ом);
  - `getAttempt after deadline closes and scores (status expired, score not null)`;
  - `finish writes final grade for kind=exam`;
  - `listMyAttempts newest first`.
- [x] **Step 2:** Страница попытки:
  - вопросы одним списком; `single` — RadioGroup, `multiple` — чекбоксы;
  - каждое изменение сохраняется действием, видна метка «Сохранено»;
  - таймер — клиентский компонент от `deadlineAt` с сервера, с `aria-live="polite"` раз в минуту и за 1 минуту до конца;
  - на нуле отправляет `finishAttempt` и показывает результат;
  - «Завершить» спрашивает подтверждение, если есть вопросы без ответа;
  - после завершения: результат %, «Сдано / Не сдано», ссылка «История попыток».
- [x] **Step 3:** e2e (smoke спеки «студент — сдать экзамен»): студент открывает «Экзамены», начинает доступный демо-тест, отвечает, перезагружает страницу (ответы на месте, таймер не сброшен), завершает → результат; «История попыток» показывает строку. Если демо-seed не даёт студенту доступный тест с запасом попыток, добавить такой в seed (это тоже часть задачи, `tests/db/seed.test.ts` обновить).
- [x] **Step 4:** typecheck/lint/test; `bun run e2e` зелёный.
- [x] **Step 5:** Commit `feat(student): take exams with server-side timer, attempt history (F07)`.

### Task 12: Оценки студента и кабинет (F06)

**Files:** Create: `src/server/student-grades.ts`, `tests/server/student-grades.test.ts`, `src/app/(app)/student/grades/page.tsx`, `e2e/student-grades.spec.ts`. Modify: `src/server/dashboards.ts` (`getStudentDashboard`: ближайшие занятия сегодня и завтра, ближайшие экзамены), `src/app/(app)/student/page.tsx`, `nav-config.tsx` (убрать `soon` у «Оценки и посещаемость»). Дашборд преподавателя не трогаем: ссылки на него добавляет Task 8.

**Interfaces — Produces:**
- `getMyGrades(studentUserId, periodId?)`: по курсам — дисциплина, преподаватель, оценки (дата, вид, значение, комментарий), средний, посещаемость %, пропуски «н/оп/у», итоговая, долг с причинами; селектор семестра.

- [x] **Step 1:** Тесты: `grades grouped by course, newest first`, `excused not in attendance denominator` (сверка с `fn_attendance_percent`), `archived or unlinked student → null`, `dashboard lists today's lessons and open exams`.
- [x] **Step 2:** `/student/grades` — карточка на курс с плашками оценок и метками посещаемости, бейдж «долг». Кабинет (F06): к существующим `StatCard` добавить блоки «Сегодня» (пары с временем и аудиторией) и «Ближайшие тесты» (с кнопкой «Перейти»), пустые состояния.
- [x] **Step 3:** e2e: студент видит на `/student/grades` хотя бы один курс с оценками; на кабинете есть блоки «Сегодня» и «Ближайшие тесты» (или их пустые состояния).
- [x] **Step 4:** Commit `feat(student): grades and attendance page, richer cabinet (F06)`.

### Task 13: Закрытие волны 3

**Files:** Modify: `docs/tasks/README.md` (F05–F07 — «сделано исполнителем в волне 3 (дата)»), `nav-config.tsx` (у волны 3 нет `soon`, у волны 4 — «Пользователи», «Отчёты», «Журнал входов и действий», уведомления — остаются), этот план (статус «ЗАВЕРШЁН», раздел «Перенесено из волны 3»).

- [x] **Step 1:** Полный прогон: `bun run typecheck && bun run lint && bun run test`, затем отдельно `bun run e2e`, затем `bun run build`. `migrate diff` пуст на обеих БД.
- [x] **Step 2:** Скриншоты для пользователя (светлая и тёмная тема, 1440 и 390 px): расписание админа, журнал, конструктор теста, прохождение теста, оценки студента, кабинет студента. Сохранить в scratchpad и показать пользователю простыми словами, что теперь можно делать.
- [x] **Step 3:** Commit `docs: close wave 3`.

**Гейт G3:** пользователь смотрит расписание, журнал и экзамены. Волна 3 закрыта.

## Перенесено из волны 3 (финальное ревью ветки, 2026-12-10)

**Закрыто волной исправлений финального ревью:**
- I1: вопросы и ответы опубликованного теста заморожены в БД (`0015`, ветка в `exam_author_check`): снять с публикации → изменить → опубликовать (ключ проверяется заново); в конструкторе вопросы только для чтения с подсказкой.
- T8-m1: форма ячейки журнала пересоздаётся для каждой ячейки (`key` у `Tabs` в `cell-dialog.tsx`).
- T11-m5: уведомление «Время вышло» показывается один раз.
- M1: `exam-format.ts` → `src/lib/`, бейджи теста и попытки → `src/components/exams/`; студенческие страницы не импортируют из папки преподавателя.
- M11: `publishExam` ставит `published_at = now()` часами БД, а не сервера приложения.
- Уже решены кодом: T4-m2, T7-m5, T9-m2 (P2025 → «Запись не найдена…»), T7-m1, T1-m2, T6-m1, T5-m5, T11 Important #1.

**Волна 4:**
- T11-m3/m4: сбой сети оставляет форму попытки заблокированной — try/catch вокруг actions, «Завершить» доступна после ошибки, повтор автозавершения.
- T11-m1: `plural` в клиентский модуль (сейчас из серверного `format.ts`).
- T11-m8, T8, T10: пагинация по 25 строк — тесты студента и преподавателя, курсы, состав курса, результаты.
- T5-m1: баннер конфликтов глобальный и пишет «занятие № N» — предмет, группа, время и только по текущему виду.
- T5-m2: `renderActions` рендерится дважды; T5-m3: висячий `aria-controls`.
- T10-m1: шире диалог вопроса; T10-m2: `aria-label` у `Card` без роли; T10-m3: мелькание not-found после удаления теста; T10-m4: подсказка у неактивной «Снять с публикации».
- T12-m2: кабинет студента не проверяет архивность (страница оценок проверяет).
- T2-m1/m2: тест исключения текущего преподавателя при замене; подсказка у пустого выбора.
- M2: один `formatPercent` в `src/lib/format.ts` (NBSP перед %) вместо шести способов.
- M3: один `DEBT_REASON_LABELS` по типу `DebtReason` для кабинета, состава курса и карточки админа.
- M4: общие `MONTHS_GENITIVE`/`weekdayIndex`, `personName()`, `dayBounds()`.
- M8: `roleAction` возвращает значение `run` или принимает `revalidate` от данных (без замыканий и чтения FormData до zod).
- M9: «Тесты и экзамены» в меню и заголовке студента; исправить комментарий в `teacher/exams/page.tsx`.
- M10: sr-only слова для «н/оп/у» на странице оценок (`ATTENDANCE_WORDS` → `journal/constants.ts`).
- M13: подтверждение «Начать» для экзамена или теста с лимитом попыток.
- M7: при введении кеша — одна карта revalidate на домен (сейчас безвредно).

**Волна 5:**
- T3-m1: FK `attendance_lesson_id_fkey` → `ON DELETE RESTRICT` (правило «занятие с отметками не удалить» станет структурным).
- T3-m3: тесты su_admin и обхода владельцем, точные сообщения; T3-m4: шум предупреждений Vite.
- T7-m6: одновременное первое сохранение ячейки даёт «Такая запись уже есть».
- M5: одна функция `fn_current_period_id()` по `settings.timezone` вместо пяти `CURRENT_DATE`.
- M6: лишний вызов `fn_close_expired_attempts()` в кабинете; закрытие просроченных попыток только по студенту.
- M14: индекс по выражению для истории ячейки в `audit_logs` (или `lesson_id` в `grade_history`) — вместе с EXPLAIN.
- T9-m5: SQL сводки результатов дублирует VIEW.
- Тесты: T4-m3 (самопересечение в другой аудитории), T4-m4 (`listCoursesForLesson()` без аргумента), T7-m4 (зависимость от порядка), T9-m1 (абсолютное смещение datetime), T9-m4 (`moveQuestion` после попытки), T11-m6/m7 (слабый `.rejects.toThrow()`, чужой курс), T12-m3 (тест по настенным часам), T2-m3 (восстановление в finally).
- M12: e2e номер попытки «2» ломается при повторе (`retries: 1`); семестр seed зашит до 2026-12-31 — выводить из сегодняшней даты.
- Комментарии: T1-m1 (предупреждение о `key` в `SelectField`), T3-m2 (docstring помощника), T9-m3 (асимметрия блокировок), T4-m5 (утверждение про DST); T3-m5 (устаревший заголовок 0012) оставлен намеренно.

**Приняты как есть:** T1-m3/m4 (`text()` с сообщениями по умолчанию, `clampPage` в `search-params.ts`); приведение типа `NO_SCHEDULE` в T6; хрупкие локаторы e2e T6/T8; T8-m3/m4/m5 (двойная проверка владения курсом, `FormDialog` на колонку, одинаковые подписи при одинаковых коротких ФИО); T10-m5/m6 (дополнительные «Параметры» и удаление, поля диалога теста не блокируются после попыток — текст БД); T11-m9 (пустой ответ после дедлайна возвращает ok без записи); T12-m5 (посещаемость без учёта дат зачисления).

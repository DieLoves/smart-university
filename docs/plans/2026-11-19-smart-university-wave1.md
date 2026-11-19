# Smart University — Волна 1: фундамент (БД, SQL-слой, авторизация, оболочка) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** рабочий фундамент проекта: Next.js-приложение, PostgreSQL со всеми таблицами и SQL-слоем
(триггеры, функции, VIEW, индексы, роли СУБД), seed и нагрузочный seed, авторизация трёх ролей и
оболочка UI с эталонной страницей входа. Плюс выбранное по рефам визуальное направление и первое задание F01.

**Architecture:** бизнес-правила живут в PostgreSQL (подход A спеки). Prisma описывает таблицы и CRUD,
SQL-слой пишется вручную в миграциях Prisma. Каждая запись из приложения идёт через `withActor()`,
который в транзакции передаёт в БД `app.user_id`; триггеры по нему пишут аудит и проверяют права.

**Tech Stack:** Next.js 16 (App Router, Server Actions), React 19, TypeScript, Tailwind CSS 4, shadcn/ui,
Prisma 7.10.x + `@prisma/adapter-pg`, PostgreSQL 17 (Docker), zod 4, `@node-rs/argon2`, Vitest, Playwright, Bun.

**Spec:** `docs/specs/smart-university.md`

## Global Constraints

- Язык интерфейса и текстов ошибок — русский; идентификаторы кода и БД — английский, таблицы snake_case (`@@map`/`@map`).
- Ровно три роли: `admin`, `teacher`, `student` (`RoleCode = 'admin' | 'teacher' | 'student'`). Самостоятельная регистрация — только `student`/`teacher`.
- Статусы пользователя: `pending | active | blocked`. Вход разрешён только `active`.
- Шкала оценок 2–5 (`CHECK value BETWEEN 2 AND 5`). Порог среднего балла для уведомления — `settings.gpa_threshold = 3.0`.
- Задолженность: средний по курсу < 3,0, или посещаемость курса < 50 %, или экзамен (`kind='exam'`) не сдан/провален после `closes_at`.
- Посещаемость: `present` и `late` — присутствовал; `excused` не входит в знаменатель; `absent` — пропуск.
- Ключи — `Int` autoincrement (так проще передавать `app.user_id`).
- Время — `timestamptz`; отображение в `APP_TIMEZONE` (по умолчанию `Asia/Almaty`, моё решение).
- Нарушение бизнес-правила в БД: `RAISE EXCEPTION '<CODE>: <русский текст>'`. Коды: `SU_NO_ACTOR`, `SU_FORBIDDEN`, `SU_NOT_ENROLLED`, `SU_NOT_COURSE_TEACHER`, `SU_SCHEDULE_TEACHER_BUSY`, `SU_SCHEDULE_ROOM_BUSY`, `SU_SCHEDULE_GROUP_BUSY`, `SU_EXAM_NOT_OPEN`, `SU_EXAM_ATTEMPTS_EXCEEDED`, `SU_EXAM_CLOSED`, `SU_SAME_GROUP`.
- Доверенные для `app.user_id` подключения: `session_user IN ('su_app','su_owner')`. В SECURITY DEFINER-функциях использовать `session_user`, не `current_user`.
- Пароли: argon2id; сессия 7 дней, в cookie — случайный токен, в БД — только его SHA-256; токен сброса пароля живёт 30 минут, одноразовый.
- PostgreSQL слушает `127.0.0.1:5433` (порт 5432 на машине занят другими проектами).
- Демо-аккаунты: `admin@smartuni.local`, `teacher@smartuni.local`, `student@smartuni.local`, пароль `demo12345` (ненастоящий, по ТЗ §8).
- Минимум seed по ТЗ: ≥50 студентов, ≥10 преподавателей, ≥5 факультетов, ≥5 групп, ≥10 дисциплин. Нагрузочный seed: ≥5000 студентов.
- Исполнение (решение пользователя 2026-11-19): **subagent-driven**, для каждой задачи выбирается подходящий агент и при необходимости скилл superpowers (например, test-driven-development, systematic-debugging).
- Коммиты: локальный коммит после каждой задачи **разрешён**; push — никогда без явной просьбы.

## Review Focus

1. Студент закрыл вкладку посреди экзамена: после дедлайна попытка должна закрыться и получить балл при следующем чтении (Task 7, тест `closes expired attempt and scores it`).
2. Студента перевели в другую группу: старый преподаватель больше не может ставить ему оценки (Task 8, тест `transfer drops old enrollments → grade rejected`).
3. Перенос занятия на соседний слот: занятие не конфликтует само с собой, а «встык» (10:30–10:30) — не конфликт (Task 6).
4. Вход с e-mail в другом регистре и с пробелами — тот же пользователь; при блокировке все его сессии гаснут сразу (Task 12).
5. Архивный студент пропадает из рейтинга, топ-10, задолженностей и автозаписи, а после восстановления возвращается (Task 9).

---

## Карта файлов

```
docker-compose.yml, .env.example, prisma.config.ts, vitest.config.ts, playwright.config.ts
db/docker-init/01-test-db.sql          — создаёт smartuni_test
db/admin/01_roles.sql                   — роли кластера (su_app, su_admin, su_teacher, su_reader), идемпотентно
db/admin/02_grants.sql                  — права на объекты БД (перезапускается после миграций)
db/admin/03_teacher_logins.sql          — персональные логины t_* для демо
scripts/db-admin.ts                     — прогон db/admin/*.sql с паролями из env (`bun run db:admin`)
prisma/schema.prisma                    — все таблицы
prisma/migrations/NNNN_*/migration.sql  — DDL + ручные CHECK + SQL-слой (по миграции на задачу)
prisma/seed.ts, scripts/seed-load.ts    — демо-данные и нагрузка
src/server/db.ts                        — prisma, withActor
src/server/db-errors.ts                 — разбор SU_* ошибок
src/server/auth/{password,tokens,service,session,actions}.ts
src/app/(auth)/login, register, forgot-password, reset-password/[token]
src/app/(app)/layout.tsx, admin|teacher|student/{layout,page}.tsx
src/components/shell/*, src/components/common/{page-header,stat-card,empty-state,task-stub}.tsx
tests/db/{setup,client,factory}.ts, tests/db/*.test.ts, tests/auth/*.test.ts, e2e/*.spec.ts
docs/tasks/F01-register-forgot.md
```

---

### Task 1: Рефы и выбор визуального направления (гейт G0)

Задача без кода, идёт параллельно с Task 2–11. Без её итога не начинать Task 13.

- [ ] **Step 1:** Найти 8–10 рефов через MCP inspo и awwwards (если в сессии их нет — веб-поиск): дашборды LMS/университетов, админки уровня Linear/Vercel, shadcn blocks, страницы входа, журналы оценок/табличные интерфейсы, расписание-неделя.
- [ ] **Step 2:** Собрать приватный artifact-мудборд: рефы, сгруппированные в 2–3 направления (например, «спокойный академический», «яркий продуктовый», «строгий монохром»), у каждого — палитра, шрифт, 1 мини-макет экрана журнала.
- [ ] **Step 3:** Пользователь выбирает направление. Записать решение (палитра, шрифты, радиусы, плотность) в `docs/specs/design-direction.md`.

### Task 2: Каркас, Docker и тестовая инфраструктура

**Files:** Create: `package.json` (через `bunx create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-bun`), `docker-compose.yml`, `db/docker-init/01-test-db.sql`, `.env.example`, `.gitignore` (+`.env`), `vitest.config.ts`, `tests/smoke.test.ts`, `components.json` (`bunx shadcn@latest init`).

**Interfaces — Produces:** скрипты `package.json`: `dev`, `build`, `lint`, `typecheck` (`tsc --noEmit`), `test` (vitest), `e2e` (playwright), `db:up` (`docker compose up -d`), `db:migrate`, `db:admin`, `db:seed`, `db:reset`, `db:test:reset`. Env: `DATABASE_URL` (su_app → smartuni), `MIGRATE_DATABASE_URL` (su_owner → smartuni), `TEST_DATABASE_URL`, `TEST_MIGRATE_DATABASE_URL`, `SU_OWNER_PASSWORD`, `SU_APP_PASSWORD`, `SU_ADMIN_PASSWORD`, `SU_TEACHER_PASSWORD`, `SU_READER_PASSWORD`, `APP_URL`, `APP_TIMEZONE`.

- [ ] **Step 1:** Сгенерировать Next-приложение в корне (существующие `docs/`, `.claude/`, `skills-lock.json` сохранить), shadcn init (base color — нейтральный, поменяем в Task 13).
- [ ] **Step 2:** `docker-compose.yml`: `postgres:17`, `POSTGRES_USER=su_owner`, `POSTGRES_DB=smartuni`, порт `127.0.0.1:5433:5432`, volume `pgdata`, монтирование `db/docker-init` в `/docker-entrypoint-initdb.d`; healthcheck `pg_isready`.
- [ ] **Step 3:** Vitest: `environment: 'node'`, `fileParallelism: false`, `include: ['tests/**/*.test.ts']`, alias `@` → `src`. Тест `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`.
- [ ] **Step 4:** Проверка: `bun run db:up && docker compose ps` → healthy; `psql "postgresql://su_owner:…@127.0.0.1:5433/smartuni_test" -c 'select 1'` → 1; `bun run test` → 1 passed; `bun run build` → успех.
- [ ] **Step 5:** Commit `chore: scaffold next app, docker postgres, vitest`.

### Task 3: Схема БД (Prisma), ограничения, роли и права

**Files:** Create: `prisma/schema.prisma`, `prisma.config.ts`, `prisma/migrations/0001_init/migration.sql` (сгенерированный DDL + дописанные CHECK), `db/admin/01_roles.sql`, `db/admin/02_grants.sql`, `scripts/db-admin.ts`, `tests/db/setup.ts` (vitest globalSetup), `tests/db/client.ts`, `tests/db/factory.ts`, `tests/db/schema.test.ts`.

**Таблицы** (модель → таблица; FK очевидны из имён `*_id`):
`Role→roles(code UNIQUE)`, `User→users(email UNIQUE (хранится в нижнем регистре), password_hash, role_id, status, display_name, pending_card_no NULL, created_at, updated_at)`, `Session→sessions(token_hash UNIQUE, user_id, expires_at, ip, user_agent)`, `LoginHistory→login_history(user_id NULL, email_attempted, success, reason, ip, user_agent, created_at)`, `PasswordReset→password_resets(user_id, token_hash UNIQUE, expires_at, used_at)`, `Faculty→faculties(name UNIQUE, code UNIQUE)`, `Specialty→specialties(faculty_id, name, code UNIQUE)`, `Group→groups(specialty_id, name UNIQUE, admission_year)`, `Student→students(user_id UNIQUE NULL, group_id, last_name, first_name, middle_name NULL, birth_date, phone, email, card_no UNIQUE, admission_year, status, archived_at NULL, updated_at)`, `StudentStatusHistory→student_status_history`, `Teacher→teachers(user_id UNIQUE NULL, last_name, first_name, middle_name, phone, email UNIQUE, department, position, db_login UNIQUE NULL)`, `Subject→subjects(name UNIQUE, code UNIQUE, credits, hours)`, `AcademicPeriod→academic_periods(year_start, term, starts_on, ends_on; UNIQUE(year_start, term))`, `Curriculum→curricula(specialty_id, semester_no; UNIQUE)`, `CurriculumSubject→curriculum_subjects(curriculum_id, subject_id, hours, credits, control_form; UNIQUE)`, `TeacherSubject→teacher_subjects(teacher_id, subject_id, group_id, period_id, hours; UNIQUE(subject_id, group_id, period_id))` — «курс», `Enrollment→enrollments(student_id, course_id→teacher_subjects, status, enrolled_at; UNIQUE(student_id, course_id))`, `Classroom→classrooms(name UNIQUE, building, capacity)`, `Lesson→schedule(course_id, classroom_id, starts_at, ends_at, topic)`, `Attendance→attendance(lesson_id, student_id, status, comment; UNIQUE(lesson_id, student_id))`, `Grade→grades(course_id, student_id, lesson_id NULL, kind, value, comment, exam_result_id NULL, created_by, updated_at)`, `GradeHistory→grade_history`, `Exam→exams(course_id, kind, title, description, opens_at NULL, closes_at NULL, duration_min, max_attempts NULL, pass_percent, published_at NULL, created_by)`, `Question→questions(exam_id, text, type, points, position)`, `Answer→answers(question_id, text, is_correct, position)`, `ExamResult→exam_results(exam_id, student_id, attempt_no, started_at, deadline_at, finished_at NULL, status, score_percent NULL, passed NULL; UNIQUE(exam_id, student_id, attempt_no))`, `ExamResultAnswer→exam_result_answers(result_id, question_id, answer_id; UNIQUE(result_id, answer_id))`, `Notification→notifications(recipient_user_id, sender_user_id NULL, kind, title, body, read_at NULL, created_at)`, `AuditLog→audit_logs(actor_user_id NULL, db_user, table_name, operation, record_id, old_data jsonb, new_data jsonb, created_at)`, `Setting→settings(key PK, value)`.

**CHECK (вручную в migration.sql):** `users.status IN (pending,active,blocked)`; `students.status IN (studying,academic_leave,expelled,graduated)`; `subjects.credits>0 AND hours>0`; `teacher_subjects.hours>0`; `schedule.ends_at>starts_at`; `attendance.status IN (present,absent,late,excused)`; `grades.value BETWEEN 2 AND 5`; `grades.kind IN (current,control,final)`; `exams.kind IN (test,exam)`, `duration_min>0`, `pass_percent BETWEEN 0 AND 100`, `closes_at>opens_at`; `questions.type IN (single,multiple)`, `points>0`; `exam_results.status IN (in_progress,finished,expired)`; `academic_periods.term IN (fall,spring)`, `ends_on>starts_on`; `curricula.semester_no BETWEEN 1 AND 8`; `students.birth_date < CURRENT_DATE`; `classrooms.capacity>0`. Частичный UNIQUE: `grades(student_id, course_id) WHERE kind='final'`.

**Роли (`01_roles.sql`):** `su_app` LOGIN, `su_admin` LOGIN, `su_teacher` NOLOGIN (групповая), `su_reader` LOGIN; пароли — psql-переменные из env. **Права (`02_grants.sql`):** `su_app` — DML на всё + EXECUTE; `su_admin` — DML на всё; `su_teacher` — SELECT на всё, кроме `users, sessions, password_resets, login_history`; INSERT/UPDATE на `grades, attendance, exams, questions, answers, notifications`; DELETE только на `questions, answers`; `su_reader` — только SELECT на `v_*` (VIEW появятся в Task 9 — скрипт выдаёт права на существующие).

**Interfaces — Produces:** `tests/db/client.ts`: `ownerPool`, `appPool` (pg `Pool`), `withTx<T>(pool, fn: (c: PoolClient) => Promise<T>): Promise<T>` (BEGIN → fn → ROLLBACK, изоляция тестов), `asActor(c, userId: number): Promise<void>` (`set_config('app.user_id', …, true)`). `tests/db/factory.ts`: `makeWorld(c): Promise<World>`, где `World = { adminUserId, teacher: {id, userId}, otherTeacher: {id, userId}, group: {id}, otherGroup: {id}, period: {id}, subject: {id}, course: {id} /* teacher×subject×group */, students: {id, userId}[] /* 3 шт. в group */, classroom: {id}, otherClassroom: {id} }`. globalSetup: `prisma migrate reset --force` на тестовой БД (owner) → `db:admin`.

- [ ] **Step 1: Тест** `tests/db/schema.test.ts`:
  - `has at least 20 tables` — `count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'` ≥ 20 (без `_prisma_migrations`);
  - `rejects grade out of range` — INSERT grade value 6 → ошибка с `grades_value_check`;
  - `rejects lesson ending before start` → `schedule_ends_after_start` (имя CHECK);
  - `rejects duplicate card_no` → unique violation `23505`;
  - `allows only one final grade per course` → `23505`.
- [ ] **Step 2:** `bun run test tests/db/schema.test.ts` → FAIL (нет таблиц).
- [ ] **Step 3:** Написать `schema.prisma`, `prisma migrate dev --create-only --name init`, дописать CHECK и частичный индекс, применить; `01_roles.sql`, `02_grants.sql`, `scripts/db-admin.ts`; `tests/db/*` helpers.
- [ ] **Step 4:** `bun run db:test:reset && bun run test tests/db` → PASS.
- [ ] **Step 5:** Commit `feat(db): schema, constraints, db roles and grants`.

### Task 4: Актор, аудит, история статуса, автозапись на курсы

**Files:** Create: `prisma/migrations/0002_actor_audit/migration.sql`, `tests/db/audit.test.ts`.

**Interfaces — Produces (SQL):** `fn_current_actor() RETURNS int` — `user_id`, если `session_user IN ('su_app','su_owner')` и задан `app.user_id`; иначе `teachers.user_id` по `teachers.db_login = session_user`; иначе NULL. `fn_require_actor() RETURNS int` — то же, но NULL → `SU_NO_ACTOR`. `fn_actor_role() RETURNS text` — код роли актора. Триггеры: `trg_audit_*` (функция `audit_row()`, SECURITY DEFINER, AFTER INSERT/UPDATE/DELETE на `users, students, teachers, grades, schedule, teacher_subjects, enrollments`; `old_data/new_data = to_jsonb(row) - 'password_hash'`); `trg_student_status_history` (AFTER UPDATE OF status); `trg_*_updated_at` (BEFORE UPDATE на `users, students, grades`); `trg_course_auto_enroll` (AFTER INSERT на `teacher_subjects` → enroll всех неархивных `studying` студентов группы); `trg_student_auto_enroll` (AFTER INSERT/UPDATE OF group_id на `students` → enroll в курсы группы текущего периода, где `CURRENT_DATE BETWEEN starts_on AND ends_on`).

- [ ] **Step 1: Тесты:** `audit row has actor and no password hash` (под актором обновить `users.display_name` → в `audit_logs` есть строка с `actor_user_id`=актор, `new_data ? 'password_hash'` = false); `audit records db_user`; `fn_current_actor is null without app.user_id` (под `su_app` без `set_config`; подмена под логином `t_*` проверяется в Task 10); `status change writes history`; `new course auto-enrolls group students` (3 enrollment); `new student in group is auto-enrolled`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Реализовать миграцию. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(db): actor context, audit, status history, auto-enrollment`.

### Task 5: Оценки и посещаемость

**Files:** Create: `prisma/migrations/0003_grades/migration.sql`, `tests/db/grades.test.ts`.

**Interfaces — Produces (SQL):** `fn_teacher_can_grade(p_user_id int, p_course_id int) RETURNS boolean`; `fn_student_gpa(p_student_id int) RETURNS numeric(3,2)` (среднее всех оценок, NULL если нет); `fn_course_avg(p_student_id int, p_course_id int) RETURNS numeric(3,2)`; `fn_attendance_percent(p_student_id int, p_course_id int DEFAULT NULL) RETURNS numeric(5,2)` (правило из Global Constraints, NULL если нет занятий). Триггеры: `trg_grade_check` (BEFORE INSERT/UPDATE на `grades`: студент записан на курс со статусом `active`, иначе `SU_NOT_ENROLLED`; актор — admin, или teacher с `fn_teacher_can_grade`, или строка с `exam_result_id`, у которого результат принадлежит этому студенту/курсу и `status<>'in_progress'`; иначе `SU_NOT_COURSE_TEACHER`); `trg_attendance_check` (то же правило для `attendance` через `lesson.course_id`); `trg_grade_history` (AFTER INSERT/UPDATE/DELETE → `grade_history(grade_id, student_id, course_id, operation, old_value, new_value, old_comment, new_comment, changed_by, changed_at)`); `trg_low_gpa_notify` (AFTER INSERT/UPDATE: если `fn_student_gpa < settings.gpa_threshold` и нет уведомления `kind='low_gpa'` этому студенту за 24 ч → вставить уведомление на `students.user_id`, если он не NULL).

- [ ] **Step 1: Тесты:** `teacher grades own course`; `teacher cannot grade other teacher course` → `SU_NOT_COURSE_TEACHER`; `cannot grade non-enrolled student` → `SU_NOT_ENROLLED`; `student actor cannot grade`; `admin can grade any course`; `grade update writes history with old/new and changed_by`; `gpa of 5,4,3 is 4.00`; `attendance: present, late, absent, excused → 66.67`; `low gpa creates one notification, second low grade within 24h does not duplicate`.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): grade/attendance rules, history, gpa, low-gpa notifications`.

### Task 6: Расписание без конфликтов

**Files:** Create: `prisma/migrations/0004_schedule/migration.sql`, `tests/db/schedule.test.ts`.

**Interfaces — Produces (SQL):** `trg_schedule_conflict` (BEFORE INSERT/UPDATE на `schedule`; пересечение — `a.starts_at < b.ends_at AND b.starts_at < a.ends_at`, исключая `id = NEW.id`; порядок проверок: преподаватель → аудитория → группа; коды `SU_SCHEDULE_TEACHER_BUSY|ROOM_BUSY|GROUP_BUSY`, текст называет конфликтующее занятие и время). `fn_schedule_conflicts(p_from timestamptz, p_to timestamptz) RETURNS TABLE(lesson_id int, other_lesson_id int, kind text)` — поиск уже существующих пересечений (для отчёта).

- [ ] **Step 1: Тесты:** `teacher double-booked rejected`; `classroom double-booked rejected` (два курса разных преподавателей); `group double-booked rejected`; `back-to-back lessons allowed` (10:30 конец / 10:30 начало); `moving lesson does not conflict with itself` (UPDATE сдвиг на 15 мин); `fn_schedule_conflicts returns empty on clean data`.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): schedule conflict detection`.

### Task 7: Движок тестов и экзаменов

**Files:** Create: `prisma/migrations/0005_exams/migration.sql`, `tests/db/exams.test.ts`.

**Interfaces — Produces (SQL):** `sp_start_exam(p_exam_id int) RETURNS int` — студент = актор (`fn_require_actor`, роль student, иначе `SU_FORBIDDEN`); экзамен опубликован и `now()` в окне (если оно задано), иначе `SU_EXAM_NOT_OPEN`; студент записан на курс, иначе `SU_NOT_ENROLLED`; есть незавершённая непросроченная попытка → вернуть её id; число попыток < `max_attempts` (если задан), иначе `SU_EXAM_ATTEMPTS_EXCEEDED`; `deadline_at = LEAST(now() + duration, closes_at)`. `sp_finish_attempt(p_result_id int) RETURNS numeric` — подсчёт: вопрос засчитан, если множество выбранных ответов = множеству верных; `score_percent = round(сумма баллов засчитанных / сумма всех баллов * 100, 2)`; `passed = score_percent >= pass_percent`; статус `finished` (или `expired`, если вызвано после дедлайна); для `kind='exam'` — upsert итоговой оценки `kind='final'` с `exam_result_id` (≥85 → 5, ≥70 → 4, ≥pass_percent → 3, иначе 2; при повторной попытке остаётся лучшая). `fn_close_expired_attempts() RETURNS int` — закрывает все `in_progress` с `deadline_at < now()` через finish, возвращает количество. `trg_exam_answer_guard` (BEFORE INSERT/UPDATE/DELETE на `exam_result_answers`: попытка `in_progress` и `now() <= deadline_at`, иначе `SU_EXAM_CLOSED`). Функции, которые пишут в чужие таблицы, — SECURITY DEFINER.

- [ ] **Step 1: Тесты:** `start creates attempt with deadline = start + duration`; `deadline capped by closes_at`; `resume returns same attempt`; `attempt limit enforced` → `SU_EXAM_ATTEMPTS_EXCEEDED`; `not open before opens_at` → `SU_EXAM_NOT_OPEN`; `unpublished exam not startable`; `multiple-choice partial selection scores zero for that question`; `score 2 of 3 equal questions = 66.67`; `answer after deadline rejected` (deadline сдвинут в прошлое owner-ом) → `SU_EXAM_CLOSED`; `closes expired attempt and scores it` (статус `expired`, `score_percent` не NULL); `exam writes final grade 5 for 90%`, `better retry raises final grade, worse keeps it`; `test (kind=test) writes no grade`.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): tests and exams engine with timer and auto-grading`.

### Task 8: Архив, восстановление и перевод студентов (транзакции)

**Files:** Create: `prisma/migrations/0006_students/migration.sql`, `tests/db/students.test.ts`.

**Interfaces — Produces (SQL):** `PROCEDURE sp_archive_student(p_student_id int)` — `archived_at = now()`, активные enrollments → `status='archived'`; `PROCEDURE sp_restore_student(p_student_id int)` — обратно; `PROCEDURE sp_transfer_student(p_student_id int, p_new_group_id int)` — одна транзакция: та же группа → `SU_SAME_GROUP`; enrollments старой группы в текущем периоде → `dropped`; смена `group_id` (автозапись из Task 4 записывает в новые курсы). Все три требуют актора с ролью admin (`SU_FORBIDDEN`).

- [ ] **Step 1: Тесты:** `archive hides enrollments, restore brings back`; `transfer moves student and enrolls into new group courses`; `transfer drops old enrollments → grade rejected` (`SU_NOT_ENROLLED`); `transfer into same group raises SU_SAME_GROUP and changes nothing`; `rollback after transfer leaves student in old group` (BEGIN → CALL → ROLLBACK → проверка); `teacher actor cannot archive` → `SU_FORBIDDEN`.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): archive/restore/transfer procedures`.

### Task 9: Представления и индексы

**Files:** Create: `prisma/migrations/0007_views_indexes/migration.sql`, `tests/db/views.test.ts`.

**Interfaces — Produces (VIEW, ключевые колонки, на них опирается UI):**
`v_student_card(student_id, full_name, card_no, group_id, group_name, specialty_name, faculty_id, faculty_name, status, admission_year, is_archived)`;
`v_student_performance(student_id, course_id, subject_name, avg_grade, attendance_percent, final_grade)`;
`v_student_rating(student_id, full_name, group_name, gpa, rank)` — только неархивные с ≥1 оценкой, `RANK() OVER (ORDER BY gpa DESC)`;
`v_top10_students` — 10 строк из рейтинга (`ORDER BY gpa DESC, full_name LIMIT 10`);
`v_academic_debts(student_id, full_name, group_name, course_id, subject_name, reason)` — `reason IN ('low_grade','low_attendance','exam_failed')`, без архивных;
`v_attendance_stats(group_id, group_name, course_id, subject_name, lessons_count, attendance_percent)`;
`v_teacher_load(teacher_id, full_name, period_id, courses_count, groups_count, hours_total)`;
`v_exam_results_summary(exam_id, title, kind, course_id, students_count, attempts_count, avg_score, pass_rate)`;
`v_schedule_full(lesson_id, starts_at, ends_at, course_id, group_id, group_name, subject_name, teacher_id, teacher_name, classroom_id, classroom_name)`.
**Индексы:** `CREATE EXTENSION pg_trgm`; GIN trigram на `students (last_name || ' ' || first_name || ' ' || coalesce(middle_name,''))`; btree на все FK, `grades(student_id, course_id)`, `attendance(student_id)`, `schedule(starts_at)`, `schedule(classroom_id, starts_at)`, `audit_logs(created_at)`, `login_history(user_id, created_at)`. После миграции — `bun run db:admin` (права `su_reader` на `v_*`).

- [ ] **Step 1: Тесты:** `there are at least 5 views`; `rating ranks by gpa`; `top10 has at most 10 rows`; `archived student excluded from rating, top10 and debts; restored student returns`; `debts lists low_attendance for 40% attendance`; `debts lists exam_failed after closes_at`; `teacher load sums hours`; `fio search uses trigram index` (`EXPLAIN (FORMAT JSON) SELECT … WHERE … ILIKE '%иван%'` на таблице с `SET enable_seqscan=off` содержит имя индекса).
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): reporting views and indexes`.

### Task 10: Права пользователей СУБД и защита от подмены

**Files:** Create: `db/admin/03_teacher_logins.sql`, `tests/db/privileges.test.ts`; Modify: `db/admin/02_grants.sql` (если тесты вскроют пробелы).

`03_teacher_logins.sql`: создаёт LOGIN-роли `t_demo1`, `t_demo2` (member of `su_teacher`, пароль из `SU_TEACHER_PASSWORD`), проставляет `teachers.db_login` двум преподавателям (тест — через factory, seed — Task 11).

- [ ] **Step 1: Тесты** (подключения отдельными логинами): `su_teacher login cannot delete students` → `42501 permission denied`; `t_demo1 grades own course`; `t_demo1 cannot grade other course even with spoofed app.user_id` (`set_config('app.user_id', <admin id>)` → `SU_NOT_COURSE_TEACHER`); `su_reader can select views but not tables` (`SELECT FROM students` → `42501`); `su_admin can archive via procedure only with actor`; `audit_logs.db_user = 't_demo1'` для его оценки.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(db): dbms user privileges and spoofing protection`.

### Task 11: Демо-данные и нагрузочный seed

**Files:** Create: `prisma/seed.ts`, `scripts/seed-load.ts`, `src/server/seed-data.ts` (справочники: факультеты, специальности, дисциплины, аудитории), `tests/db/seed.test.ts`.

Seed детерминированный (`faker` с locale `ru`, `faker.seed(42)`), выполняется как owner через `withActor`-аналог с актором-админом. Состав: 5 факультетов, 10 специальностей, 8 групп, 60 студентов (у каждого учётка `student`, `active`; первый — `student@smartuni.local`), 12 преподавателей (первый — `teacher@smartuni.local`, двое с `db_login = t_demo1/t_demo2`), `admin@smartuni.local`, 12 дисциплин, учебные планы, 1 текущий период (осень 2026), курсы по 4–5 на группу, 12 аудиторий, расписание на текущий семестр по сетке пар без конфликтов (генератор раскладывает слоты, ошибки триггера означают баг генератора), посещаемость и оценки по прошедшим занятиям (у ~8 студентов средний < 3 → уведомления и долги), 3 теста/экзамена с вопросами и несколькими пройденными попытками, 2 пользователя `pending` для демонстрации активации. `seed-load.ts`: +5000 студентов в отдельных группах, оценки и посещаемость ≈ 50 000+ строк, батчами через `COPY`/multi-row INSERT.

- [ ] **Step 1: Тест** `tests/db/seed.test.ts` (запускает seed на тестовой БД): минимумы ТЗ (≥50/10/5/5/10); три демо-аккаунта существуют и `active`; `fn_schedule_conflicts` пуст; есть ≥1 строка в `v_academic_debts` и в `notifications` с `kind='low_gpa'`.
- [ ] **Step 2–4:** FAIL → реализация → PASS. Ручная проверка: `bun run db:reset` < 60 с; `bun scripts/seed-load.ts` → `SELECT count(*) FROM students` ≥ 5060.
- [ ] **Step 5:** Commit `feat(db): demo seed and load seed`.

### Task 12: Авторизация (сервер)

**Files:** Create: `src/server/db.ts`, `src/server/db-errors.ts`, `src/server/auth/password.ts`, `src/server/auth/tokens.ts`, `src/server/auth/service.ts`, `src/server/auth/session.ts`, `src/server/auth/actions.ts`, `src/server/auth/schemas.ts`, `tests/auth/service.test.ts`, `tests/auth/db-errors.test.ts`.

**Interfaces — Produces:**
- `db.ts`: `prisma` (singleton с `PrismaPg`), `type Actor = { userId: number; role: RoleCode }`, `withActor<T>(actor: Actor, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>`.
- `db-errors.ts`: `parseDbError(e: unknown): { code: SuErrorCode; message: string } | null` (вытаскивает `SU_*: текст` из ошибок Prisma/pg).
- `password.ts`: `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>`.
- `tokens.ts`: `newToken(): string` (32 байта base64url), `hashToken(token: string): string` (sha256 hex).
- `schemas.ts` (zod): `loginSchema {email, password}`, `registerSchema {email, password (≥8), passwordConfirm, role: 'student'|'teacher', lastName, firstName, middleName?, cardNo? (обязателен для student)}`, `forgotSchema {email}`, `resetSchema {password, passwordConfirm}`, `changePasswordSchema`. Email нормализуется `trim().toLowerCase()`.
- `service.ts` (без cookies, тестируется напрямую): `authenticate(email, password, meta: {ip: string|null; userAgent: string|null}): Promise<{ ok: true; userId: number; role: RoleCode } | { ok: false; reason: 'invalid' | 'pending' | 'blocked' }>` — пишет `login_history` всегда; `createSessionRecord(userId, meta): Promise<{ token: string; expiresAt: Date }>`; `findUserBySessionToken(token): Promise<CurrentUser | null>` (не возвращает истёкшие и сессии неактивных пользователей); `registerUser(input: RegisterInput): Promise<{ ok: true } | { ok: false; reason: 'email_taken' }>` (статус `pending`, `pending_card_no`); `requestPasswordReset(email): Promise<void>` (молча для несуществующих; логирует `[demo-mail] ${APP_URL}/reset-password/${token}`); `resetPassword(token, newPassword): Promise<'ok' | 'invalid' | 'expired'>` (одноразовый, гасит все сессии); `changePassword(userId, oldPassword, newPassword): Promise<'ok' | 'wrong_password'>`; `setUserStatus(actor: Actor, userId, status): Promise<void>` (при `blocked` удаляет сессии).
- `session.ts` (cookies, `server-only`): `getCurrentUser = cache(async (): Promise<CurrentUser | null>)`, `requireUser(): Promise<CurrentUser>` (redirect `/login`), `requireRole(...roles: RoleCode[]): Promise<CurrentUser>` (redirect на свой дашборд), `startSession(userId)`, `endSession()`. `CurrentUser = { id: number; email: string; role: RoleCode; displayName: string }`. Cookie `su_session`, httpOnly, sameSite=lax, secure в production.
- `actions.ts`: `type FormState = { ok?: boolean; message?: string; fieldErrors?: Record<string, string[]> }`; `loginAction`, `registerAction`, `forgotPasswordAction`, `resetPasswordAction` — сигнатура `(prev: FormState, formData: FormData) => Promise<FormState>`; `logoutAction(): Promise<void>`. Дашборды по ролям: `/admin`, `/teacher`, `/student`.

- [ ] **Step 1: Тесты** `tests/auth/service.test.ts`: `login ok writes success history`; `wrong password → invalid + failed history`; `email case and spaces normalized`; `pending user → pending`; `blocked user → blocked`; `blocking kills existing sessions`; `expired session not found`; `register creates pending student with card no`; `register duplicate email → email_taken`; `reset token is single use and expires after 30 min`; `reset kills sessions`; `change password with wrong old → wrong_password`. `tests/auth/db-errors.test.ts`: `parses SU code from prisma error`, `returns null for other errors`.
- [ ] **Step 2–4:** FAIL → реализация → PASS.
- [ ] **Step 5:** Commit `feat(auth): password hashing, sessions, login history, reset`.

### Task 13: Оболочка UI, вход и первое задание (гейт G1)

Зависит от Task 1 (направление дизайна) и Task 12. Перед версткой загрузить скиллы `frontend-design` и `web-design-guidelines`; придерживаться `vercel-react-best-practices` и `vercel-composition-patterns`.

**Files:** Create: `src/app/globals.css` (токены выбранного направления, светлая/тёмная тема), `src/app/(auth)/layout.tsx`, `src/app/(auth)/login/page.tsx` + `login-form.tsx` (**эталон**), `src/app/(auth)/register/page.tsx`, `src/app/(auth)/forgot-password/page.tsx`, `src/app/(auth)/reset-password/[token]/page.tsx` (последние три — `<TaskStub id="F01" />`), `src/app/(app)/layout.tsx` (sidebar + topbar, `requireUser`), `src/app/(app)/{admin,teacher,student}/layout.tsx` (`requireRole`), `.../page.tsx` (дашборды-заглушки со `StatCard` по реальным данным: админ — числа студентов/преподавателей/групп/ожидающих активации; преподаватель — его курсы и занятия сегодня; студент — средний балл и долги из VIEW), `src/components/shell/{app-sidebar,nav-config,user-menu,theme-toggle}.tsx`, `src/components/common/{page-header,stat-card,empty-state,task-stub}.tsx`, `src/app/page.tsx` (redirect по роли), `playwright.config.ts`, `e2e/auth.spec.ts`, `docs/tasks/README.md`, `docs/tasks/F01-register-forgot.md`.

**Interfaces — Produces:** `navConfig: Record<RoleCode, NavItem[]>` (`NavItem = { href, label, icon, taskId?: string }` — пункты будущих разделов уже в меню); `<PageHeader title description actions? />`, `<StatCard label value hint? icon? />`, `<EmptyState title description action? />`, `<TaskStub id: string />` (карточка «Это задание F##: ссылка на docs/tasks/…»).

- [ ] **Step 1: e2e** `e2e/auth.spec.ts`: `admin logs in and lands on /admin`; `teacher lands on /teacher`; `student lands on /student`; `student opening /admin is redirected to /student`; `wrong password shows русское сообщение «Неверный e-mail или пароль»`; `logout returns to /login`; `pending account sees «Учётная запись ожидает активации администратором»`.
- [ ] **Step 2:** `bun run e2e` → FAIL.
- [ ] **Step 3:** Реализовать оболочку и страницу входа (`useActionState(loginAction)`, ошибки полей под инпутами, состояние загрузки кнопки).
- [ ] **Step 4:** `bun run e2e` → PASS; `bun run lint && bun run typecheck && bun run build` → чисто. Скриншоты входа и трёх дашбордов (светлая/тёмная) — показать пользователю.
- [ ] **Step 5:** Написать `docs/tasks/README.md` (как работать с заданиями: ветка/папка, «готово F##», что проверяю) и `docs/tasks/F01-register-forgot.md` по шаблону спеки: цель, маршруты, готовые `registerAction`/`forgotPasswordAction`/`resetPasswordAction` и схемы zod, эталон `login-form.tsx`, компоненты shadcn (`Form`/`Input`/`Select`/`RadioGroup`/`Button`/`Alert`), критерии приёмки (поле «№ студбилета» видно только для роли «студент»; ошибки zod под полями; после регистрации — экран «Заявка отправлена, дождитесь активации»; после «забыли пароль» — одинаковое сообщение для существующего и несуществующего e-mail; на странице сброса — проверка совпадения паролей), тема для повторения (`useActionState`, `useFormStatus`, контролируемые vs неконтролируемые поля), подсказки под `<details>`, дата страховки — 2026-11-30.
- [ ] **Step 6:** Commit `feat(ui): app shell, login, role dashboards, task F01`.

**Гейт G1:** пользователь смотрит вход и дашборды, получает F01. Волна 1 закрыта.

---

## Дорожная карта следующих волн (детальные планы — перед стартом каждой)

| Волна | Содержание | Задания пользователя | Ориентир |
|---|---|---|---|
| 2 | Студенты (список-эталон, архив, перевод), преподаватели, структура (факультеты-эталон), дисциплины, аудитории, учебные планы, назначения | F02 карточка студента, F03 преподаватели, F04 специальности/группы | 2026-11-26 – 12-02 |
| 3 | Расписание (сетка-эталон, конфликты в UI), журнал (оценки/посещаемость/история/должники), тесты и экзамены (конструктор, прохождение с таймером) | F05 переключатель расписания, F06 кабинет студента, F07 история попыток | 12-03 – 12-10 |
| 4 | Отчёты (эталон «Успеваемость» + 5 остальных, Excel/печать), админка (пользователи, активация с привязкой карточки, запросы на сброс, журнал входов и действий), уведомления | F08 отчёт «Посещаемость» (опц.) | 12-08 – 12-13 |
| 5 | Администрирование СУБД (`db/admin` скрипты демонстрации, бэкап/восстановление, EXPLAIN до/после, нагрузочный тест, COMMIT/ROLLBACK), ER-диаграмма, DDL-дамп, README и запуск без Docker, руководства, отчёт о тестировании, сценарий защиты, презентация | — | 12-14 – 12-19 |

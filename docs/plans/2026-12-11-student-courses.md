# Студент: «Мои курсы» и страница курса — план реализации

> **Статус: выполнен 2026-12-11** (коммиты `6de21cf`…`b979b85`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** заменить у студента «Экзамены» и «История попыток» страницами «Мои курсы» → «Курс» (вкладки «Тестирование», «Оценки и посещаемость») и переделать «Оценки и посещаемость» в сводную таблицу.

**Architecture:** новый серверный модуль `src/server/student-courses.ts` читает данные курса (переиспользует `getMyGrades`, `listMyExams`, `listMyAttempts`, без миграций). Страницы — серверные компоненты под `src/app/(app)/student/courses/`; вкладка живёт в `?tab=` (как `teacher/exams/[id]/exam-tabs.tsx`), сервер рендерит только активную. Старые адреса — редиректы в `next.config.ts`.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents: true`), React 19, Prisma 7 + `$queryRaw`, PostgreSQL 17, Vitest, Playwright, shadcn/ui, Tailwind 4.

**Spec:** `docs/specs/2026-12-11-student-courses-design.md`

## Global Constraints

- Адреса остаются с префиксом роли: `/student/...`. Миграций и новых таблиц нет.
- Меню студента ровно: Кабинет · Расписание · Мои курсы · Оценки и посещаемость · Уведомления.
- Вкладки курса: `tests` (по умолчанию, без параметра) и `grades` (`?tab=grades`); неизвестное значение = `tests`. Вкладки «Задания» нет.
- Чужой/несуществующий курс → `notFound()`; студент определяется по `students.user_id`, id курса из адреса проверяется по активной записи (`enrollments.status = 'active'`).
- Требование ТЗ §4.6 «просмотр истории попыток» выполняется списком «Мои попытки» под каждым тестом.
- Перед кодом Next — читать `node_modules/next/dist/docs/` по теме (AGENTS.md). React-код по Vercel-скиллам (react best practices, composition patterns) там, где уместно.
- Тексты интерфейса — по-русски, ` ` перед `%`, как в существующих страницах.

## Review Focus

1. Студент без карточки или в архиве открывает «Мои курсы» / курс → пустое состояние / not-found, а не 500 (Task 1, 2).
2. Курс прошлого семестра (запись активна, семестр не текущий): открывается по прямой ссылке и из «Мои курсы» с выбранным семестром (Task 1).
3. Курс без единого теста и без оценок: обе вкладки показывают пустые состояния (Task 1 тест, Task 2 вёрстка).
4. Старые ссылки `/student/exams`, `/student/attempts` ведут на `/student/courses`, а `/student/exams/attempt/[id]` по-прежнему открывает попытку (Task 3 e2e).
5. Оценка без занятия (контрольная «в целом») видна во вкладке «Оценки и посещаемость» отдельной строкой (Task 1).

---

### Task 1: Серверные запросы курса студента

**Files:**
- Create: `src/server/student-courses.ts`
- Modify: `src/server/exams/student.ts` (добавить `courseId` в `MyAttempt` и `Attempt`)
- Test: `tests/server/student-courses.test.ts` (новый), `tests/server/exams-student.test.ts` (доп. ожидания)

**Interfaces:**
- Produces:
  - `MyAttempt.courseId: number`, `Attempt.courseId: number` (в SQL `x.course_id`, в Prisma `exam.courseId`).
  - `type MyCourseCard = CourseGrades & { openTests: number; nextExamAt: Date | null }` — `openTests` = число тестов курса в `available`; `nextExamAt` = минимальный `opensAt` среди `upcoming` курса с `kind === "exam"`, иначе `null`.
  - `listMyCourses(studentUserId: number, periodId?: number): Promise<{ periods: {id:number;label:string}[]; periodId: number | null; courses: MyCourseCard[] } | null>` — поверх `getMyGrades` + `listMyExams`.
  - `type StudentCourse = CourseGrades & { group: string; period: string }`
  - `getStudentCourse(studentUserId: number, courseId: number): Promise<StudentCourse | null>` — null: нет карточки, архив, нет активной записи на курс. Семестр берётся из курса (не «текущий»), поэтому работает и для прошлых семестров: вызвать `getMyGrades(userId, periodIdКурса)` и взять курс.
  - `type CourseExams = { available: StudentExam[]; upcoming: StudentExam[]; done: StudentExam[]; attempts: Map<number, MyAttempt[]> }` (ключ — `examId`, попытки новые первыми)
  - `getCourseExams(studentUserId: number, courseId: number): Promise<CourseExams | null>` — фильтр `listMyExams` и `listMyAttempts` по `courseId`.
  - `type JournalRow = { key: string; date: Date; attendance: "present" | "absent" | "late" | "excused" | null; grades: { id: number; kind: GradeKind; value: number; comment: string | null }[] }`
  - `getCourseJournal(studentUserId: number, courseId: number): Promise<JournalRow[] | null>` — строки: прошедшие занятия курса (`starts_at <= now()`), у которых есть отметка посещения или оценка, + оценки без занятия (`key = "g<id>"`, `attendance = null`, дата `created_at`); занятия `key = "l<lessonId>"`. Сортировка по дате, новые первыми. null — как у `getStudentCourse`.

- [x] **Step 1: Write failing tests** в `tests/server/student-courses.test.ts`, фикстура по образцу `tests/server/student-grades.test.ts` (`makeWorld`, занятия, оценки, посещаемость, опубликованный тест с попыткой через `startExam`):
  - `listMyCourses`: курс мира в списке; `openTests === 1` при одном открытом тесте; `nextExamAt` = `opensAt` будущего экзамена; архивный/непривязанный студент → `null`.
  - `getStudentCourse`: свой курс → `subject`, `teacher`, `group`, `period` заполнены; чужой курс (курс другого мира) → `null`; несуществующий id → `null`.
  - `getCourseExams`: тест курса в `available`; `attempts.get(examId)` содержит начатую попытку с `courseId === w.course.id`; чужой курс → `null`.
  - `getCourseJournal`: прошедшее занятие с оценкой и `absent` → одна строка с `attendance: "absent"` и оценкой; оценка без занятия → строка `key` с префиксом `g`, `attendance: null`; будущее занятие без отметок не попадает; порядок — новые первыми.
  - В `exams-student.test.ts` («lists»): `listMyAttempts(...)[0].courseId === w.course.id`; `getAttempt(...).courseId === w.course.id`.
- [x] **Step 2:** `bun run test tests/server/student-courses.test.ts tests/server/exams-student.test.ts` → FAIL (модуля нет / поля нет).
- [x] **Step 3:** реализовать `courseId` в `exams/student.ts` и модуль `student-courses.ts` по Interfaces (`import "server-only"`, комментарий-шапка в стиле соседних модулей).
- [x] **Step 4:** тот же прогон → PASS; `bun run typecheck`.
- [x] **Step 5: Commit** `feat(student): course queries for the student course pages`.

### Task 2: Страница курса `/student/courses/[id]`

**Files:**
- Create: `src/components/common/url-tabs.tsx` (client), `src/app/(app)/student/courses/[id]/page.tsx`, `.../[id]/tests-tab.tsx`, `.../[id]/grades-tab.tsx`, `.../[id]/not-found.tsx`
- Move: `src/app/(app)/student/exams/start-button.tsx` → `src/components/exams/start-button.tsx` (без изменений поведения)
- Modify: `src/app/(app)/student/exams/attempt/[id]/page.tsx`, `.../attempt/[id]/not-found.tsx`

**Interfaces:**
- Consumes: `getStudentCourse`, `getCourseExams`, `getCourseJournal` (Task 1).
- Produces: `UrlTabs({ value, tabs, children }: { value: string; tabs: { value: string; label: string }[]; children: ReactNode })` — первая вкладка = без параметра, остальные `?tab=<value>`, переход `router.push(..., { scroll: false })` (как `ExamTabs`). Страница курса: `?tab=grades` → вкладка оценок, иначе тесты.

- [x] **Step 1:** прочитать в `node_modules/next/dist/docs/01-app/` разделы про `searchParams`/`params` как Promise и `notFound` (AGENTS.md).
- [x] **Step 2:** `page.tsx`: `requireRole("student")`, `getStudentCourse` → `notFound()` при null; ссылка «← Мои курсы» на `/student/courses`; `PageHeader` = дисциплина, описание «преподаватель · группа · семестр»; строка показателей «Средний / Посещаемость / Итоговая» (+ `DebtBadge` при долге); `UrlTabs` с вкладками «Тестирование» и «Оценки и посещаемость»; данные вкладки — в своём `<Suspense>` со скелетоном. `metadata.title = "Курс"`.
- [x] **Step 3:** `tests-tab.tsx`: три секции как в старом `student/exams/page.tsx` (заголовки «Доступны сейчас», «Скоро откроются», «Завершённые», `DataTable` с `label` = заголовок, те же колонки минус «Дисциплина»), кнопка `StartButton`. Под строкой теста с попытками — `<details>` «Мои попытки (N)» со списком: №, начало–конец (`formatDateTime`), `AttemptStatusBadge`, результат %, `PassedBadge`, ссылка «Посмотреть» → `/student/exams/attempt/<resultId>`. Пустые секции — прежние тексты.
- [x] **Step 4:** `grades-tab.tsx`: `DataTable` с `label="Оценки и посещаемость"`, колонки «Дата» (`formatShortDate`), «Посещение» (`AttendanceMark` или «был»/—), «Оценки» (`GradePill` + вид «Текущая/Контрольная/Итоговая»), «Комментарий»; пусто → `EmptyState` «Отметок и оценок пока нет».
- [x] **Step 5:** попытка: ссылка назад «← К курсу» → `/student/courses/${attempt.courseId}`; в результате одна кнопка «К курсу» (туда же) вместо «История попыток» / «К экзаменам»; `not-found` попытки ведёт на `/student/courses`.
- [x] **Step 6:** `bun run typecheck && bun run lint`; руками `bun run dev`, войти `student@smartuni.local`, открыть курс, обе вкладки, «Назад» между вкладками.
- [x] **Step 7: Commit** `feat(student): course page with tests and grades tabs`.

### Task 3: «Мои курсы», меню, редиректы, кабинет; e2e сдачи теста

**Files:**
- Create: `src/app/(app)/student/courses/page.tsx`
- Delete: `src/app/(app)/student/exams/page.tsx`, `src/app/(app)/student/attempts/page.tsx`
- Modify: `next.config.ts`, `src/components/shell/nav-config.tsx`, `src/app/(app)/student/page.tsx:115`, `src/server/exams/student-actions.ts:11`, `src/server/exams/actions.ts:9`, `e2e/student-exam.spec.ts`

**Interfaces:**
- Consumes: `listMyCourses` (Task 1), страница курса (Task 2).

- [x] **Step 1: Переписать e2e** `e2e/student-exam.spec.ts` (сначала падает):
  - пункт меню «Мои курсы» имеет `href="/student/courses"`; пунктов «Экзамены» и «История попыток» нет;
  - `/student/courses`: `h1` «Мои курсы»; клик по карточке курса «Входного теста» (дисциплина курса группы 0, nth 0 из `prisma/seed.ts:412` — взять имя из seed) → URL `/student/courses/\d+$`;
  - таблица «Доступны сейчас» → строка «Входной тест» → «Начать»; дальше прежний сценарий попытки без изменений;
  - после завершения: кнопка «К курсу» → страница курса; раскрыть «Мои попытки» у «Входной тест» → первая строка содержит `80` и «Сдано»;
  - `page.goto("/student/exams")` → `toHaveURL(/\/student\/courses$/)`; то же для `/student/attempts`;
  - `/student/courses/999999` → текст not-found курса; `/student/exams/attempt/999999` — как раньше.
- [x] **Step 2:** `bun run e2e e2e/student-exam.spec.ts` → FAIL.
- [x] **Step 3:** `courses/page.tsx`: `PageHeader` «Мои курсы» / «Дисциплины семестра»; `FilterBar` семестра (как в `grades/page.tsx`); сетка карточек `sm:grid-cols-2 xl:grid-cols-3`; карточка — `Link` на `/student/courses/<id>` целиком (`aria-label` = дисциплина): дисциплина, преподаватель, «Средний X · Посещ. Y %» (при итоговой — `GradePill`), метки: `DebtBadge` при долгах, «N тест(а/ов) открыт(о)» (`plural`) при `openTests > 0`, «Экзамен ДД.ММ» при `nextExamAt`, иначе «Тестов сейчас нет». Пусто/нет карточки — прежние `EmptyState`.
- [x] **Step 4:** `nav-config.tsx` студент: `{ href: "/student/courses", label: "Мои курсы", icon: BookOpen }` после «Расписание», убрать «Экзамены» и «История попыток» (и неиспользуемые импорты иконок). `next.config.ts`: `redirects()` → `/student/exams` и `/student/attempts` на `/student/courses`, `permanent: false` (точный `source`, попытки `/student/exams/attempt/:id` не задевает). Кабинет: `href={`/student/courses/${exam.courseId}`}`. Revalidate: `LISTS = ["/student/courses", "/student"]` в `student-actions.ts`; в `actions.ts` `"/student/exams"` → `"/student/courses"`. Удалить две старые страницы.
- [x] **Step 5:** `bun run e2e e2e/student-exam.spec.ts` → PASS; `bun run typecheck && bun run lint && bun run test`.
- [x] **Step 6: Commit** `feat(student): my courses page replaces exams and attempts`.

### Task 4: «Оценки и посещаемость» — сводная таблица

**Files:**
- Modify: `src/app/(app)/student/grades/page.tsx`, `e2e/student-grades.spec.ts`

- [x] **Step 1: e2e** (сначала падает): на `/student/grades` есть `table` с именем «Оценки и посещаемость»; в ней строка курса содержит хотя бы одну оценку-пилюлю и колонку «Пропуски»; клик по ссылке дисциплины в первой строке → URL `/student/courses/\d+\?tab=grades` и видна таблица вкладки «Оценки и посещаемость».
- [x] **Step 2:** `bun run e2e e2e/student-grades.spec.ts` → FAIL.
- [x] **Step 3:** заменить карточки на `DataTable` `label="Оценки и посещаемость"`, колонки: «Дисциплина» (ссылка-название + преподаватель мелко + `DebtBadge`; ссылка растянута на строку через `after:absolute after:inset-0` у `relative`-строки, либо просто ссылка — главное, кликабельно), «Оценки» (последние 5 `GradePill` в хронологии, затем «+N»), «Средний», «Посещ.», «Пропуски» (`AttendanceMark` н/оп/у с числами), «Итоговая». Фильтр семестра и пустые состояния — как сейчас.
- [x] **Step 4:** e2e → PASS; `bun run typecheck && bun run lint`.
- [x] **Step 5: Commit** `feat(student): grades summary table`.

### Task 5: Документы, скриншоты, полный прогон

**Files:**
- Modify: `docs/user-guide.md` (раздел студента: «Мои курсы», «Курс», «Оценки и посещаемость»; убрать «Экзамены»/«История попыток»), `docs/defense-scenario.md:34` (`/student/exams` → `/student/courses`), `docs/testing-report.md` (числа §1 и итоговый прогон §7), `docs/specs/2026-12-11-student-courses-design.md` (статус «реализовано»), этот план (отметить выполненным)
- Screenshots: `docs/screenshots/student-courses.png`, `student-course.png` (вкладка тестов), `student-grades.png` (переснять); `student-exams.png` удалить; `student-attempt.png` переснять, если поменялся вид.

- [x] **Step 1:** скриншоты: `bun run build && next start -p 3200`, временный Playwright-скрипт в scratchpad (вход демо-студентом, viewport 1440×900, ждать `h1` и исчезновения скелетона), просмотреть каждый PNG.
- [x] **Step 2:** обновить документы по списку.
- [x] **Step 3: Полный прогон:** `bun run typecheck`, `bun run lint`, `bun run test`, `bun run e2e`, `bun run build` — всё зелёное; `bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` пуст.
- [x] **Step 4: Commit** `docs: student courses pages in guide, screenshots, final run`.

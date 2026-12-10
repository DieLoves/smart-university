import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { PAGE_SIZE, clampPage, spInt, spPage, spString, type SP } from "@/lib/search-params";
import { periodLabel } from "@/lib/periods";
import { STUDENT_STATUSES } from "@/server/students/constants";
import type { CsvSection } from "./csv";

/*
 * Шесть отчётов ТЗ §4.9. Данные берутся из VIEW и функций БД (v_student_card, v_top10_students,
 * v_student_rating, v_academic_debts, v_attendance_stats, v_student_performance,
 * v_exam_results_summary, v_teacher_load); итоги над выборкой (количества, средние) тоже считает SQL.
 *
 * Страница показывает 25 строк основной таблицы, выгрузка (mode "all") — всю выборку текущего фильтра.
 * Выборка вычисляется один раз (CTE MATERIALIZED): из неё же берутся страница, число строк и итоги,
 * поэтому тяжёлый v_academic_debts на нагрузочных данных считается за один проход.
 */

export const REPORT_TABS = [
  { key: "students", label: "Студенты" },
  { key: "rating", label: "Рейтинг и неуспевающие" },
  { key: "attendance", label: "Посещаемость" },
  { key: "performance", label: "Успеваемость" },
  { key: "exams", label: "Результаты экзаменов" },
  { key: "load", label: "Нагрузка преподавателей" },
] as const;

export type ReportTab = (typeof REPORT_TABS)[number]["key"];

export const DEBT_REASONS = {
  low_grade: "Средний балл ниже 3",
  low_attendance: "Посещаемость ниже 50 %",
  exam_failed: "Экзамен не сдан",
} as const;

export const PERFORMANCE_BY = { faculty: "По факультетам", group: "По группам", subject: "По дисциплинам" } as const;
export const EXAM_KINDS = { exam: "Экзамен", test: "Тест" } as const;

type DebtReason = keyof typeof DEBT_REASONS;
type PerformanceBy = keyof typeof PERFORMANCE_BY;
type ExamKind = keyof typeof EXAM_KINDS;

export type ReportParams = {
  tab: ReportTab;
  facultyId?: number;
  groupId?: number;
  reason?: DebtReason;
  by: PerformanceBy;
  kind?: ExamKind;
  q?: string;
  page: number;
};

const oneOf = <T extends string>(map: Record<T, string>, v: string | undefined): T | undefined =>
  v !== undefined && Object.hasOwn(map, v) ? (v as T) : undefined;

/** Параметры отчёта из адресной строки; всё непонятное отбрасывается (как в списках админки). */
export function parseReportParams(sp: SP): ReportParams {
  const tabParam = spString(sp, "tab");
  const tab = REPORT_TABS.find((t) => t.key === tabParam)?.key ?? "students";
  return {
    tab,
    facultyId: spInt(sp, "faculty"),
    groupId: spInt(sp, "group"),
    reason: oneOf(DEBT_REASONS, spString(sp, "reason")),
    by: oneOf(PERFORMANCE_BY, spString(sp, "by")) ?? "faculty",
    kind: oneOf(EXAM_KINDS, spString(sp, "kind")),
    q: spString(sp, "q"),
    page: spPage(sp),
  };
}

// ---------------------------------------------------------------- модель отчёта

/** Как показать число: целое, с одним или двумя знаками. Текст — как есть. */
export type ColumnFormat = "int" | "dec1" | "dec2";
export type ReportColumn = { key: string; header: string; format?: ColumnFormat };
export type ReportCell = string | number | null;
export type ReportRow = { id: string | number; cells: Record<string, ReportCell> };
export type ReportTable = { title: string; columns: ReportColumn[]; rows: ReportRow[] };
export type ReportStat = { label: string; value: ReportCell; format?: ColumnFormat; hint?: string };

export type Report = {
  tab: ReportTab;
  title: string;
  stats: ReportStat[];
  /** Дополнительная таблица над основной (топ-10 в рейтинге), без пагинации. */
  extra?: ReportTable;
  main: ReportTable & { total: number; page: number };
};

type Mode = "page" | "all";

// ---------------------------------------------------------------- выборка, страница и итоги за один проход

type Aggs = Record<string, Prisma.Sql>;

/**
 * source — SELECT без ORDER BY; order — по колонкам source; aggs — выражения над всей выборкой
 * («src»), например count(DISTINCT student_id). Страница за последней приводится к последней.
 */
async function paged<R extends Record<string, unknown>>(
  source: Prisma.Sql,
  order: Prisma.Sql,
  aggs: Aggs,
  mode: Mode,
  page: number,
): Promise<{ rows: R[]; total: number; page: number; aggs: Record<string, number | null> }> {
  const aggCols = Object.entries(aggs).map(([k, sql]) => Prisma.sql`, (SELECT ${sql} FROM src)::float8 AS ${Prisma.raw(`"_${k}"`)}`);
  const aggList = Prisma.join(aggCols, " ");
  const pick = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.keys(aggs).map((k) => [k, row[`_${k}`] === null ? null : Number(row[`_${k}`])]));

  const run = (p: number) =>
    prisma.$queryRaw<(R & Record<string, unknown>)[]>(Prisma.sql`
      WITH src AS MATERIALIZED (${source})
      SELECT src.*, (SELECT count(*) FROM src)::int AS "_total" ${aggList}
        FROM src ORDER BY ${order}
      ${mode === "page" ? Prisma.sql`LIMIT ${PAGE_SIZE} OFFSET ${(p - 1) * PAGE_SIZE}` : Prisma.empty}`);

  let current = mode === "page" ? Math.max(1, page) : 1;
  let rows = await run(current);
  if (rows.length === 0) {
    // Пустая страница: либо выборка пуста, либо номер страницы за последней. Итоги — отдельным запросом.
    const [head] = await prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
      WITH src AS MATERIALIZED (${source}) SELECT (SELECT count(*) FROM src)::int AS "_total" ${aggList}`);
    const total = Number(head._total);
    if (total === 0 || mode === "all") return { rows: [], total, page: 1, aggs: pick(head) };
    current = clampPage(current, total, PAGE_SIZE);
    rows = await run(current);
  }
  const first = rows[0];
  return { rows, total: Number(first._total), page: current, aggs: pick(first) };
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const where = (conds: Prisma.Sql[]) => (conds.length ? Prisma.sql`WHERE ${Prisma.join(conds, " AND ")}` : Prisma.empty);
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

// ---------------------------------------------------------------- 1. студенты по факультетам, специальностям, группам

async function studentsReport(p: ReportParams, mode: Mode): Promise<Report> {
  const conds = [Prisma.sql`NOT is_archived`];
  if (p.facultyId) conds.push(Prisma.sql`faculty_id = ${p.facultyId}`);
  if (p.groupId) conds.push(Prisma.sql`group_id = ${p.groupId}`);
  const r = await paged<{ student_id: number; full_name: string; card_no: string; group_name: string; specialty_name: string; faculty_name: string; status: string }>(
    Prisma.sql`SELECT student_id, full_name, card_no, group_id, group_name, specialty_name, faculty_name, status
                 FROM v_student_card ${where(conds)}`,
    Prisma.sql`faculty_name, specialty_name, group_name, full_name, student_id`,
    {
      groups: Prisma.sql`count(DISTINCT group_id)`,
      specialties: Prisma.sql`count(DISTINCT specialty_name)`,
      studying: Prisma.sql`count(*) FILTER (WHERE status = 'studying')`,
    },
    mode,
    p.page,
  );
  return {
    tab: "students",
    title: "Список студентов по факультетам, специальностям и группам",
    stats: [
      { label: "Студентов", value: r.total, format: "int", hint: `учатся: ${r.aggs.studying ?? 0}` },
      { label: "Групп", value: r.aggs.groups, format: "int" },
      { label: "Специальностей", value: r.aggs.specialties, format: "int" },
    ],
    main: {
      title: "Студенты",
      total: r.total,
      page: r.page,
      columns: [
        { key: "fullName", header: "ФИО" },
        { key: "cardNo", header: "№ студбилета" },
        { key: "group", header: "Группа" },
        { key: "specialty", header: "Специальность" },
        { key: "faculty", header: "Факультет" },
        { key: "status", header: "Статус" },
      ],
      rows: r.rows.map((x) => ({
        id: x.student_id,
        cells: {
          fullName: x.full_name,
          cardNo: x.card_no,
          group: x.group_name,
          specialty: x.specialty_name,
          faculty: x.faculty_name,
          status: STUDENT_STATUSES[x.status as keyof typeof STUDENT_STATUSES] ?? x.status,
        },
      })),
    },
  };
}

// ---------------------------------------------------------------- 2. рейтинг лучших и неуспевающие

/** Фильтр по факультету и группе для запросов, где есть student_id. */
function studentScope(column: Prisma.Sql, p: ReportParams): Prisma.Sql[] {
  const conds: Prisma.Sql[] = [];
  if (p.groupId) conds.push(Prisma.sql`${column} IN (SELECT id FROM students WHERE group_id = ${p.groupId})`);
  if (p.facultyId) {
    conds.push(Prisma.sql`${column} IN (SELECT st.id FROM students st JOIN groups g ON g.id = st.group_id
                                          JOIN specialties sp ON sp.id = g.specialty_id WHERE sp.faculty_id = ${p.facultyId})`);
  }
  return conds;
}

async function ratingReport(p: ReportParams, mode: Mode): Promise<Report> {
  // Топ-10: по всему университету — готовое представление v_top10_students; с фильтром — тот же рейтинг
  // v_student_rating в пределах факультета или группы (место остаётся общим по университету).
  const scope = studentScope(Prisma.sql`student_id`, p);
  const top = await prisma.$queryRaw<{ student_id: number; full_name: string; group_name: string; gpa: number; rank: number }[]>(
    scope.length
      ? Prisma.sql`SELECT student_id, full_name, group_name, gpa::float8 AS gpa, rank::int AS rank
                     FROM v_student_rating ${where(scope)} ORDER BY gpa DESC, full_name LIMIT 10`
      : Prisma.sql`SELECT student_id, full_name, group_name, gpa::float8 AS gpa, rank::int AS rank FROM v_top10_students`,
  );

  const conds = studentScope(Prisma.sql`student_id`, p);
  if (p.reason) conds.push(Prisma.sql`reason = ${p.reason}`);
  const r = await paged<{ student_id: number; course_id: number; full_name: string; group_name: string; subject_name: string; reason: string }>(
    Prisma.sql`SELECT student_id, course_id, full_name, group_name, subject_name, reason FROM v_academic_debts ${where(conds)}`,
    Prisma.sql`group_name, full_name, subject_name, reason`,
    { students: Prisma.sql`count(DISTINCT student_id)` },
    mode,
    p.page,
  );

  return {
    tab: "rating",
    title: "Рейтинг лучших студентов и список студентов с низкой успеваемостью",
    stats: [
      { label: "Студентов с задолженностями", value: r.aggs.students, format: "int" },
      { label: "Задолженностей", value: r.total, format: "int", hint: "по дисциплинам: балл, посещаемость, экзамен" },
      { label: "Лучший средний балл", value: top[0]?.gpa ?? null, format: "dec2" },
    ],
    extra: {
      title: "Топ-10 студентов",
      columns: [
        { key: "rank", header: "Место", format: "int" },
        { key: "fullName", header: "ФИО" },
        { key: "group", header: "Группа" },
        { key: "gpa", header: "Средний балл", format: "dec2" },
      ],
      rows: top.map((x) => ({
        id: x.student_id,
        cells: { rank: x.rank, fullName: x.full_name, group: x.group_name, gpa: num(x.gpa) },
      })),
    },
    main: {
      title: "Студенты с низкой успеваемостью и задолженностями",
      total: r.total,
      page: r.page,
      columns: [
        { key: "fullName", header: "ФИО" },
        { key: "group", header: "Группа" },
        { key: "subject", header: "Дисциплина" },
        { key: "reason", header: "Причина" },
      ],
      rows: r.rows.map((x) => ({
        id: `${x.student_id}-${x.course_id}-${x.reason}`,
        cells: {
          fullName: x.full_name,
          group: x.group_name,
          subject: x.subject_name,
          reason: DEBT_REASONS[x.reason as DebtReason] ?? x.reason,
        },
      })),
    },
  };
}

// ---------------------------------------------------------------- 3. посещаемость

async function attendanceReport(p: ReportParams, mode: Mode): Promise<Report> {
  const conds: Prisma.Sql[] = [];
  if (p.facultyId) conds.push(Prisma.sql`sp.faculty_id = ${p.facultyId}`);
  if (p.groupId) conds.push(Prisma.sql`a.group_id = ${p.groupId}`);
  const r = await paged<{ course_id: number; group_name: string; subject_name: string; teacher_name: string; lessons_count: number; attendance_percent: number | null }>(
    Prisma.sql`SELECT a.course_id, a.group_name, a.subject_name,
                      t.last_name || ' ' || t.first_name AS teacher_name,
                      a.lessons_count::int AS lessons_count, a.attendance_percent::float8 AS attendance_percent
                 FROM v_attendance_stats a
                 JOIN groups g ON g.id = a.group_id
                 JOIN specialties sp ON sp.id = g.specialty_id
                 JOIN teacher_subjects ts ON ts.id = a.course_id
                 JOIN teachers t ON t.id = ts.teacher_id
               ${where(conds)}`,
    Prisma.sql`group_name, subject_name, course_id`,
    {
      avg: Prisma.sql`round(avg(attendance_percent)::numeric, 1)`,
      low: Prisma.sql`count(*) FILTER (WHERE attendance_percent < 75)`,
      lessons: Prisma.sql`sum(lessons_count)`,
    },
    mode,
    p.page,
  );
  return {
    tab: "attendance",
    title: "Статистика посещаемости по группам и дисциплинам",
    stats: [
      { label: "Средняя посещаемость, %", value: r.aggs.avg, format: "dec1", hint: "среднее по курсам с отметками" },
      { label: "Курсов", value: r.total, format: "int", hint: `занятий: ${r.aggs.lessons ?? 0}` },
      { label: "Курсов ниже 75 %", value: r.aggs.low, format: "int" },
    ],
    main: {
      title: "Посещаемость по курсам",
      total: r.total,
      page: r.page,
      columns: [
        { key: "group", header: "Группа" },
        { key: "subject", header: "Дисциплина" },
        { key: "teacher", header: "Преподаватель" },
        { key: "lessons", header: "Занятий", format: "int" },
        { key: "percent", header: "Посещаемость, %", format: "dec1" },
      ],
      rows: r.rows.map((x) => ({
        id: x.course_id,
        cells: {
          group: x.group_name,
          subject: x.subject_name,
          teacher: x.teacher_name,
          lessons: x.lessons_count,
          percent: num(x.attendance_percent),
        },
      })),
    },
  };
}

// ---------------------------------------------------------------- 4. успеваемость по факультетам, группам, дисциплинам

const PERFORMANCE_KEY: Record<PerformanceBy, { id: Prisma.Sql; name: Prisma.Sql; header: string }> = {
  faculty: { id: Prisma.sql`f.id`, name: Prisma.sql`f.name`, header: "Факультет" },
  group: { id: Prisma.sql`g.id`, name: Prisma.sql`g.name`, header: "Группа" },
  subject: { id: Prisma.sql`ts.subject_id`, name: Prisma.sql`p.subject_name`, header: "Дисциплина" },
};

async function performanceReport(p: ReportParams, mode: Mode): Promise<Report> {
  const key = PERFORMANCE_KEY[p.by];
  const conds = [Prisma.sql`st.archived_at IS NULL`];
  if (p.facultyId) conds.push(Prisma.sql`f.id = ${p.facultyId}`);
  if (p.groupId) conds.push(Prisma.sql`g.id = ${p.groupId}`);
  const r = await paged<{ id: number; name: string; students: number; avg_grade: number | null; attendance: number | null; finals: number }>(
    Prisma.sql`SELECT ${key.id} AS id, ${key.name} AS name,
                      count(DISTINCT p.student_id)::int AS students,
                      round(avg(p.avg_grade), 2)::float8 AS avg_grade,
                      round(avg(p.attendance_percent), 1)::float8 AS attendance,
                      count(p.final_grade)::int AS finals
                 FROM v_student_performance p
                 JOIN students st ON st.id = p.student_id
                 JOIN groups g ON g.id = st.group_id
                 JOIN specialties sp ON sp.id = g.specialty_id
                 JOIN faculties f ON f.id = sp.faculty_id
                 JOIN teacher_subjects ts ON ts.id = p.course_id
               ${where(conds)}
                GROUP BY 1, 2`,
    Prisma.sql`name, id`,
    { best: Prisma.sql`max(avg_grade)`, worst: Prisma.sql`min(avg_grade)` },
    mode,
    p.page,
  );
  return {
    tab: "performance",
    title: `Успеваемость: ${PERFORMANCE_BY[p.by].toLowerCase()}`,
    stats: [
      { label: "Строк в отчёте", value: r.total, format: "int", hint: PERFORMANCE_BY[p.by].toLowerCase() },
      { label: "Лучший средний балл", value: r.aggs.best, format: "dec2" },
      { label: "Худший средний балл", value: r.aggs.worst, format: "dec2" },
    ],
    main: {
      title: PERFORMANCE_BY[p.by],
      total: r.total,
      page: r.page,
      columns: [
        { key: "name", header: key.header },
        { key: "students", header: "Студентов", format: "int" },
        { key: "avg", header: "Средний балл", format: "dec2" },
        { key: "attendance", header: "Посещаемость, %", format: "dec1" },
        { key: "finals", header: "Итоговых оценок", format: "int" },
      ],
      rows: r.rows.map((x) => ({
        id: x.id,
        cells: { name: x.name, students: x.students, avg: num(x.avg_grade), attendance: num(x.attendance), finals: x.finals },
      })),
    },
  };
}

// ---------------------------------------------------------------- 5. результаты экзаменов

async function examsReport(p: ReportParams, mode: Mode): Promise<Report> {
  const conds: Prisma.Sql[] = [];
  if (p.facultyId) conds.push(Prisma.sql`sp.faculty_id = ${p.facultyId}`);
  if (p.groupId) conds.push(Prisma.sql`ts.group_id = ${p.groupId}`);
  if (p.kind) conds.push(Prisma.sql`x.kind = ${p.kind}`);
  const r = await paged<{ exam_id: number; title: string; kind: string; subject_name: string; group_name: string; students_count: number; attempts_count: number; avg_score: number | null; pass_rate: number | null }>(
    Prisma.sql`SELECT x.exam_id, x.title, x.kind, sj.name AS subject_name, g.name AS group_name,
                      x.students_count::int AS students_count, x.attempts_count::int AS attempts_count,
                      x.avg_score::float8 AS avg_score, x.pass_rate::float8 AS pass_rate
                 FROM v_exam_results_summary x
                 JOIN teacher_subjects ts ON ts.id = x.course_id
                 JOIN groups g ON g.id = ts.group_id
                 JOIN specialties sp ON sp.id = g.specialty_id
                 JOIN subjects sj ON sj.id = ts.subject_id
               ${where(conds)}`,
    Prisma.sql`group_name, title, exam_id`,
    {
      attempts: Prisma.sql`sum(attempts_count)`,
      passRate: Prisma.sql`round(avg(pass_rate)::numeric, 1)`,
    },
    mode,
    p.page,
  );
  return {
    tab: "exams",
    title: "Результаты экзаменов и тестов",
    stats: [
      { label: "Тестов и экзаменов", value: r.total, format: "int" },
      { label: "Завершённых попыток", value: r.aggs.attempts ?? 0, format: "int" },
      { label: "Сдали в среднем, %", value: r.aggs.passRate, format: "dec1", hint: "доля сдавших, среднее по тестам" },
    ],
    main: {
      title: "Тесты и экзамены",
      total: r.total,
      page: r.page,
      columns: [
        { key: "title", header: "Название" },
        { key: "kind", header: "Вид" },
        { key: "subject", header: "Дисциплина" },
        { key: "group", header: "Группа" },
        { key: "students", header: "Студентов", format: "int" },
        { key: "attempts", header: "Попыток", format: "int" },
        { key: "avg", header: "Средний результат, %", format: "dec1" },
        { key: "passed", header: "Сдали, %", format: "dec1" },
      ],
      rows: r.rows.map((x) => ({
        id: x.exam_id,
        cells: {
          title: x.title,
          kind: EXAM_KINDS[x.kind as ExamKind] ?? x.kind,
          subject: x.subject_name,
          group: x.group_name,
          students: x.students_count,
          attempts: x.attempts_count,
          avg: num(x.avg_score),
          passed: num(x.pass_rate),
        },
      })),
    },
  };
}

// ---------------------------------------------------------------- 6. нагрузка преподавателей

async function loadReport(p: ReportParams, mode: Mode): Promise<Report> {
  const conds: Prisma.Sql[] = [];
  if (p.q) conds.push(Prisma.sql`(l.full_name ILIKE ${likePattern(p.q)} OR t.department ILIKE ${likePattern(p.q)})`);
  const r = await paged<{ teacher_id: number; period_id: number; full_name: string; department: string; position: string; year_start: number; term: string; courses_count: number; groups_count: number; hours_total: number }>(
    Prisma.sql`SELECT l.teacher_id, l.period_id, l.full_name, t.department, t.position, ap.year_start, ap.term,
                      l.courses_count::int AS courses_count, l.groups_count::int AS groups_count,
                      l.hours_total::int AS hours_total
                 FROM v_teacher_load l
                 JOIN teachers t ON t.id = l.teacher_id
                 JOIN academic_periods ap ON ap.id = l.period_id
               ${where(conds)}`,
    Prisma.sql`year_start DESC, term, hours_total DESC, full_name, teacher_id`,
    {
      teachers: Prisma.sql`count(DISTINCT teacher_id)`,
      hours: Prisma.sql`sum(hours_total)`,
      avgHours: Prisma.sql`round(avg(hours_total)::numeric, 1)`,
    },
    mode,
    p.page,
  );
  return {
    tab: "load",
    title: "Учебная нагрузка преподавателей",
    stats: [
      { label: "Преподавателей", value: r.aggs.teachers, format: "int" },
      { label: "Часов всего", value: r.aggs.hours ?? 0, format: "int" },
      { label: "Часов в среднем", value: r.aggs.avgHours, format: "dec1", hint: "на преподавателя за семестр" },
    ],
    main: {
      title: "Нагрузка по семестрам",
      total: r.total,
      page: r.page,
      columns: [
        { key: "fullName", header: "Преподаватель" },
        { key: "department", header: "Кафедра" },
        { key: "position", header: "Должность" },
        { key: "period", header: "Семестр" },
        { key: "courses", header: "Курсов", format: "int" },
        { key: "groups", header: "Групп", format: "int" },
        { key: "hours", header: "Часов", format: "int" },
      ],
      rows: r.rows.map((x) => ({
        id: `${x.teacher_id}-${x.period_id}`,
        cells: {
          fullName: x.full_name,
          department: x.department,
          position: x.position,
          period: periodLabel(x.year_start, x.term),
          courses: x.courses_count,
          groups: x.groups_count,
          hours: x.hours_total,
        },
      })),
    },
  };
}

// ---------------------------------------------------------------- вход

const BUILDERS: Record<ReportTab, (p: ReportParams, mode: Mode) => Promise<Report>> = {
  students: studentsReport,
  rating: ratingReport,
  attendance: attendanceReport,
  performance: performanceReport,
  exams: examsReport,
  load: loadReport,
};

/** Отчёт вкладки p.tab: mode "page" — 25 строк страницы p.page, "all" — вся выборка (выгрузка). */
export function getReport(p: ReportParams, mode: Mode = "page"): Promise<Report> {
  return BUILDERS[p.tab](p, mode);
}

const tableSection = (title: string, t: ReportTable): CsvSection => ({
  title,
  header: t.columns.map((c) => c.header),
  rows: t.rows.map((r) => t.columns.map((c) => r.cells[c.key])),
});

/** Разделы CSV: дополнительная таблица (если есть) и основная, вся выборка. */
export function reportSections(report: Report): CsvSection[] {
  return [
    ...(report.extra ? [tableSection(report.extra.title, report.extra)] : []),
    tableSection(`${report.title}. ${report.main.title}`, report.main),
  ];
}

/** Имя файла выгрузки: «report-students-2026-12-10.csv» (латиница — для всех браузеров и ОС). */
export const reportFileName = (tab: ReportTab, today: string) => `report-${tab}-${today}.csv`;

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { PAGE_SIZE, clampPage } from "@/lib/search-params";
import { STUDENT_STATUSES, isStudentStatus, type StudentStatus } from "./constants";

export type StudentRow = {
  id: number;
  fullName: string;
  cardNo: string;
  groupName: string;
  facultyName: string;
  status: StudentStatus;
  isArchived: boolean;
};

export type StudentListParams = {
  q?: string;
  facultyId?: number;
  groupId?: number;
  status?: StudentStatus;
  archived: boolean;
  page: number;
};

/** Знаки LIKE (% _ \) в запросе пользователя — обычные символы, а не шаблон. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

function whereOf(p: StudentListParams): Prisma.Sql {
  const conds: Prisma.Sql[] = [p.archived ? Prisma.sql`s.archived_at IS NOT NULL` : Prisma.sql`s.archived_at IS NULL`];
  const q = (p.q ?? "").trim().replace(/\s+/g, " ");
  if (q) {
    const like = likePattern(q);
    // Поиск по ФИО — ровно по выражению индекса students_fio_trgm_idx (миграция 0007, pg_trgm GIN):
    // только тогда планировщик берёт индекс. Искать по v_student_card.full_name нельзя — там другое
    // выражение, и индекс не сработает. Номер студбилета — отдельным подзапросом: условие «ФИО OR
    // card_no» целиком индексом не обслужить, а так по ФИО индекс работает, а card_no на таблице в
    // несколько тысяч строк проверяется за миллисекунды.
    conds.push(Prisma.sql`s.id IN (
      SELECT id FROM students
       WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE ${like}
      UNION
      SELECT id FROM students WHERE card_no ILIKE ${like}
    )`);
  }
  if (p.groupId) conds.push(Prisma.sql`s.group_id = ${p.groupId}`);
  if (p.facultyId) conds.push(Prisma.sql`sp.faculty_id = ${p.facultyId}`);
  if (p.status) conds.push(Prisma.sql`s.status = ${p.status}`);
  return Prisma.join(conds, " AND ");
}

const fromJoins = Prisma.sql`
  FROM students s
  JOIN groups g ON g.id = s.group_id
  JOIN specialties sp ON sp.id = g.specialty_id
  JOIN faculties f ON f.id = sp.faculty_id`;

/** Запрос одной страницы. Вынесен отдельно, чтобы тест мог сделать EXPLAIN именно его. */
export function studentsPageSql(p: StudentListParams, page: number): Prisma.Sql {
  return Prisma.sql`
    SELECT s.id, s.last_name, s.first_name, s.middle_name, s.card_no, s.status, s.archived_at,
           g.name AS group_name, f.name AS faculty_name
    ${fromJoins}
    WHERE ${whereOf(p)}
    ORDER BY s.last_name, s.first_name, s.id
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
}

type Row = {
  id: number;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  card_no: string;
  status: string;
  archived_at: Date | null;
  group_name: string;
  faculty_name: string;
};

/**
 * Студенты одной страницы (PAGE_SIZE) и общее число под фильтр. Страницу за последней приводим к
 * последней (clampPage) прямо здесь: страница списка не делает второй запрос и показывает верный номер.
 */
export async function listStudents(p: StudentListParams): Promise<{ rows: StudentRow[]; total: number; page: number }> {
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>(
    Prisma.sql`SELECT count(*) AS count ${fromJoins} WHERE ${whereOf(p)}`,
  );
  const total = Number(count);
  const page = clampPage(p.page, total, PAGE_SIZE);

  const rows = total === 0 ? [] : await prisma.$queryRaw<Row[]>(studentsPageSql(p, page));
  return {
    total,
    page,
    rows: rows.map((r) => ({
      id: r.id,
      fullName: [r.last_name, r.first_name, r.middle_name].filter(Boolean).join(" "),
      cardNo: r.card_no,
      groupName: r.group_name,
      facultyName: r.faculty_name,
      status: r.status as StudentStatus,
      isArchived: r.archived_at !== null,
    })),
  };
}

export type StudentCard = {
  card: {
    studentId: number;
    fullName: string;
    cardNo: string;
    groupId: number;
    groupName: string;
    specialtyName: string;
    facultyId: number;
    facultyName: string;
    status: StudentStatus;
    admissionYear: number;
    isArchived: boolean;
    birthDate: Date;
    phone: string;
    email: string;
    archivedAt: Date | null;
    /** Для кнопки «Изменить» (диалог из списка студентов). */
    lastName: string;
    firstName: string;
    middleName: string | null;
  };
  /** fn_student_gpa; null, пока нет оценок. */
  gpa: number | null;
  /** v_student_performance: по строке на курс. */
  performance: {
    courseId: number;
    subjectName: string;
    avgGrade: number | null;
    attendancePercent: number | null;
    finalGrade: number | null;
  }[];
  /** v_academic_debts: по строке на пару (курс, причина). */
  debts: { courseId: number; subjectName: string; reason: "low_grade" | "low_attendance" | "exam_failed" }[];
  /** Новые сверху. */
  history: { at: Date; kind: "status" | "group" | "archive"; text: string }[];
};

type CardRow = {
  student_id: number;
  full_name: string;
  card_no: string;
  group_id: number;
  group_name: string;
  specialty_name: string;
  faculty_id: number;
  faculty_name: string;
  status: string;
  admission_year: number;
  is_archived: boolean;
  birth_date: Date;
  phone: string;
  email: string;
  archived_at: Date | null;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  gpa: string | number | null;
};

type PerfRow = {
  course_id: number;
  subject_name: string;
  avg_grade: string | number | null;
  attendance_percent: string | number | null;
  final_grade: string | number | null;
};

/** old_value/new_value — отдельные колонки: статус, название группы или archived/restored (в archive — в new_value). */
type HistoryRow = {
  at: Date;
  kind: "status" | "group" | "archive";
  old_value: string | null;
  new_value: string | null;
  ord: number;
};

const num = (v: string | number | null) => (v === null ? null : Number(v));
const statusLabel = (s: string) => (isStudentStatus(s) ? STUDENT_STATUSES[s] : s);

/**
 * Всё для карточки студента. null — такого студента нет. История — из student_status_history и
 * audit_logs (смена группы и архива), новые сверху; при равном времени — более поздняя запись выше.
 */
export async function getStudentCard(id: number): Promise<StudentCard | null> {
  const [row] = await prisma.$queryRaw<CardRow[]>(Prisma.sql`
    SELECT c.*, s.birth_date, s.phone, s.email, s.archived_at, s.last_name, s.first_name, s.middle_name,
           fn_student_gpa(s.id) AS gpa
      FROM v_student_card c
      JOIN students s ON s.id = c.student_id
     WHERE c.student_id = ${id}`);
  if (!row) return null;

  const [performance, debts, history] = await Promise.all([
    prisma.$queryRaw<PerfRow[]>(Prisma.sql`
      SELECT course_id, subject_name, avg_grade, attendance_percent, final_grade
        FROM v_student_performance WHERE student_id = ${id}
       ORDER BY subject_name, course_id`),
    prisma.$queryRaw<{ course_id: number; subject_name: string; reason: string }[]>(Prisma.sql`
      SELECT course_id, subject_name, reason FROM v_academic_debts WHERE student_id = ${id}
       ORDER BY subject_name, course_id, reason`),
    prisma.$queryRaw<HistoryRow[]>(Prisma.sql`
      SELECT h.changed_at AS at, 'status'::text AS kind, h.id::bigint AS ord,
             h.old_status AS old_value, h.new_status AS new_value
        FROM student_status_history h WHERE h.student_id = ${id}
      UNION ALL
      SELECT a.created_at, 'group', a.id::bigint,
             coalesce(og.name, '?'), coalesce(ng.name, '?')
        FROM audit_logs a
        LEFT JOIN groups og ON og.id = (a.old_data ->> 'group_id')::integer
        LEFT JOIN groups ng ON ng.id = (a.new_data ->> 'group_id')::integer
       WHERE a.table_name = 'students' AND a.operation = 'UPDATE' AND a.record_id = ${id}
         AND a.old_data ->> 'group_id' IS DISTINCT FROM a.new_data ->> 'group_id'
      UNION ALL
      SELECT a.created_at, 'archive', a.id::bigint,
             NULL, CASE WHEN a.new_data ->> 'archived_at' IS NULL THEN 'restored' ELSE 'archived' END
        FROM audit_logs a
       WHERE a.table_name = 'students' AND a.operation = 'UPDATE' AND a.record_id = ${id}
         AND a.old_data ->> 'archived_at' IS DISTINCT FROM a.new_data ->> 'archived_at'
       ORDER BY at DESC, ord DESC`),
  ]);

  return {
    card: {
      studentId: row.student_id,
      fullName: row.full_name,
      cardNo: row.card_no,
      groupId: row.group_id,
      groupName: row.group_name,
      specialtyName: row.specialty_name,
      facultyId: row.faculty_id,
      facultyName: row.faculty_name,
      status: row.status as StudentStatus,
      admissionYear: row.admission_year,
      isArchived: row.is_archived,
      birthDate: row.birth_date,
      phone: row.phone,
      email: row.email,
      archivedAt: row.archived_at,
      lastName: row.last_name,
      firstName: row.first_name,
      middleName: row.middle_name,
    },
    gpa: num(row.gpa),
    performance: performance.map((p) => ({
      courseId: p.course_id,
      subjectName: p.subject_name,
      avgGrade: num(p.avg_grade),
      attendancePercent: num(p.attendance_percent),
      finalGrade: num(p.final_grade),
    })),
    debts: debts.map((d) => ({ courseId: d.course_id, subjectName: d.subject_name, reason: d.reason as StudentCard["debts"][number]["reason"] })),
    history: history.map((h) => ({
      at: h.at,
      kind: h.kind,
      text:
        h.kind === "status"
          ? `Статус: ${[h.old_value, h.new_value].filter((v) => v !== null).map(statusLabel).join(" → ")}`
          : h.kind === "group"
            ? `Перевод: ${h.old_value} → ${h.new_value}`
            : h.new_value === "archived"
              ? "Отправлен в архив"
              : "Восстановлен из архива",
    })),
  };
}

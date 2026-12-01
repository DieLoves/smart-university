import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { PAGE_SIZE, clampPage } from "@/lib/search-params";
import type { StudentStatus } from "./schemas";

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
  const page = clampPage(p.page, total);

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

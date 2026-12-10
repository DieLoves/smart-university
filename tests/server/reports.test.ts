import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { csvCell, toCsv } from "@/server/reports/csv";
import { REPORT_TABS, getReport, parseReportParams, reportSections } from "@/server/reports/queries";
import { ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const current = vi.hoisted(() => ({ user: null as null | { id: number; role: string } }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => current.user }));

let w: World;
let w2: World;
let facultyId: number;
let teacherName: string;
let examId: number;

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    w2 = await makeWorld(c);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  const { rows } = await ownerPool.query<{ faculty_id: number; teacher: string }>(
    `SELECT sp.faculty_id, (SELECT last_name FROM teachers WHERE id = $2) AS teacher
       FROM groups g JOIN specialties sp ON sp.id = g.specialty_id WHERE g.id = $1`,
    [w.group.id, w.teacher.id],
  );
  facultyId = rows[0].faculty_id;
  teacherName = rows[0].teacher;

  // A failing control grade (a debt and a rating entry) and an exam of the course, made by its teacher.
  const t = await ownerPool.connect();
  try {
    await t.query("BEGIN");
    await t.query("SELECT set_config('app.user_id', $1, true)", [String(w.teacher.userId)]);
    await t.query(
      `INSERT INTO grades (course_id, student_id, kind, value, comment, created_by)
       VALUES ($1, $2, 'control', 2, 'Контрольная', $3), ($1, $4, 'control', 5, 'Контрольная', $3)`,
      [w.course.id, w.students[0].id, w.teacher.userId, w.students[1].id],
    );
    const exam = await t.query<{ id: number }>(
      `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, created_by)
       VALUES ($1, 'test', 'Отчётный тест', 30, 60, $2) RETURNING id`,
      [w.course.id, w.teacher.userId],
    );
    examId = exam.rows[0].id;
    await t.query("COMMIT");
  } catch (e) {
    await t.query("ROLLBACK");
    throw e;
  } finally {
    t.release();
  }
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica"); // cleanup bypasses the guards, like removeWorlds
    await c.query("DELETE FROM exams WHERE id = $1", [examId]);
    await removeWorlds(c, [w, w2]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

const report = (sp: Record<string, string>, mode: "page" | "all" = "page") => getReport(parseReportParams(sp), mode);

describe("reports", () => {
  it("every report returns rows for the world's faculty", async () => {
    const faculty = String(facultyId);
    const students = await report({ tab: "students", faculty });
    expect(students.main.total).toBe(3);
    expect(students.stats[0].value).toBe(3);

    const rating = await report({ tab: "rating", faculty });
    expect(rating.extra?.rows.map((r) => r.cells.gpa)).toEqual([5, 2]);
    expect(rating.main.rows.map((r) => r.cells.reason)).toContain("Средний балл ниже 3");

    const attendance = await report({ tab: "attendance", faculty });
    expect(attendance.main.rows).toHaveLength(1);

    const performance = await report({ tab: "performance", faculty, by: "group" });
    expect(performance.main.rows).toHaveLength(1);
    expect(performance.main.rows[0].cells.students).toBe(3);

    const exams = await report({ tab: "exams", faculty });
    expect(exams.main.rows.map((r) => r.cells.title)).toEqual(["Отчётный тест"]);

    const load = await report({ tab: "load", q: teacherName });
    expect(load.main.rows).toHaveLength(1);
    expect(load.main.rows[0].cells.courses).toBe(1);
  });

  it("a filter narrows the selection", async () => {
    const faculty = String(facultyId);
    expect((await report({ tab: "students", faculty, group: String(w.otherGroup.id) })).main.total).toBe(0);
    expect((await report({ tab: "rating", faculty, reason: "exam_failed" })).main.total).toBe(0);
    expect((await report({ tab: "exams", faculty, kind: "exam" })).main.total).toBe(0);
    const all = await report({ tab: "students" });
    expect(all.main.total).toBeGreaterThan(3);
  });

  it("an unknown tab or filter value is ignored, a page past the end shows the last page", async () => {
    const p = parseReportParams({ tab: "nope", reason: "x", by: "y", kind: "z", page: "abc" });
    expect(p).toMatchObject({ tab: "students", reason: undefined, by: "faculty", kind: undefined, page: 1 });
    const late = await report({ tab: "students", faculty: String(facultyId), page: "40" });
    expect(late.main.page).toBe(1);
    expect(late.main.rows).toHaveLength(3);
  });

  it("the CSV export has the whole selection with the extra table first", async () => {
    const r = await report({ tab: "rating", faculty: String(facultyId) }, "all");
    const sections = reportSections(r);
    expect(sections.map((s) => s.title)).toEqual([
      "Топ-10 студентов",
      "Рейтинг лучших студентов и список студентов с низкой успеваемостью. Студенты с низкой успеваемостью и задолженностями",
    ]);
    expect(sections[0].header).toEqual(["Место", "ФИО", "Группа", "Средний балл"]);
  });

  it("all tabs build without filters", async () => {
    for (const t of REPORT_TABS) {
      const r = await report({ tab: t.key });
      expect(r.tab).toBe(t.key);
      expect(r.stats).toHaveLength(3);
    }
  });
});

describe("toCsv", () => {
  it("starts with a BOM and escapes ;, quotes and line breaks", () => {
    const csv = toCsv([{ title: "Отчёт", header: ["Имя", "Балл"], rows: [["Иванов; Пётр", 4.5], ['Он сказал "да"', null], ["две\nстроки", 3]] }]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe('\uFEFFОтчёт\r\nИмя;Балл\r\n"Иванов; Пётр";4,5\r\n"Он сказал ""да""";\r\n"две\nстроки";3\r\n');
  });

  it("separates sections with an empty line", () => {
    const csv = toCsv([
      { title: "A", header: ["x"], rows: [[1]] },
      { title: "B", header: ["y"], rows: [] },
    ]);
    expect(csv).toBe("\uFEFFA\r\nx\r\n1\r\n\r\nB\r\ny\r\n");
    expect(csvCell(undefined)).toBe("");
  });
});

describe("export route", () => {
  const url = (q: string) => new Request(`http://localhost/admin/reports/export?${q}`);

  it("refuses without a session (401) and for a non-administrator (403)", async () => {
    const { GET } = await import("@/app/(app)/admin/reports/export/route");
    current.user = null;
    expect((await GET(url("tab=students"))).status).toBe(401);
    current.user = { id: w.teacher.userId, role: "teacher" };
    expect((await GET(url("tab=students"))).status).toBe(403);
  });

  it("gives the administrator a CSV attachment of the current filter", async () => {
    const { GET } = await import("@/app/(app)/admin/reports/export/route");
    current.user = { id: w.adminUserId, role: "admin" };
    const res = await GET(url(`tab=students&faculty=${facultyId}&page=2`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="report-students-\d{4}-\d{2}-\d{2}\.csv"$/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(body.startsWith("\uFEFFСписок студентов по факультетам")).toBe(true);
    // header + 3 students of the faculty, whatever the page parameter was
    expect(body.trim().split("\r\n")).toHaveLength(5);
  });
});

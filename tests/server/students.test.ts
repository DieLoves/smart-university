import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { prisma, type Actor } from "@/server/db";
import { listStudents, studentsPageSql } from "@/server/students/queries";
import { STUDENT_STATUSES } from "@/server/students/constants";
import { studentSchema } from "@/server/students/schemas";
import { saveStudent } from "@/server/students/service";
import {
  archiveStudentAction,
  restoreStudentAction,
  saveStudentAction,
  setStudentStatusAction,
  transferStudentAction,
} from "@/server/students/actions";
import { getStudentCard } from "@/server/students/queries";
import { archiveStudent, restoreStudent, setStudentStatus, transferStudent } from "@/server/students/service";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deleteStudentAction } from "@/server/students/actions";
import { deleteStudent } from "@/server/students/service";
import { PAGE_SIZE } from "@/lib/search-params";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
const low = tag.toLowerCase();
let admin: Actor;
let teacher: Actor;
let w: World;
let groupName = "";
let facultyId = 0;
let facultyName = "";
// Tag of the factory world (differs from `tag`): its students are named «Студентов-N-<wtag>».
let wtag = "";

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  session.userId = u.id;

  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    // 27 more students in the other group: more than one page.
    await c.query(
      `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
       SELECT $1, 'Пагин' || $2 || lpad(i::text, 2, '0'), 'Тест', DATE '2005-05-05', '+77020000001',
              'p' || i || '.' || $2 || '@students.test', 'PG-' || $2 || '-' || i, 2026
         FROM generate_series(1, 27) AS i`,
      [w.otherGroup.id, tag],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
  const g = await prisma.group.findUniqueOrThrow({
    where: { id: w.group.id },
    select: { name: true, specialty: { select: { facultyId: true, faculty: { select: { name: true } } } } },
  });
  groupName = g.name;
  const first = await prisma.student.findUniqueOrThrow({ where: { id: w.students[0].id }, select: { cardNo: true } });
  wtag = first.cardNo.split("-")[1];
  facultyId = g.specialty.facultyId;
  facultyName = g.specialty.faculty.name;
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    const extra = `%${tag}%`;
    await c.query("DELETE FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE card_no LIKE $1 OR last_name LIKE $1)", [extra]);
    await c.query("DELETE FROM student_status_history WHERE student_id IN (SELECT id FROM students WHERE card_no LIKE $1 OR last_name LIKE $1)", [extra]);
    await c.query("DELETE FROM students WHERE card_no LIKE $1 OR last_name LIKE $1", [extra]);
    await removeWorlds(c, [w]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

const form = (fields: Record<string, string | number | undefined>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.set(k, String(v));
  return fd;
};

const base = { archived: false, page: 1 } as const;
const idsOf = (r: { rows: { id: number }[] }) => r.rows.map((x) => x.id).sort((a, b) => a - b);
const worldIds = () => w.students.map((s) => s.id).sort((a, b) => a - b);

const input = (over: Partial<Parameters<typeof saveStudent>[1]> = {}) => ({
  lastName: `Новиков${tag}`,
  firstName: "Пётр",
  middleName: "Иванович",
  birthDate: new Date("2006-03-04"),
  phone: "+77015550000",
  email: `nov.${low}@students.test`,
  cardNo: `N-${tag}-1`,
  groupId: w.group.id,
  admissionYear: 2026,
  ...over,
});

describe("students list", () => {
  it('search "  иванов " finds Иванов: case and spaces do not matter', async () => {
    const res = await listStudents({ ...base, q: `  СТУДЕНТОВ-1-${wtag.toLowerCase()} ` });
    expect(res.total).toBe(1);
    expect(res.rows[0]).toMatchObject({
      id: w.students[0].id,
      fullName: `Студентов-1-${wtag} Студент`,
      cardNo: `C-${wtag}-1`,
      groupName,
      status: "studying",
      isArchived: false,
    });
    expect(res.rows[0].facultyName).toBe(facultyName);
  });

  it("search by full name with spaces matches the trigram expression", async () => {
    const res = await listStudents({ ...base, q: `студентов-2-${wtag.toLowerCase()} студент` });
    expect(idsOf(res)).toEqual([w.students[1].id]);
  });

  it("search by card number", async () => {
    const res = await listStudents({ ...base, q: `c-${wtag.toLowerCase()}-3` });
    expect(idsOf(res)).toEqual([w.students[2].id]);
  });

  it("LIKE wildcards in the query are literal", async () => {
    expect((await listStudents({ ...base, q: "%" })).total).toBe(0);
    expect((await listStudents({ ...base, q: "_" })).total).toBe(0);
  });

  it("filter by group and status", async () => {
    await ownerPool.query("UPDATE students SET status = 'academic_leave' WHERE id = $1", [w.students[0].id]);
    expect(idsOf(await listStudents({ ...base, groupId: w.group.id }))).toEqual(worldIds());
    expect(idsOf(await listStudents({ ...base, groupId: w.group.id, status: "academic_leave" }))).toEqual([
      w.students[0].id,
    ]);
    expect((await listStudents({ ...base, groupId: w.group.id, status: "expelled" })).total).toBe(0);
    // Faculty filter: both groups of the world.
    expect((await listStudents({ ...base, facultyId })).total).toBe(3 + 27);
    // The group of another faculty gives nothing.
    expect((await listStudents({ ...base, facultyId: facultyId + 1_000_000, groupId: w.group.id })).total).toBe(0);
  });

  it("archived flag switches lists", async () => {
    await ownerPool.query("UPDATE students SET archived_at = now() WHERE id = $1", [w.students[1].id]);
    const q = `-${wtag.toLowerCase()}`;
    const live = await listStudents({ ...base, q, groupId: w.group.id });
    const archived = await listStudents({ ...base, q, groupId: w.group.id, archived: true });
    expect(idsOf(live)).toEqual([w.students[0].id, w.students[2].id].sort((a, b) => a - b));
    expect(archived.rows.map((r) => [r.id, r.isArchived])).toEqual([[w.students[1].id, true]]);
  });

  it("sorts by surname and pages by PAGE_SIZE", async () => {
    const first = await listStudents({ ...base, q: `Пагин${tag}` });
    expect(first.total).toBe(27);
    expect(first.rows).toHaveLength(PAGE_SIZE);
    const names = first.rows.map((r) => r.fullName);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "ru")));
    const second = await listStudents({ ...base, q: `Пагин${tag}`, page: 2 });
    expect(second.rows).toHaveLength(2);
    expect(second.page).toBe(2);
  });

  it("page beyond the end returns the last page", async () => {
    const res = await listStudents({ ...base, q: `Пагин${tag}`, page: 9999 });
    expect(res.page).toBe(2);
    expect(res.rows).toHaveLength(2);
    const empty = await listStudents({ ...base, q: `нет-такого-${low}`, page: 5 });
    expect(empty).toMatchObject({ rows: [], total: 0, page: 1 });
  });

  it("query plan uses students_fio_trgm_idx", async () => {
    const sql = studentsPageSql({ ...base, q: "иван" }, 1);
    const plan = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
      // On a tiny table the planner would otherwise walk students_pkey to the sort order instead of the GIN index.
      await tx.$executeRaw`SET LOCAL enable_indexscan = off`;
      return tx.$queryRaw<{ "QUERY PLAN": string }[]>(Prisma.sql`EXPLAIN ${sql}`);
    });
    expect(plan.map((r) => r["QUERY PLAN"]).join("\n")).toContain("students_fio_trgm_idx");
  });
});

describe("student writes", () => {
  it("studentSchema: trims, dates, year and group", () => {
    const ok = studentSchema.parse({
      lastName: "  Ли ",
      firstName: "Анна",
      middleName: " ",
      birthDate: "2005-02-28",
      phone: "+77010000000",
      email: "A@B.KZ",
      cardNo: " X-1 ",
      groupId: "5",
      admissionYear: "2024",
    });
    expect(ok).toMatchObject({ lastName: "Ли", middleName: undefined, cardNo: "X-1", groupId: 5, admissionYear: 2024, email: "a@b.kz" });
    expect(ok.birthDate.toISOString()).toBe("2005-02-28T00:00:00.000Z");

    const base2 = { lastName: "А", firstName: "Б", phone: "1", email: "a@b.kz", cardNo: "1", groupId: "1", admissionYear: "2024" };
    const today = new Date().toISOString().slice(0, 10);
    expect(studentSchema.safeParse({ ...base2, birthDate: today }).success).toBe(false);
    expect(studentSchema.safeParse({ ...base2, birthDate: "2005-02-31" }).success).toBe(false);
    expect(studentSchema.safeParse({ ...base2, birthDate: "" }).success).toBe(false);
    expect(studentSchema.safeParse({ ...base2, birthDate: "2005-01-01", admissionYear: "" }).success).toBe(false);
    // The group is required only when creating.
    const noGroup = { ...base2, birthDate: "2005-01-01", groupId: "" };
    expect(studentSchema.safeParse(noGroup).error?.issues[0].path).toEqual(["groupId"]);
    expect(studentSchema.safeParse({ ...noGroup, id: "7" }).success).toBe(true);
  });

  it("STUDENT_STATUSES lists the four statuses", () => {
    expect(Object.keys(STUDENT_STATUSES)).toEqual(["studying", "academic_leave", "expelled", "graduated"]);
  });

  it("action creates a student with status studying", async () => {
    const ok = await saveStudentAction(
      {},
      form({
        lastName: `Создан${tag}`, firstName: "Иван", middleName: "", birthDate: "2006-03-04", phone: "+77015550000",
        email: `c.${low}@students.test`, cardNo: `A-${tag}-1`, groupId: w.group.id, admissionYear: 2026,
      }),
    );
    expect(ok).toEqual({ ok: true, message: "Студент добавлен" });
    const s = await prisma.student.findUniqueOrThrow({ where: { cardNo: `A-${tag}-1` } });
    expect(s).toMatchObject({ status: "studying", middleName: null, groupId: w.group.id, archivedAt: null });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/students");
  });

  it("action validates the form", async () => {
    const bad = await saveStudentAction({}, form({ lastName: "", birthDate: "2999-01-01" }));
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.fieldErrors!)).toEqual(
      expect.arrayContaining(["lastName", "firstName", "birthDate", "phone", "email", "cardNo", "groupId", "admissionYear"]),
    );
  });

  it("duplicate card_no goes under the cardNo field", async () => {
    const res = await saveStudentAction(
      {},
      form({
        lastName: "Дубль", firstName: "Иван", birthDate: "2006-03-04", phone: "+77015550000",
        email: `d.${low}@students.test`, cardNo: `C-${wtag}-1`, groupId: w.group.id, admissionYear: 2026,
      }),
    );
    expect(res).toEqual({ ok: false, fieldErrors: { cardNo: ["Студент с таким номером студбилета уже есть"] } });
  });

  it("update ignores groupId", async () => {
    await saveStudent(admin, input({ cardNo: `U-${tag}-1`, email: `u.${low}@students.test` }));
    const s = await prisma.student.findUniqueOrThrow({ where: { cardNo: `U-${tag}-1` } });
    // groupId of another group would be rejected by trg_student_protected_fields if it were sent.
    await saveStudent(admin, { ...input({ cardNo: `U-${tag}-1`, email: `u.${low}@students.test` }), id: s.id, groupId: w.otherGroup.id, firstName: "Алексей" });
    const after = await prisma.student.findUniqueOrThrow({ where: { id: s.id } });
    expect(after).toMatchObject({ firstName: "Алексей", groupId: w.group.id, archivedAt: null });
  });

  it("a teacher cannot save a student", async () => {
    await expect(saveStudent(teacher, input({ cardNo: `T-${tag}-1`, email: `t.${low}@students.test` }))).rejects.toThrow();
  });
});

describe("student card", () => {
  // The factory world has 3 students; the tests below use the 3rd one so the list tests stay intact
  // (everything is restored/returned at the end of each test).
  const sid = () => w.students[2].id;
  const enrollmentStatuses = async (id: number) =>
    (await prisma.enrollment.findMany({ where: { studentId: id } })).map((e) => e.status);

  it("getStudentCard of unknown id is null", async () => {
    expect(await getStudentCard(2147483000)).toBeNull();
  });

  it("getStudentCard returns card, gpa, performance, debts and history", async () => {
    const c = await getStudentCard(sid());
    expect(c).not.toBeNull();
    expect(c!.card).toMatchObject({
      studentId: sid(),
      fullName: `Студентов-3-${wtag} Студент`,
      cardNo: `C-${wtag}-3`,
      groupId: w.group.id,
      groupName,
      status: "studying",
      isArchived: false,
      archivedAt: null,
    });
    expect(c!.card.birthDate).toBeInstanceOf(Date);
    expect(typeof c!.card.phone).toBe("string");
    expect(typeof c!.card.email).toBe("string");
    expect(c!.gpa).toBeNull();
    expect(c!.performance.map((p) => p.courseId)).toEqual([w.course.id]);
    expect(c!.debts).toEqual([]);
    expect(c!.history).toEqual([]);
  });

  it("archive then restore returns student and enrollments", async () => {
    expect(await enrollmentStatuses(sid())).toEqual(["active"]);
    await archiveStudent(admin, sid());
    expect(await enrollmentStatuses(sid())).toEqual(["archived"]);
    const archived = await getStudentCard(sid());
    expect(archived!.card.isArchived).toBe(true);
    expect(archived!.card.archivedAt).toBeInstanceOf(Date);
    expect(archived!.history[0]).toMatchObject({ kind: "archive", text: "Отправлен в архив" });

    await restoreStudent(admin, sid());
    expect(await enrollmentStatuses(sid())).toEqual(["active"]);
    const back = await getStudentCard(sid());
    expect(back!.card).toMatchObject({ isArchived: false, archivedAt: null });
    expect(back!.history.slice(0, 2).map((h) => h.text)).toEqual(["Восстановлен из архива", "Отправлен в архив"]);
  });

  it("archive and restore actions refuse a repeated request with the database text", async () => {
    expect(await restoreStudentAction({}, form({ id: sid() }))).toEqual({
      ok: false,
      message: "студент не в архиве, восстанавливать нечего",
    });
    await archiveStudent(admin, sid());
    expect(await archiveStudentAction({}, form({ id: sid() }))).toEqual({
      ok: false,
      message: "студент уже в архиве",
    });
    await restoreStudent(admin, sid());
  });

  it("transfer moves to new group and history shows it", async () => {
    const other = await prisma.group.findUniqueOrThrow({ where: { id: w.otherGroup.id } });
    await transferStudent(admin, sid(), w.otherGroup.id);
    const moved = await getStudentCard(sid());
    expect(moved!.card).toMatchObject({ groupId: w.otherGroup.id, groupName: other.name });
    expect(moved!.history[0]).toMatchObject({ kind: "group", text: `Перевод: ${groupName} → ${other.name}` });
    expect(moved!.history[0].at).toBeInstanceOf(Date);

    await transferStudent(admin, sid(), w.group.id);
    const back = await getStudentCard(sid());
    expect(back!.card.groupId).toBe(w.group.id);
    expect(back!.history.filter((h) => h.kind === "group")).toHaveLength(2);
    expect(back!.history[0].text).toBe(`Перевод: ${other.name} → ${groupName}`);
    expect(await enrollmentStatuses(sid())).toContain("active");
  });

  it("transfer into same group shows the SU_SAME_GROUP text", async () => {
    const res = await transferStudentAction({}, form({ id: sid(), groupId: w.group.id }));
    expect(res).toEqual({ ok: false, message: "студент уже состоит в этой группе" });
    await expect(transferStudent(admin, sid(), w.group.id)).rejects.toThrow(/SU_SAME_GROUP/);
  });

  it("transfer of archived student shows the SU_FORBIDDEN text", async () => {
    await archiveStudent(admin, sid());
    try {
      const res = await transferStudentAction({}, form({ id: sid(), groupId: w.otherGroup.id }));
      expect(res).toEqual({ ok: false, message: "студент в архиве, сначала восстановите студента" });
    } finally {
      await restoreStudent(admin, sid());
    }
  });

  it("status change writes history", async () => {
    await setStudentStatus(admin, sid(), "academic_leave");
    const c = await getStudentCard(sid());
    expect(c!.card.status).toBe("academic_leave");
    expect(c!.history[0]).toMatchObject({ kind: "status", text: "Статус: Учится → Академ. отпуск" });
    await setStudentStatus(admin, sid(), "studying");
    expect((await getStudentCard(sid()))!.history[0].text).toBe("Статус: Академ. отпуск → Учится");
  });

  it("status change of archived student refused", async () => {
    await archiveStudent(admin, sid());
    try {
      await expect(setStudentStatus(admin, sid(), "expelled")).rejects.toThrow("Сначала восстановите студента");
      const res = await setStudentStatusAction({}, form({ id: sid(), status: "expelled" }));
      expect(res).toEqual({ ok: false, message: "Сначала восстановите студента" });
      expect((await getStudentCard(sid()))!.card.status).toBe("studying");
    } finally {
      await restoreStudent(admin, sid());
    }
  });

  it("actions return success messages and revalidate", async () => {
    expect(await archiveStudentAction({}, form({ id: sid() }))).toEqual({ ok: true, message: "Студент отправлен в архив" });
    expect(await restoreStudentAction({}, form({ id: sid() }))).toEqual({ ok: true, message: "Студент восстановлен" });
    expect(await transferStudentAction({}, form({ id: sid(), groupId: w.otherGroup.id }))).toEqual({ ok: true, message: "Студент переведён" });
    expect(await transferStudentAction({}, form({ id: sid(), groupId: w.group.id }))).toEqual({ ok: true, message: "Студент переведён" });
    expect(await setStudentStatusAction({}, form({ id: sid(), status: "graduated" }))).toEqual({ ok: true, message: "Статус изменён" });
    expect(await setStudentStatusAction({}, form({ id: sid(), status: "studying" }))).toEqual({ ok: true, message: "Статус изменён" });
    expect(revalidatePath).toHaveBeenCalledWith(`/admin/students/${sid()}`);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/students");
    const bad = await setStudentStatusAction({}, form({ id: sid(), status: "wizard" }));
    expect(bad.ok).toBe(false);
    expect(bad.fieldErrors).toHaveProperty("status");
    const noGroup = await transferStudentAction({}, form({ id: sid() }));
    expect(noGroup.fieldErrors).toHaveProperty("groupId");
  });

  it("a teacher cannot archive, restore or transfer", async () => {
    await expect(archiveStudent(teacher, sid())).rejects.toThrow(/SU_FORBIDDEN/);
    await expect(restoreStudent(teacher, sid())).rejects.toThrow(/SU_FORBIDDEN/);
    await expect(transferStudent(teacher, sid(), w.otherGroup.id)).rejects.toThrow(/SU_FORBIDDEN/);
  });

  it("service rejects status equal to current: field error, nothing written", async () => {
    const before = await prisma.studentStatusHistory.count({ where: { studentId: sid() } });
    await expect(setStudentStatus(admin, sid(), "studying")).rejects.toThrow("Статус не изменился");
    const res = await setStudentStatusAction({}, form({ id: sid(), status: "studying" }));
    expect(res).toEqual({ ok: false, fieldErrors: { status: ["Статус не изменился"] } });
    expect(await prisma.studentStatusHistory.count({ where: { studentId: sid() } })).toBe(before);
  });

  it("history keeps old and new values separate (names with ' > ' do not break it)", async () => {
    // The group name is a free string: a name containing the old separator must stay intact.
    const tricky = `A > B ${tag}`;
    const original = groupName;
    const otherName = (await prisma.group.findUniqueOrThrow({ where: { id: w.otherGroup.id } })).name;
    await ownerPool.query("UPDATE groups SET name = $1 WHERE id = $2", [tricky, w.otherGroup.id]);
    try {
      await transferStudent(admin, sid(), w.otherGroup.id);
      const c = await getStudentCard(sid());
      expect(c!.history[0]).toEqual(expect.objectContaining({ kind: "group", text: `Перевод: ${original} → ${tricky}` }));
    } finally {
      await transferStudent(admin, sid(), w.group.id);
      await ownerPool.query("UPDATE groups SET name = $1 WHERE id = $2", [otherName, w.otherGroup.id]);
    }
  });

  it("debts keyed by courseId:reason: two reasons of one course are two entries with unique keys", async () => {
    const s = sid();
    // Grades and attendance are audited: the writes need an actor (app.user_id) in the transaction.
    const asAdmin = async <T,>(fn: (q: typeof ownerPool.query) => Promise<T>): Promise<T> => {
      const c = await ownerPool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.user_id', $1, true)", [String(w.adminUserId)]);
        const r = await fn(c.query.bind(c) as typeof ownerPool.query);
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    };
    const lessonId = await asAdmin(async (q) => {
      await q("INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES ($1, $2, 'current', 2, $3)", [
        w.course.id,
        s,
        w.adminUserId,
      ]);
      const l = await q<{ id: number }>(
        `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
         VALUES ($1, $2, now() + interval '40 days', now() + interval '40 days 1 hour') RETURNING id`,
        [w.course.id, w.classroom.id],
      );
      await q("INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'absent')", [l.rows[0].id, s]);
      return l.rows[0].id;
    });
    try {
      const { debts } = (await getStudentCard(s))!;
      expect(debts.map((d) => d.reason).sort()).toEqual(["low_attendance", "low_grade"]);
      expect(debts.every((d) => d.courseId === w.course.id)).toBe(true);
      const keys = debts.map((d) => `${d.courseId}:${d.reason}`);
      expect(new Set(keys).size).toBe(keys.length);
    } finally {
      await asAdmin(async (q) => {
        await q("DELETE FROM attendance WHERE lesson_id = $1", [lessonId]);
        await q("DELETE FROM schedule WHERE id = $1", [lessonId]);
        await q("DELETE FROM grades WHERE course_id = $1 AND student_id = $2", [w.course.id, s]);
      });
    }
  });
});

describe("delete a student (0020)", () => {
  async function newStudent(n: number) {
    await saveStudent(admin, input({ cardNo: `DEL-${tag}-${n}`, email: `del${n}.${low}@students.test`, lastName: `Удалов${tag}` }));
    return (await prisma.student.findUniqueOrThrow({ where: { cardNo: `DEL-${tag}-${n}` } })).id;
  }

  it("the action removes the card with its enrollments and goes back to the list", async () => {
    const id = await newStudent(1);
    expect(await prisma.enrollment.count({ where: { studentId: id } })).toBe(1);
    await deleteStudentAction({}, form({ id }));
    expect(await prisma.student.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.enrollment.count({ where: { studentId: id } })).toBe(0);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/students");
    expect(redirect).toHaveBeenCalledWith("/admin/students");
  });

  it("a teacher is refused by the database; an unknown id shows its text", async () => {
    const id = await newStudent(2);
    await expect(deleteStudent(teacher, id)).rejects.toThrow(/удалять студентов может только администратор/);
    vi.mocked(redirect).mockClear();
    expect(await deleteStudentAction({}, form({ id: 2147483000 }))).toEqual({ ok: false, message: "студент не найден" });
    expect(redirect).not.toHaveBeenCalled();
    await deleteStudent(admin, id);
  });
});

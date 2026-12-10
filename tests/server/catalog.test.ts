import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { writeErrorState } from "@/server/forms";
import { getCurricula, listClassrooms, listSubjects, listSubjectsForSelect } from "@/server/catalog/queries";
import { CONTROL_FORMS } from "@/server/catalog/constants";
import { classroomSchema, curriculumSubjectSchema, subjectSchema } from "@/server/catalog/schemas";
import {
  deleteClassroom,
  deleteCurriculumSubject,
  deleteSubject,
  saveClassroom,
  saveCurriculumSubject,
  saveSubject,
} from "@/server/catalog/service";
import { revalidatePath } from "next/cache";
import {
  deleteClassroomAction,
  deleteCurriculumSubjectAction,
  saveCurriculumSubjectAction,
  deleteSubjectAction,
  saveClassroomAction,
  saveSubjectAction,
} from "@/server/catalog/actions";
import { asActor, ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
let admin: Actor;
let teacher: Actor;
let w: World;
let usedSubjectId: number;
let facultyId: number;
let specialtyId: number;
let curriculumId: number;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  session.userId = u.id;

  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    await asActor(c, w.adminUserId);
    // A lesson in w.classroom (the classroom cannot be deleted any more).
    await c.query(
      `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
       VALUES ($1, $2, '2031-03-03 08:00+00', '2031-03-03 09:30+00')`,
      [w.course.id, w.classroom.id],
    );
    // A subject used in a curriculum.
    const f = await c.query(`INSERT INTO faculties (name, code) VALUES ($1, $2) RETURNING id`, [
      `Факультет каталога ${tag}`,
      `CT-${tag}`,
    ]);
    facultyId = f.rows[0].id;
    const s = await c.query(`INSERT INTO specialties (faculty_id, name, code) VALUES ($1, $2, $3) RETURNING id`, [
      facultyId,
      `Специальность каталога ${tag}`,
      `CTS-${tag}`,
    ]);
    specialtyId = s.rows[0].id;
    const sub = await c.query(
      `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 3, 72) RETURNING id`,
      [`Занятая дисциплина ${tag}`, `USED-${tag}`],
    );
    usedSubjectId = sub.rows[0].id;
    const cur = await c.query(`INSERT INTO curricula (specialty_id, semester_no) VALUES ($1, 1) RETURNING id`, [
      specialtyId,
    ]);
    curriculumId = cur.rows[0].id;
    await c.query(
      `INSERT INTO curriculum_subjects (curriculum_id, subject_id, hours, credits, control_form)
       VALUES ($1, $2, 72, 3, 'экзамен')`,
      [curriculumId, usedSubjectId],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "DELETE FROM curriculum_subjects WHERE curriculum_id IN (SELECT id FROM curricula WHERE specialty_id = $1)",
      [specialtyId],
    );
    await c.query("DELETE FROM curricula WHERE specialty_id = $1", [specialtyId]);
    await c.query("DELETE FROM specialties WHERE id = $1", [specialtyId]);
    await c.query("DELETE FROM faculties WHERE id = $1", [facultyId]);
    await removeWorlds(c, [w]);
    await c.query("DELETE FROM subjects WHERE name LIKE $1", [`%${tag}%`]);
    await c.query("DELETE FROM classrooms WHERE name LIKE $1", [`%${tag}%`]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

async function caught(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected the call to throw");
}

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

const subjectByCode = (code: string) => prisma.subject.findUnique({ where: { code } });
const roomByName = (name: string) => prisma.classroom.findUnique({ where: { name } });

describe("subjects", () => {
  it("admin creates subject; list shows counts", async () => {
    await saveSubject(admin, { name: `Математика ${tag}`, code: `MAT-${tag}`, credits: 4, hours: 144 });
    const s = await subjectByCode(`MAT-${tag}`);
    expect(s).toMatchObject({ credits: 4, hours: 144 });

    const list = await listSubjects();
    expect(list.find((x) => x.id === s!.id)).toEqual({
      id: s!.id,
      name: `Математика ${tag}`,
      code: `MAT-${tag}`,
      credits: 4,
      hours: 144,
      usedInCurricula: 0,
      coursesCount: 0,
    });
    expect(list.find((x) => x.id === usedSubjectId)).toMatchObject({ usedInCurricula: 1, coursesCount: 0 });
    expect(list.find((x) => x.id === w.subject.id)).toMatchObject({ coursesCount: 1 });
    expect(list.map((x) => x.name)).toEqual([...list.map((x) => x.name)].sort((a, b) => a.localeCompare(b, "ru")));
    expect(await listSubjectsForSelect()).toContainEqual({ id: s!.id, name: `Математика ${tag}` });
  });

  it("edits and deletes an unused subject", async () => {
    const s = await subjectByCode(`MAT-${tag}`);
    await saveSubject(admin, { id: s!.id, name: `Математика ${tag}`, code: `MAT-${tag}`, credits: 5, hours: 150 });
    expect(await subjectByCode(`MAT-${tag}`)).toMatchObject({ credits: 5, hours: 150 });
    await deleteSubject(admin, s!.id);
    expect(await subjectByCode(`MAT-${tag}`)).toBeNull();
  });

  it("credits 0 rejected by zod", () => {
    const r = subjectSchema.safeParse({ name: "X", code: "X", credits: "0", hours: "72" });
    expect(r.success).toBe(false);
    expect(r.error!.flatten().fieldErrors.credits).toEqual(["Зачётных единиц — от 1 до 30"]);
  });

  it("credits 0 written directly rejected by CHECK", async () => {
    const e = await caught(() =>
      withActor(admin, (tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO subjects (name, code, credits, hours) VALUES ('Нуль ${tag}', 'ZERO-${tag}', 0, 72)`,
        ),
      ),
    );
    expect(JSON.stringify(e) + String((e as Error).message)).toContain("subjects_credits_check");
  });

  it("cannot delete subject used in a curriculum", async () => {
    const e = await caught(() => deleteSubject(admin, usedSubjectId));
    expect(writeErrorState(e).message).toBe("Нельзя удалить: есть связанные записи");
    expect(await prisma.subject.findUnique({ where: { id: usedSubjectId } })).not.toBeNull();
  });

  it("teacher actor cannot save subject", async () => {
    const e = await caught(() => saveSubject(teacher, { name: `Чужая ${tag}`, code: `TCH-${tag}`, credits: 1, hours: 1 }));
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
  });
});

describe("classrooms", () => {
  it("admin creates, edits and deletes classroom; list counts lessons", async () => {
    await saveClassroom(admin, { name: `Ауд-${tag}`, building: "Корпус 2", capacity: 40 });
    const r = await roomByName(`Ауд-${tag}`);
    expect(r).toMatchObject({ building: "Корпус 2", capacity: 40 });
    const list = await listClassrooms();
    expect(list.find((x) => x.id === r!.id)).toEqual({
      id: r!.id,
      name: `Ауд-${tag}`,
      building: "Корпус 2",
      capacity: 40,
      lessonsCount: 0,
    });
    expect(list.find((x) => x.id === w.classroom.id)).toMatchObject({ lessonsCount: 1 });

    await saveClassroom(admin, { id: r!.id, name: `Ауд-${tag}`, building: "Корпус 3", capacity: 50 });
    expect(await roomByName(`Ауд-${tag}`)).toMatchObject({ building: "Корпус 3", capacity: 50 });
    await deleteClassroom(admin, r!.id);
    expect(await roomByName(`Ауд-${tag}`)).toBeNull();
  });

  it("capacity bounds rejected by zod", () => {
    for (const capacity of ["0", "1001"]) {
      const r = classroomSchema.safeParse({ name: "A", building: "B", capacity });
      expect(r.error!.flatten().fieldErrors.capacity).toEqual(["Вместимость — от 1 до 1000"]);
    }
  });

  it("cannot delete classroom with lessons", async () => {
    const e = await caught(() => deleteClassroom(admin, w.classroom.id));
    expect(writeErrorState(e).message).toBe("Нельзя удалить: есть связанные записи");
    expect(await prisma.classroom.findUnique({ where: { id: w.classroom.id } })).not.toBeNull();
  });

  it("teacher actor cannot save classroom", async () => {
    const e = await caught(() => saveClassroom(teacher, { name: `Чужая-${tag}`, building: "К", capacity: 10 }));
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
  });
});

describe("catalog actions", () => {
  it("subject: create, duplicate name and code under fields, delete; revalidated", async () => {
    const created = await saveSubjectAction(
      {},
      form({ id: "", name: `Физика ${tag}`, code: `phy-${tag}`, credits: "3", hours: "108" }),
    );
    expect(created).toEqual({ ok: true, message: "Дисциплина добавлена" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/curricula");
    const s = await subjectByCode(`PHY-${tag}`);
    expect(s).not.toBeNull();

    const dupCode = await saveSubjectAction(
      {},
      form({ name: `Физика 2 ${tag}`, code: `PHY-${tag}`, credits: "3", hours: "108" }),
    );
    expect(dupCode.fieldErrors).toEqual({ code: ["Дисциплина с таким кодом уже есть"] });
    const dupName = await saveSubjectAction(
      {},
      form({ name: `Физика ${tag}`, code: `PHY2-${tag}`, credits: "3", hours: "108" }),
    );
    expect(dupName.fieldErrors).toEqual({ name: ["Дисциплина с таким названием уже есть"] });

    const bad = await saveSubjectAction({}, form({ name: "", code: "", credits: "0", hours: "" }));
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.fieldErrors!).sort()).toEqual(["code", "credits", "hours", "name"]);

    expect(await deleteSubjectAction({}, form({ id: String(s!.id) }))).toEqual({ ok: true, message: "Дисциплина удалена" });
    expect(await deleteSubjectAction({}, form({ id: String(usedSubjectId) }))).toEqual({
      ok: false,
      message: "Нельзя удалить: есть связанные записи",
    });
  });

  it("classroom: create, duplicate name under field, delete; used one refused", async () => {
    const created = await saveClassroomAction({}, form({ name: `Акт-${tag}`, building: "Корпус 1", capacity: "20" }));
    expect(created).toEqual({ ok: true, message: "Аудитория добавлена" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/classrooms");
    const r = await roomByName(`Акт-${tag}`);
    const dup = await saveClassroomAction({}, form({ name: `Акт-${tag}`, building: "Корпус 1", capacity: "20" }));
    expect(dup.fieldErrors).toEqual({ name: ["Аудитория с таким названием уже есть"] });
    expect(await deleteClassroomAction({}, form({ id: String(r!.id) }))).toEqual({ ok: true, message: "Аудитория удалена" });
    expect(await deleteClassroomAction({}, form({ id: String(w.classroom.id) }))).toEqual({
      ok: false,
      message: "Нельзя удалить: есть связанные записи",
    });
  });
});

describe("curricula", () => {
  let planSubjectId: number;
  let otherSubjectId: number;

  it("getCurricula returns 8 semesters; empty ones have curriculumId null", async () => {
    const list = await getCurricula(specialtyId);
    expect(list.map((x) => x.semesterNo)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(list[0]).toEqual({
      semesterNo: 1,
      curriculumId,
      items: [
        {
          id: expect.any(Number),
          subjectId: usedSubjectId,
          subjectName: `Занятая дисциплина ${tag}`,
          hours: 72,
          credits: 3,
          controlForm: "экзамен",
        },
      ],
    });
    for (const sem of list.slice(1)) expect(sem).toEqual({ semesterNo: sem.semesterNo, curriculumId: null, items: [] });
    expect(CONTROL_FORMS).toEqual(["экзамен", "зачёт", "дифференцированный зачёт"]);
  });

  it("curriculum is created on first subject of a semester", async () => {
    await saveSubject(admin, { name: `План-А ${tag}`, code: `PLA-${tag}`, credits: 2, hours: 36 });
    await saveSubject(admin, { name: `План-Б ${tag}`, code: `PLB-${tag}`, credits: 2, hours: 36 });
    planSubjectId = (await subjectByCode(`PLA-${tag}`))!.id;
    otherSubjectId = (await subjectByCode(`PLB-${tag}`))!.id;
    expect(await prisma.curriculum.findFirst({ where: { specialtyId, semesterNo: 2 } })).toBeNull();

    await saveCurriculumSubject(admin, {
      specialtyId,
      semesterNo: 2,
      subjectId: planSubjectId,
      hours: 36,
      credits: 2,
      controlForm: "зачёт",
    });
    const list = await getCurricula(specialtyId);
    expect(list[1].curriculumId).not.toBeNull();
    expect(list[1].items).toEqual([
      { id: expect.any(Number), subjectId: planSubjectId, subjectName: `План-А ${tag}`, hours: 36, credits: 2, controlForm: "зачёт" },
    ]);

    // The second subject reuses the same curriculum.
    await saveCurriculumSubject(admin, {
      specialtyId,
      semesterNo: 2,
      subjectId: otherSubjectId,
      hours: 54,
      credits: 3,
      controlForm: "дифференцированный зачёт",
    });
    const after = await getCurricula(specialtyId);
    expect(after[1].curriculumId).toBe(list[1].curriculumId);
    expect(after[1].items).toHaveLength(2);
    expect(await prisma.curriculum.count({ where: { specialtyId, semesterNo: 2 } })).toBe(1);
  });

  it("edits a row and deletes it; the empty curriculum stays", async () => {
    const row = (await getCurricula(specialtyId))[1].items.find((i) => i.subjectId === otherSubjectId)!;
    await saveCurriculumSubject(admin, {
      id: row.id,
      specialtyId,
      semesterNo: 2,
      subjectId: otherSubjectId,
      hours: 60,
      credits: 4,
      controlForm: "экзамен",
    });
    expect((await getCurricula(specialtyId))[1].items.find((i) => i.id === row.id)).toMatchObject({
      hours: 60,
      credits: 4,
      controlForm: "экзамен",
    });
    for (const i of (await getCurricula(specialtyId))[1].items) await deleteCurriculumSubject(admin, i.id);
    const sem = (await getCurricula(specialtyId))[1];
    expect(sem.items).toEqual([]);
    expect(sem.curriculumId).not.toBeNull();
  });

  it("same subject twice in one semester → error under subjectId", async () => {
    const fields = {
      specialtyId: String(specialtyId),
      semesterNo: "3",
      subjectId: String(planSubjectId),
      hours: "36",
      credits: "2",
      controlForm: "зачёт",
    };
    expect(await saveCurriculumSubjectAction({}, form(fields))).toEqual({ ok: true, message: "Дисциплина добавлена в план" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/curricula");
    const dup = await saveCurriculumSubjectAction({}, form(fields));
    expect(dup.fieldErrors).toEqual({ subjectId: ["Дисциплина уже есть в этом семестре"] });
  });

  it("schema bounds and control form", () => {
    const base = { specialtyId: "1", semesterNo: "1", subjectId: "1", hours: "36", credits: "2", controlForm: "зачёт" };
    expect(curriculumSubjectSchema.safeParse(base).success).toBe(true);
    const bad = curriculumSubjectSchema.safeParse({ ...base, semesterNo: "9", hours: "0", credits: "31", controlForm: "тест", subjectId: "" });
    expect(bad.success).toBe(false);
    expect(Object.keys(bad.error!.flatten().fieldErrors).sort()).toEqual(["controlForm", "credits", "hours", "semesterNo", "subjectId"]);
  });

  it("delete action removes a row; teacher actor is refused by the trigger", async () => {
    const row = (await getCurricula(specialtyId))[2].items[0];
    const e = await caught(() => deleteCurriculumSubject(teacher, row.id));
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
    expect(await deleteCurriculumSubjectAction({}, form({ id: String(row.id) }))).toEqual({
      ok: true,
      message: "Дисциплина удалена из плана",
    });
    expect((await getCurricula(specialtyId))[2].items).toEqual([]);
  });
});

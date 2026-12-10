import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { writeErrorState } from "@/server/forms";
import { periodLabel } from "@/lib/periods";
import { getTeacher, listTeachers, listTeachersForSelect } from "@/server/teachers/queries";
import { teacherSchema } from "@/server/teachers/schemas";
import { deleteTeacher, saveTeacher } from "@/server/teachers/service";
import { revalidatePath } from "next/cache";
import { deleteTeacherAction, saveTeacherAction } from "@/server/teachers/actions";
import { PAGE_SIZE } from "@/lib/search-params";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
const low = tag.toLowerCase();
let admin: Actor;
let teacher: Actor;
let w: World;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  session.userId = u.id;

  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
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
    await removeWorlds(c, [w]);
    await c.query("DELETE FROM teachers WHERE email LIKE $1", [`%${low}%`]);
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

const form = (fields: Record<string, string | number | undefined>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.set(k, String(v));
  return fd;
};

const input = (over: Partial<Parameters<typeof saveTeacher>[1]> = {}) => ({
  lastName: `Яблочков${tag}`,
  firstName: "Пётр",
  middleName: "Иванович",
  email: `yab.${low}@teachers.test`,
  phone: "+77015550000",
  department: `Кафедра поиска ${tag}`,
  position: "доцент",
  ...over,
});

const byEmail = (email: string) => prisma.teacher.findUnique({ where: { email } });

describe("teachers list", () => {
  it("search by part of surname is case-insensitive", async () => {
    await saveTeacher(admin, input());
    await saveTeacher(
      admin,
      input({ lastName: `Берёзкин${tag}`, email: `ber.${low}@teachers.test`, department: `Кафедра фильтра ${tag}` }),
    );

    const part = `ябЛОЧков`;
    const found = await listTeachers({ q: `${part}${low}`, page: 1 });
    expect(found.total).toBe(1);
    expect(found.rows[0]).toMatchObject({
      fullName: `Яблочков${tag} Пётр Иванович`,
      department: `Кафедра поиска ${tag}`,
      position: "доцент",
      email: `yab.${low}@teachers.test`,
      coursesCount: 0,
      hasAccount: false,
    });
    // Search by e-mail too.
    expect((await listTeachers({ q: `BER.${tag}@`, page: 1 })).rows.map((r) => r.fullName)).toEqual([
      `Берёзкин${tag} Пётр Иванович`,
    ]);
  });

  it("filter by department", async () => {
    const res = await listTeachers({ department: `Кафедра фильтра ${tag}`, page: 1 });
    expect(res.rows.map((r) => r.fullName)).toEqual([`Берёзкин${tag} Пётр Иванович`]);
    expect(res.total).toBe(1);
    expect(res.departments).toContain(`Кафедра фильтра ${tag}`);
    expect(res.departments).toEqual([...res.departments].sort((a, b) => a.localeCompare(b, "ru")));
    expect(new Set(res.departments).size).toBe(res.departments.length);
  });

  it("sorts by surname, counts courses and accounts, paginates", async () => {
    const all = await listTeachers({ page: 1 });
    const names = all.rows.map((r) => r.fullName);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "ru")));
    expect(all.rows.length).toBeLessThanOrEqual(PAGE_SIZE);

    const mine = await listTeachers({ q: `Учитель-teacher-`, page: 1 });
    const t = mine.rows.find((r) => r.id === w.teacher.id);
    expect(t).toMatchObject({ coursesCount: 1, hasAccount: true });

    const past = await listTeachers({ page: 9999 });
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(all.total);
  });

  it("listTeachersForSelect returns id and full name", async () => {
    const list = await listTeachersForSelect();
    expect(list).toContainEqual({ id: w.teacher.id, name: expect.stringContaining("Учитель-teacher-") });
  });
});

describe("teacher card", () => {
  it("getTeacher returns load from v_teacher_load", async () => {
    const card = await getTeacher(w.teacher.id);
    expect(card).not.toBeNull();
    expect(card).toMatchObject({
      id: w.teacher.id,
      firstName: "Преподаватель",
      middleName: null,
      department: "Кафедра тестов",
      position: "доцент",
      dbLogin: null,
      account: { status: "active" },
    });
    expect(card!.load).toHaveLength(1);
    expect(card!.load[0]).toMatchObject({ coursesCount: 1, groupsCount: 1, hoursTotal: 72, isCurrent: true });
    expect(card!.courses).toHaveLength(1);
    expect(card!.courses[0]).toMatchObject({ id: w.course.id, hours: 72, period: card!.load[0].periodLabel });
    expect(card!.courses[0].subject).toContain("Дисциплина");
  });

  it("returns null for an unknown id, and no account for a teacher without a user", async () => {
    expect(await getTeacher(2_000_000_000)).toBeNull();
    await saveTeacher(admin, input({ email: `solo.${low}@teachers.test`, lastName: `Соло${tag}`, middleName: undefined }));
    const t = await byEmail(`solo.${low}@teachers.test`);
    const card = await getTeacher(t!.id);
    expect(card).toMatchObject({ middleName: null, account: null, load: [], courses: [] });
  });

  it("periodLabel: fall is the year it starts, spring the next one", () => {
    expect(periodLabel(2026, "fall")).toBe("Осень 2026");
    expect(periodLabel(2026, "spring")).toBe("Весна 2027");
  });
});

describe("teacher writes", () => {
  it("saveTeacher updates by id", async () => {
    const t = await byEmail(`yab.${low}@teachers.test`);
    await saveTeacher(admin, { ...input(), id: t!.id, position: "профессор" });
    expect((await byEmail(`yab.${low}@teachers.test`))!.position).toBe("профессор");
  });

  it("duplicate email goes under the email field", async () => {
    const res = await saveTeacherAction({}, form({ ...input(), middleName: "" }));
    expect(res).toEqual({ ok: false, fieldErrors: { email: ["Преподаватель с таким e-mail уже есть"] } });
  });

  it("action validates the form and saves", async () => {
    const bad = await saveTeacherAction({}, form({ lastName: "", email: "not-mail" }));
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.fieldErrors!)).toEqual(
      expect.arrayContaining(["lastName", "firstName", "email", "phone", "department", "position"]),
    );

    const ok = await saveTeacherAction(
      {},
      form({ ...input({ lastName: `Новиков${tag}`, email: `NOV.${tag}@Teachers.test` }), middleName: "" }),
    );
    expect(ok).toEqual({ ok: true, message: "Преподаватель добавлен" });
    // E-mail is stored in lower case, empty middle name is NULL.
    expect(await byEmail(`nov.${low}@teachers.test`)).toMatchObject({ middleName: null });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/teachers");
  });

  it("teacherSchema trims and treats blank middle name as absent", () => {
    const r = teacherSchema.parse({ ...input(), lastName: "  Ли  ", middleName: "   " });
    expect(r.lastName).toBe("Ли");
    expect(r.middleName).toBeUndefined();
  });

  it("teacher actor cannot save a teacher", async () => {
    const e = await caught(() => saveTeacher(teacher, input({ email: `x.${low}@teachers.test` })));
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
    expect(writeErrorState(e)).toEqual({ ok: false, message: "изменять справочники может только администратор" });
    expect(await byEmail(`x.${low}@teachers.test`)).toBeNull();
  });

  it("cannot delete teacher with assignments", async () => {
    const res = await deleteTeacherAction({}, form({ id: String(w.teacher.id) }));
    expect(res).toEqual({ ok: false, message: "Нельзя удалить: есть связанные записи" });
    expect(await prisma.teacher.findUnique({ where: { id: w.teacher.id } })).not.toBeNull();
  });

  it("deletes a teacher without assignments", async () => {
    const t = await byEmail(`solo.${low}@teachers.test`);
    const res = await deleteTeacherAction({}, form({ id: String(t!.id) }));
    expect(res).toEqual({ ok: true, message: "Преподаватель удалён" });
    expect(await byEmail(`solo.${low}@teachers.test`)).toBeNull();
    await expect(deleteTeacher(admin, t!.id)).rejects.toMatchObject({ code: "P2025" });
  });
});

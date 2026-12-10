import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { prisma, type Actor } from "@/server/db";
import { writeErrorState } from "@/server/forms";
import {
  getStructure,
  listFacultiesForSelect,
  listGroupsForSelect,
  listSpecialtiesForSelect,
} from "@/server/structure/queries";
import { deleteSchema } from "@/lib/form-fields";
import { facultySchema, groupSchema, specialtySchema } from "@/server/structure/schemas";
import {
  deleteFaculty,
  deleteGroup,
  deleteSpecialty,
  saveFaculty,
  saveGroup,
  saveSpecialty,
} from "@/server/structure/service";
import { revalidatePath } from "next/cache";
import { deleteFacultyAction, saveFacultyAction, saveGroupAction } from "@/server/structure/actions";
import { asActor, ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

// The structure module is server-only; in Vitest the marker module just needs to load.
vi.mock("server-only", () => ({}));
// Server Actions outside Next: the session is the factory administrator, revalidation is recorded.
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// The app writes through its own su_app connection, so the fixtures are committed and removed after.
const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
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
    // One of the three students of w.group goes to the archive.
    await asActor(c, w.adminUserId);
    await c.query("CALL sp_archive_student($1)", [w.students[0].id]);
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
    // Whatever a failed test left behind under this run's tag.
    await c.query("DELETE FROM groups WHERE name LIKE $1", [`%${tag}%`]);
    await c.query("DELETE FROM specialties WHERE code LIKE $1", [`%${tag}%`]);
    await c.query("DELETE FROM faculties WHERE code LIKE $1", [`%${tag}%`]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

/** Runs fn and returns what it threw (the test fails if it did not throw). */
async function caught(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected the call to throw");
}

const facultyByCode = (code: string) => prisma.faculty.findUnique({ where: { code } });

/** The faculty of makeWorld's group (it has a specialty, groups and students). */
const worldFaculty = async () =>
  (await getStructure()).find((x) => x.specialties.some((s) => s.groups.some((g) => g.id === w.group.id)));

describe("structure service and queries", () => {
  it("admin creates faculty, specialty and group, getStructure returns the tree", async () => {
    await saveFaculty(admin, { name: `Факультет структуры ${tag}`, code: `ST-${tag}` });
    const f = await facultyByCode(`ST-${tag}`);
    expect(f).not.toBeNull();

    await saveSpecialty(admin, { facultyId: f!.id, name: `Специальность ${tag}`, code: `ST-S-${tag}` });
    const s = await prisma.specialty.findUniqueOrThrow({ where: { code: `ST-S-${tag}` } });
    await saveGroup(admin, { specialtyId: s.id, name: `ST-G-${tag}`, admissionYear: 2025 });
    const g = await prisma.group.findUniqueOrThrow({ where: { name: `ST-G-${tag}` } });

    const tree = await getStructure();
    const node = tree.find((x) => x.id === f!.id);
    expect(node).toEqual({
      id: f!.id,
      name: `Факультет структуры ${tag}`,
      code: `ST-${tag}`,
      specialties: [
        {
          id: s.id,
          name: `Специальность ${tag}`,
          code: `ST-S-${tag}`,
          groups: [{ id: g.id, name: `ST-G-${tag}`, admissionYear: 2025, studentsCount: 0 }],
        },
      ],
    });

    // Select lists for the other admin pages.
    expect(await listFacultiesForSelect()).toContainEqual({ id: f!.id, name: `Факультет структуры ${tag}` });
    expect(await listSpecialtiesForSelect()).toContainEqual({ id: s.id, name: `Специальность ${tag}`, code: `ST-S-${tag}` });
    expect(await listGroupsForSelect()).toContainEqual({ id: g.id, name: `ST-G-${tag}`, facultyId: f!.id });

    // With an id the same functions update.
    await saveFaculty(admin, { id: f!.id, name: `Факультет переименованный ${tag}`, code: `ST-${tag}` });
    await saveSpecialty(admin, { id: s.id, facultyId: f!.id, name: `Специальность 2 ${tag}`, code: `ST-S-${tag}` });
    await saveGroup(admin, { id: g.id, specialtyId: s.id, name: `ST-G2-${tag}`, admissionYear: 2026 });
    const renamed = (await getStructure()).find((x) => x.id === f!.id);
    expect(renamed?.name).toBe(`Факультет переименованный ${tag}`);
    expect(renamed?.specialties[0].name).toBe(`Специальность 2 ${tag}`);
    expect(renamed?.specialties[0].groups[0]).toMatchObject({ name: `ST-G2-${tag}`, admissionYear: 2026 });

    // Bottom-up delete works; the faculty is gone from the tree.
    await deleteGroup(admin, g.id);
    await deleteSpecialty(admin, s.id);
    await deleteFaculty(admin, f!.id);
    expect((await getStructure()).some((x) => x.id === f!.id)).toBe(false);
  });

  it("teacher actor cannot save faculty", async () => {
    const e = await caught(() => saveFaculty(teacher, { name: `Чужой факультет ${tag}`, code: `TCH-${tag}` }));
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
    expect(writeErrorState(e)).toEqual({ ok: false, message: "изменять справочники может только администратор" });
    expect(await facultyByCode(`TCH-${tag}`)).toBeNull();
  });

  it("duplicate faculty code", async () => {
    await saveFaculty(admin, { name: `Дубль-1 ${tag}`, code: `DUP-${tag}` });
    const e = await caught(() => saveFaculty(admin, { name: `Дубль-2 ${tag}`, code: `DUP-${tag}` }));
    expect(["P2002", "23505"]).toContain((e as { code?: string }).code);
    expect(
      writeErrorState(e, { faculties_code_key: { field: "code", message: "Факультет с таким кодом уже есть" } }),
    ).toEqual({ ok: false, fieldErrors: { code: ["Факультет с таким кодом уже есть"] } });
    const f = await facultyByCode(`DUP-${tag}`);
    await deleteFaculty(admin, f!.id);
  });

  it("cannot delete faculty with specialties", async () => {
    const withSpecialties = await worldFaculty();
    expect(withSpecialties).toBeDefined();
    const e = await caught(() => deleteFaculty(admin, withSpecialties!.id));
    expect(["P2003", "23503"]).toContain((e as { code?: string }).code);
    expect(writeErrorState(e).message).toBe("Нельзя удалить: есть связанные записи");
    expect(await prisma.faculty.findUnique({ where: { id: withSpecialties!.id } })).not.toBeNull();
  });

  it("cannot delete group with students", async () => {
    const e = await caught(() => deleteGroup(admin, w.group.id));
    expect(writeErrorState(e).message).toBe("Нельзя удалить: есть связанные записи");
  });

  it("group studentsCount ignores archived", async () => {
    const tree = await getStructure();
    const group = tree.flatMap((f) => f.specialties.flatMap((s) => s.groups)).find((g) => g.id === w.group.id);
    // makeWorld puts three students into w.group, one of them is archived in beforeAll.
    expect(group?.studentsCount).toBe(2);
  });

  it("a record deleted meanwhile is reported, not crashed on", async () => {
    const e = await caught(() => deleteFaculty(admin, 2_000_000_000));
    expect(writeErrorState(e)).toEqual({
      ok: false,
      message: "Запись не найдена: возможно, её уже удалили. Обновите страницу.",
    });
    const e2 = await caught(() => saveFaculty(admin, { id: 2_000_000_000, name: `Нет ${tag}`, code: `NONE-${tag}` }));
    expect(writeErrorState(e2).message).toMatch(/Запись не найдена/);
  });
});

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe("structure actions", () => {
  it("create, duplicate code under its field, delete; the page is revalidated", async () => {
    const created = await saveFacultyAction({}, form({ id: "", name: `Действия ${tag}`, code: `act-${tag}` }));
    expect(created).toEqual({ ok: true, message: "Факультет добавлен" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/structure");
    const f = await facultyByCode(`ACT-${tag}`);
    expect(f).not.toBeNull();

    const dup = await saveFacultyAction({}, form({ name: `Действия 2 ${tag}`, code: `ACT-${tag}` }));
    expect(dup).toEqual({ ok: false, fieldErrors: { code: ["Факультет с таким кодом уже есть"] } });
    const dupName = await saveFacultyAction({}, form({ name: `Действия ${tag}`, code: `ACT2-${tag}` }));
    expect(dupName).toEqual({ ok: false, fieldErrors: { name: ["Факультет с таким названием уже есть"] } });

    const edited = await saveFacultyAction(
      {},
      form({ id: String(f!.id), name: `Действия ${tag}`, code: `ACT-${tag}` }),
    );
    expect(edited).toEqual({ ok: true, message: "Факультет сохранён" });

    const deleted = await deleteFacultyAction({}, form({ id: String(f!.id) }));
    expect(deleted).toEqual({ ok: true, message: "Факультет удалён" });
  });

  it("zod errors and database rules come back as form state", async () => {
    const empty = await saveGroupAction({}, form({ specialtyId: "", name: "", admissionYear: "" }));
    expect(empty.fieldErrors).toEqual({
      specialtyId: ["Выберите специальность"],
      name: ["Укажите название"],
      admissionYear: ["Укажите год поступления"],
    });
    const faculty = await worldFaculty();
    expect(await deleteFacultyAction({}, form({ id: String(faculty!.id) }))).toEqual({
      ok: false,
      message: "Нельзя удалить: есть связанные записи",
    });
  });
});

describe("foreign key message depends on the operation", () => {
  it("saving a group for a vanished specialty does not say 'cannot delete'", async () => {
    const res = await saveGroupAction(
      {},
      form({ specialtyId: "2000000000", name: "FK-test", admissionYear: String(new Date().getFullYear()) }),
    );
    expect(res).toEqual({ ok: false, message: "Связанная запись не найдена — обновите страницу" });
  });
});

describe("structure schemas", () => {
  it("faculty: trims, upper-cases the code, empty id means create", () => {
    expect(facultySchema.parse({ id: "", name: "  Факультет  ", code: " fit " })).toEqual({
      name: "Факультет",
      code: "FIT",
    });
    expect(facultySchema.parse({ id: "7", name: "Ф", code: "f" })).toEqual({ id: 7, name: "Ф", code: "F" });
  });

  it("faculty: Russian messages under the fields", () => {
    const r = facultySchema.safeParse({ name: " ", code: "x".repeat(21) });
    expect(r.success).toBe(false);
    const errors = z.flattenError(r.error!).fieldErrors;
    expect(errors.name).toEqual(["Укажите название"]);
    expect(errors.code).toEqual(["Код — не длиннее 20 символов"]);
  });

  it("specialty: the faculty must be chosen", () => {
    const r = specialtySchema.safeParse({ facultyId: "", name: "Физика", code: "03.03.02" });
    expect(z.flattenError(r.error!).fieldErrors.facultyId).toEqual(["Выберите факультет"]);
    expect(specialtySchema.parse({ facultyId: "3", name: "Физика", code: "03.03.02" })).toEqual({
      facultyId: 3,
      name: "Физика",
      code: "03.03.02",
    });
  });

  it("group: name up to 50, admission year from 2000 to next year", () => {
    const next = new Date().getFullYear() + 1;
    expect(groupSchema.parse({ specialtyId: "2", name: "ИВТ-26-1", admissionYear: String(next) })).toEqual({
      specialtyId: 2,
      name: "ИВТ-26-1",
      admissionYear: next,
    });
    const r = groupSchema.safeParse({ specialtyId: "", name: "x".repeat(51), admissionYear: String(next + 1) });
    const errors = z.flattenError(r.error!).fieldErrors;
    expect(errors.specialtyId).toEqual(["Выберите специальность"]);
    expect(errors.name).toEqual(["Название — не длиннее 50 символов"]);
    expect(errors.admissionYear).toEqual([`Год поступления — от 2000 до ${next}`]);
    expect(groupSchema.safeParse({ specialtyId: "2", name: "Г", admissionYear: "1999" }).success).toBe(false);
    const empty = groupSchema.safeParse({ specialtyId: "2", name: "Г", admissionYear: "" });
    expect(z.flattenError(empty.error!).fieldErrors.admissionYear).toEqual(["Укажите год поступления"]);
  });

  it("delete: a positive id", () => {
    expect(deleteSchema.parse({ id: "12" })).toEqual({ id: 12 });
    expect(deleteSchema.safeParse({ id: "abc" }).success).toBe(false);
    expect(deleteSchema.safeParse({}).success).toBe(false);
  });
});

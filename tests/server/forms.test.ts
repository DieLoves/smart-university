import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { writeErrorState } from "@/server/forms";
import { clampPage, spInt, spPage, spString } from "@/lib/search-params";
import { FACTORY_ADMIN_EMAIL } from "../db/factory";

// forms.ts is server-only; in Vitest the marker module just needs to load.
vi.mock("server-only", () => ({}));

// The app writes through its own su_app connection, so the fixtures are committed and removed after.
const tag = Math.random().toString(36).slice(2, 8);
let admin: Actor;
let facultyId: number;
let specialtyId: number;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  await withActor(admin, async (tx) => {
    const f = await tx.faculty.create({ data: { name: `Факультет форм ${tag}`, code: `FRM-${tag}` } });
    const s = await tx.specialty.create({
      data: { facultyId: f.id, name: `Специальность форм ${tag}`, code: `FRM-S-${tag}` },
    });
    facultyId = f.id;
    specialtyId = s.id;
  });
});

afterAll(async () => {
  await withActor(admin, async (tx) => {
    await tx.specialty.deleteMany({ where: { id: specialtyId } });
    await tx.faculty.deleteMany({ where: { id: facultyId } });
  });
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

describe("writeErrorState", () => {
  it("SU error becomes form message", () => {
    expect(writeErrorState(new Error("SU_FORBIDDEN: только администратор"))).toEqual({
      ok: false,
      message: "только администратор",
    });
  });

  it("unique violation lands under its field", async () => {
    const e = await caught(() =>
      withActor(admin, (tx) => tx.faculty.create({ data: { name: `Дубль ${tag}`, code: `FRM-${tag}` } })),
    );
    const state = writeErrorState(e, { faculties_code_key: { field: "code", message: "Код уже занят" } });
    expect(state.ok).toBe(false);
    expect(state.fieldErrors?.code?.[0]).toBe("Код уже занят");
  });

  it("unique violation without a mapping is a general message", async () => {
    const e = await caught(() =>
      withActor(admin, (tx) => tx.faculty.create({ data: { name: `Дубль ${tag}`, code: `FRM-${tag}` } })),
    );
    expect(writeErrorState(e)).toEqual({ ok: false, message: "Такая запись уже есть" });
  });

  it("fk violation on delete", async () => {
    const e = await caught(() => withActor(admin, (tx) => tx.faculty.delete({ where: { id: facultyId } })));
    expect(writeErrorState(e).message).toBe("Нельзя удалить: есть связанные записи");
  });

  it("fk violation on create/update is not about deleting", async () => {
    const e = await caught(() =>
      withActor(admin, (tx) => tx.specialty.create({ data: { name: `Без факультета ${tag}`, code: `FK-${tag}`, facultyId: 2_000_000_000 } })),
    );
    expect(writeErrorState(e, {}, { operation: "save" }).message).toBe(
      "Связанная запись не найдена — обновите страницу",
    );
    expect(writeErrorState(e, {}, { operation: "delete" }).message).toBe("Нельзя удалить: есть связанные записи");
  });

  it("unique violation falls back to the column list", () => {
    const e = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["code"] } });
    expect(writeErrorState(e, { code: { field: "code", message: "Код уже занят" } })).toEqual({
      ok: false,
      fieldErrors: { code: ["Код уже занят"] },
    });
  });

  it("check violation is an out-of-range message", async () => {
    const e = await caught(() =>
      withActor(admin, (tx) =>
        tx.subject.create({ data: { name: `Предмет форм ${tag}`, code: `FRM-${tag}`, credits: 0, hours: 10 } }),
      ),
    );
    expect(writeErrorState(e)).toEqual({ ok: false, message: "Значение вне допустимого диапазона" });
  });

  it("unknown error is rethrown", () => {
    const boom = new Error("connection lost");
    expect(() => writeErrorState(boom)).toThrow(boom);
  });
});

describe("search params", () => {
  it("parses page, ints and strings defensively", () => {
    expect(spPage({ page: "abc" })).toBe(1);
    expect(spPage({ page: "-3" })).toBe(1);
    expect(spPage({})).toBe(1);
    expect(spPage({ page: "4" })).toBe(4);
    expect(spInt({ group: "7x" }, "group")).toBeUndefined();
    expect(spInt({ group: "7" }, "group")).toBe(7);
    expect(spInt({ group: "0" }, "group")).toBeUndefined();
    // за пределами int4 PostgreSQL падает с 22003, поэтому такой id — «не указан»
    expect(spInt({ group: "2147483647" }, "group")).toBe(2147483647);
    expect(spInt({ group: "2147483648" }, "group")).toBeUndefined();
    expect(spInt({ group: "3000000000" }, "group")).toBeUndefined();
    expect(spPage({ page: "3000000000" })).toBe(1);
    expect(spString({ q: "  иванов " }, "q")).toBe("иванов");
    expect(spString({ q: "   " }, "q")).toBeUndefined();
    expect(spString({ q: ["a", "b"] }, "q")).toBe("a");
  });

  it("clamps the page to the last one", () => {
    expect(clampPage(9, 30)).toBe(2);
    expect(clampPage(1, 0)).toBe(1);
    expect(clampPage(2, 50)).toBe(2);
  });
});

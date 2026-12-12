import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { hashToken } from "@/server/auth/tokens";
import { registerUser } from "@/server/auth/service";
import { changePasswordAction } from "@/server/auth/actions";
import { FieldRuleError } from "@/server/forms";
import { listUsers } from "@/server/users/queries";
import { activateUser, deleteUser, setStatus } from "@/server/users/service";
import { deleteUserAction } from "@/server/users/actions";
import { appPool, ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current = vi.hoisted(() => ({ user: { id: 0, role: "student" as const }, token: "", adminId: 0 }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: current.token }) }) }));
vi.mock("@/server/auth/session", () => ({
  SESSION_COOKIE: "su_session",
  requireUser: async () => current.user,
  requireRole: async () => ({ id: current.adminId }),
  dashboardPath: (role: string) => `/${role}`,
  endSession: async () => {},
  getRequestMeta: async () => ({ ip: null, userAgent: null }),
  startSession: async () => true,
}));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
const low = tag.toLowerCase();
const PASSWORD = "secret123";
let admin: Actor;
let w: World;
let seq = 0;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  current.adminId = u.id;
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
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("DELETE FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE card_no LIKE $1)", [`%${tag}%`]);
    await c.query("DELETE FROM students WHERE card_no LIKE $1", [`%${tag}%`]);
    await c.query("DELETE FROM teachers WHERE email LIKE $1", [`%${low}%`]);
    await removeWorlds(c, [w]);
    await c.query("DELETE FROM users WHERE email LIKE $1", [`%.${low}@users.test`]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

/** A self-registered (pending) account. */
async function mkPending(role: "student" | "teacher", cardNo?: string) {
  const email = `pending${++seq}.${low}@users.test`;
  const r = await registerUser({ email, password: PASSWORD, role, lastName: "Ждущий", firstName: "Тест", cardNo });
  expect(r.ok).toBe(true);
  return prisma.user.findUniqueOrThrow({ where: { email } });
}

/** A student card without an account, in the factory group. */
async function mkCard(cardNo: string, userId: number | null = null) {
  const { rows } = await ownerPool.query<{ id: number }>(
    `INSERT INTO students (user_id, group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
     VALUES ($1, $2, 'Карточкин', 'Тест', '2005-01-01', '+77010000000', $3, $4, extract(year FROM CURRENT_DATE)::int)
     RETURNING id`,
    [userId, w.group.id, `card${++seq}.${low}@students.test`, cardNo],
  );
  return rows[0].id;
}

async function mkTeacherCard() {
  const { rows } = await ownerPool.query<{ id: number }>(
    `INSERT INTO teachers (last_name, first_name, phone, email, department, position)
     VALUES ('Карточкин', 'Учитель', '+77010000000', $1, 'Кафедра тестов', 'доцент') RETURNING id`,
    [`card${++seq}.${low}@teachers.test`],
  );
  return rows[0].id;
}

async function caught(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected the call to throw");
}

describe("activateUser", () => {
  it("pending student activated with matching card_no is linked and active", async () => {
    const cardNo = `SU-A-${tag}-1`;
    const cardId = await mkCard(cardNo);
    const u = await mkPending("student", cardNo);

    await activateUser(admin, { userId: u.id, cardNo });

    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.status).toBe("active");
    expect(after.pendingCardNo).toBeNull();
    expect((await prisma.student.findUniqueOrThrow({ where: { id: cardId } })).userId).toBe(u.id);
  });

  it("pending teacher is linked to the chosen card without an account", async () => {
    const cardId = await mkTeacherCard();
    const u = await mkPending("teacher");

    await activateUser(admin, { userId: u.id, teacherId: cardId });

    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("active");
    expect((await prisma.teacher.findUniqueOrThrow({ where: { id: cardId } })).userId).toBe(u.id);
  });

  it("unknown card_no → field error, nothing written", async () => {
    const u = await mkPending("student", `SU-A-${tag}-NONE`);
    const e = await caught(() => activateUser(admin, { userId: u.id, cardNo: `SU-A-${tag}-NONE` }));
    expect(e).toBeInstanceOf(FieldRuleError);
    expect((e as FieldRuleError).field).toBe("cardNo");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("pending");
  });

  it("card already linked to another user → error, nothing written", async () => {
    const cardNo = `SU-A-${tag}-3`;
    const owner = await mkPending("student");
    const cardId = await mkCard(cardNo, owner.id);
    const u = await mkPending("student", cardNo);

    const e = await caught(() => activateUser(admin, { userId: u.id, cardNo }));
    expect(e).toBeInstanceOf(FieldRuleError);
    expect((e as FieldRuleError).message).toContain("уже привязана");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("pending");
    expect((await prisma.student.findUniqueOrThrow({ where: { id: cardId } })).userId).toBe(owner.id);
  });

  it("teacher actor cannot activate (database guard)", async () => {
    const u = await mkPending("student", `SU-A-${tag}-4`);
    const c = await appPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [String(w.teacher.userId)]);
      const e = await caught(() => c.query("UPDATE users SET status = 'active' WHERE id = $1", [u.id]));
      expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("pending");
  });

  it.each(["student", "teacher"] as const)(
    "admin cannot activate a pending %s without a linked card by SQL (database guard)",
    async (role) => {
      const u = await mkPending(role, role === "student" ? `SU-A-${tag}-G${role}` : undefined);
      const c = await appPool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.user_id', $1, true)", [String(admin.userId)]);
        const e = await caught(() => c.query("UPDATE users SET status = 'active' WHERE id = $1", [u.id]));
        expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("pending");
    },
  );

  it("a pending account cannot be 'unblocked' without a card", async () => {
    const u = await mkPending("student", `SU-A-${tag}-5`);
    const e = await caught(() => setStatus(admin, { userId: u.id, status: "active" }));
    expect(e).toBeInstanceOf(FieldRuleError);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("pending");
  });
});

describe("setStatus", () => {
  it("block deletes the user's sessions; unblock restores access", async () => {
    const userId = w.students[2].userId;
    await prisma.session.createMany({
      data: [1, 2].map((n) => ({ tokenHash: hashToken(`blk-${tag}-${n}`), userId, expiresAt: new Date(Date.now() + 3_600_000) })),
    });
    await setStatus(admin, { userId, status: "blocked" });
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe("blocked");

    await setStatus(admin, { userId, status: "active" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe("active");
  });

  it("the database ends the sessions of a blocked user for any writer", async () => {
    const userId = w.students[2].userId;
    await prisma.session.create({ data: { tokenHash: hashToken(`db-${tag}`), userId, expiresAt: new Date(Date.now() + 3_600_000) } });
    await ownerPool.query("UPDATE users SET status = 'blocked' WHERE id = $1", [userId]);
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
    await ownerPool.query("UPDATE users SET status = 'active' WHERE id = $1", [userId]);
  });

  it("admin cannot block himself", async () => {
    const e = await caught(() => setStatus(admin, { userId: admin.userId, status: "blocked" }));
    expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.userId } })).status).toBe("active");
  });

  it("admin cannot move himself back to pending by SQL either", async () => {
    const c = await appPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [String(admin.userId)]);
      const e = await caught(() => c.query("UPDATE users SET status = 'pending' WHERE id = $1", [admin.userId]));
      expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });
});

describe("deleteUser (0020)", () => {
  const form = (fields: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fd;
  };

  it("removes a pending registration", async () => {
    const u = await mkPending("student", `SU-D-${tag}-1`);
    expect(await deleteUserAction({}, form({ userId: String(u.id) }))).toEqual({ ok: true, message: "Пользователь удалён" });
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
  });

  it("removes an account; the linked student card stays without it", async () => {
    const cardId = await mkCard(`SU-D-${tag}-2`);
    const u = await mkPending("student", `SU-D-${tag}-2`);
    await activateUser(admin, { userId: u.id, cardNo: `SU-D-${tag}-2` });
    await deleteUser(admin, u.id);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
    expect((await prisma.student.findUniqueOrThrow({ where: { id: cardId } })).userId).toBeNull();
  });

  it("shows the database text: oneself, an author of grades or tests", async () => {
    expect(await deleteUserAction({}, form({ userId: String(admin.userId) }))).toEqual({
      ok: false,
      message: "нельзя удалить собственную учётную запись",
    });
    // The teacher authors a test (the author trigger wants him as the actor).
    const author = await ownerPool.connect();
    let examId = 0;
    try {
      await author.query("BEGIN");
      await author.query("SELECT set_config('app.user_id', $1, true)", [String(w.teacher.userId)]);
      const { rows } = await author.query<{ id: number }>(
        `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, created_by)
         VALUES ($1, 'test', $2, 10, 50, $3) RETURNING id`,
        [w.course.id, `Автор ${tag}`, w.teacher.userId],
      );
      examId = rows[0].id;
      await author.query("COMMIT");
    } finally {
      author.release();
    }
    try {
      const res = await deleteUserAction({}, form({ userId: String(w.teacher.userId) }));
      expect(res.ok).toBe(false);
      expect(res.message).toMatch(/заблокируйте учётную запись вместо удаления/);
      expect(await prisma.user.findUnique({ where: { id: w.teacher.userId } })).not.toBeNull();
    } finally {
      const c = await ownerPool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SET LOCAL session_replication_role = replica");
        await c.query("DELETE FROM exams WHERE id = $1", [examId]);
        await c.query("COMMIT");
      } finally {
        c.release();
      }
    }
  });
});

describe("listUsers", () => {
  it("filters by status and role and searches by e-mail", async () => {
    const u = await mkPending("student", `SU-A-${tag}-6`);
    const found = await listUsers({ q: `pending`, status: "pending", role: "student", page: 1 });
    expect(found.rows.every((r) => r.status === "pending" && r.role === "student")).toBe(true);
    expect(found.rows.map((r) => r.id)).toContain(u.id);
    expect(found.rows.find((r) => r.id === u.id)?.pendingCardNo).toBe(`SU-A-${tag}-6`);
    expect((await listUsers({ q: u.email, role: "teacher", page: 1 })).total).toBe(0);
  });
});

describe("changePasswordAction", () => {
  const form = (o: string, p: string, c = p) => {
    const fd = new FormData();
    fd.set("oldPassword", o);
    fd.set("password", p);
    fd.set("passwordConfirm", c);
    return fd;
  };

  it("changePassword wrong current → field error", async () => {
    const u = await mkPending("student", `SU-A-${tag}-7`);
    current.user = { id: u.id, role: "student" };
    const r = await changePasswordAction({}, form("not-the-old", "brand-new-pass"));
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.oldPassword?.[0]).toBe("Неверный текущий пароль");
  });

  it("changePassword kills other sessions and keeps the current one", async () => {
    const u = await mkPending("student", `SU-A-${tag}-8`);
    const expiresAt = new Date(Date.now() + 3_600_000);
    await prisma.session.createMany({
      data: ["cur", "other"].map((n) => ({ tokenHash: hashToken(`pw-${tag}-${n}`), userId: u.id, expiresAt })),
    });
    current.user = { id: u.id, role: "student" };
    current.token = `pw-${tag}-cur`;

    const r = await changePasswordAction({}, form(PASSWORD, "brand-new-pass"));
    expect(r.ok).toBe(true);
    const left = await prisma.session.findMany({ where: { userId: u.id } });
    expect(left.map((s) => s.tokenHash)).toEqual([hashToken(`pw-${tag}-cur`)]);
  });
});

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { hashToken } from "@/server/auth/tokens";
import { loginSchema } from "@/server/auth/schemas";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL } from "../db/factory";
import {
  authenticate,
  changePassword,
  createSessionRecord,
  findUserBySessionToken,
  registerUser,
  requestPasswordReset,
  resetPassword,
  setUserStatus,
} from "@/server/auth/service";

const META = { ip: "127.0.0.1", userAgent: "vitest" };
const PASSWORD = "secret123";
const run = Math.random().toString(36).slice(2, 8);
let seq = 0;
const created: string[] = [];

function email(): string {
  const e = `auth-${run}-${++seq}@test.local`;
  created.push(e);
  return e;
}

/** Accounts are created by an administrator (users guard): the committed factory admin. */
async function factoryAdmin(): Promise<Actor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  return { userId: u.id, role: "admin" };
}

async function mkUser(opts: { status?: string; role?: string } = {}) {
  const e = email();
  const role = await prisma.role.findUniqueOrThrow({ where: { code: opts.role ?? "student" } });
  const passwordHash = await hashPassword(PASSWORD);
  const user = await withActor(await factoryAdmin(), (tx) =>
    tx.user.create({
      data: { email: e, passwordHash, roleId: role.id, status: opts.status ?? "active", displayName: "Тестов Тест" },
    }),
  );
  return { id: user.id, email: e, role: role.code as "admin" | "teacher" | "student" };
}

/** A session issued for the user's current password hash (what a fresh login would do). */
async function issueSession(userId: number) {
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const s = await createSessionRecord(userId, META, passwordHash);
  if (!s) throw new Error("session was not issued");
  return s;
}

async function mkAdmin() {
  return mkUser({ role: "admin" });
}

/** Captures the token that requestPasswordReset prints as the demo mail. */
async function captureResetToken(mail: string): Promise<string> {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await requestPasswordReset(mail);
    const line = spy.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("[demo-mail]"));
    if (!line) throw new Error("demo-mail line not logged");
    return line.split("/reset-password/")[1];
  } finally {
    spy.mockRestore();
  }
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  const list = created.splice(0);
  await prisma.loginHistory.deleteMany({ where: { emailAttempted: { in: list } } });
  await prisma.user.deleteMany({ where: { email: { in: list } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("authenticate", () => {
  it("login ok writes success history", async () => {
    const u = await mkUser();
    const r = await authenticate(u.email, PASSWORD, META);
    expect(r).toMatchObject({ ok: true, userId: u.id, role: "student" });
    const h = await prisma.loginHistory.findMany({ where: { emailAttempted: u.email } });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ success: true, userId: u.id, ip: "127.0.0.1", userAgent: "vitest" });
  });

  it("wrong password → invalid + failed history", async () => {
    const u = await mkUser();
    expect(await authenticate(u.email, "nope-nope", META)).toEqual({ ok: false, reason: "invalid" });
    const h = await prisma.loginHistory.findMany({ where: { emailAttempted: u.email } });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ success: false, reason: "invalid", userId: u.id });
  });

  it("unknown email → invalid with failed history", async () => {
    const e = email();
    expect(await authenticate(e, PASSWORD, META)).toEqual({ ok: false, reason: "invalid" });
    const h = await prisma.loginHistory.findMany({ where: { emailAttempted: e } });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ success: false, userId: null });
  });

  it("email case and spaces normalized", async () => {
    const u = await mkUser();
    const r = await authenticate(`  ${u.email.toUpperCase()}  `, PASSWORD, META);
    expect(r).toMatchObject({ ok: true, userId: u.id, role: "student" });
  });

  it("pending user → pending", async () => {
    const u = await mkUser({ status: "pending" });
    expect(await authenticate(u.email, PASSWORD, META)).toEqual({ ok: false, reason: "pending" });
    const h = await prisma.loginHistory.findFirstOrThrow({ where: { emailAttempted: u.email } });
    expect(h).toMatchObject({ success: false, reason: "pending" });
  });

  it("blocked user → blocked", async () => {
    const u = await mkUser({ status: "blocked" });
    expect(await authenticate(u.email, PASSWORD, META)).toEqual({ ok: false, reason: "blocked" });
  });

  it("wrong password for a pending user does not reveal the status", async () => {
    const u = await mkUser({ status: "pending" });
    expect(await authenticate(u.email, "wrong-wrong", META)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("sessions", () => {
  it("creates a session stored by hash and finds the user", async () => {
    const u = await mkUser();
    const { token, expiresAt } = await issueSession(u.id);
    const row = await prisma.session.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    expect(row.tokenHash).not.toBe(token);
    const days = (expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
    expect(await findUserBySessionToken(token)).toEqual({
      id: u.id,
      email: u.email,
      role: "student",
      displayName: u.email,
    });
  });

  it("displayName comes from the linked teacher row", async () => {
    const u = await mkUser({ role: "teacher" });
    // Teacher cards are a reference table: administrator only (admin-only guard, 0010).
    const admin = await factoryAdmin();
    await withActor(admin, (tx) =>
      tx.teacher.create({
        data: {
          userId: u.id,
          lastName: "Петров",
          firstName: "Пётр",
          phone: "+70000000001",
          email: u.email,
          department: "Каф",
          position: "Доцент",
        },
      }),
    );
    const { token } = await issueSession(u.id);
    expect((await findUserBySessionToken(token))?.displayName).toBe("Петров Пётр");
    await withActor(admin, (tx) => tx.teacher.deleteMany({ where: { userId: u.id } }));
  });

  it("displayName falls back to e-mail without a linked row", async () => {
    const u = await mkAdmin();
    const { token } = await issueSession(u.id);
    expect((await findUserBySessionToken(token))?.displayName).toBe(u.email);
  });

  it("expired session not found", async () => {
    const u = await mkUser();
    const { token } = await issueSession(u.id);
    await prisma.session.updateMany({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await findUserBySessionToken(token)).toBeNull();
  });

  it("unknown token and non-active user are not found", async () => {
    expect(await findUserBySessionToken("garbage")).toBeNull();
    const u = await mkUser();
    const { token } = await issueSession(u.id);
    await setUserStatus(await factoryAdmin(), u.id, "blocked");
    expect(await findUserBySessionToken(token)).toBeNull();
  });

  it("blocking kills existing sessions", async () => {
    const admin = await mkAdmin();
    const u = await mkUser();
    const a = await issueSession(u.id);
    const b = await issueSession(u.id);
    await setUserStatus({ userId: admin.id, role: "admin" }, u.id, "blocked");
    expect(await findUserBySessionToken(a.token)).toBeNull();
    expect(await findUserBySessionToken(b.token)).toBeNull();
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(0);
    const audit = await prisma.auditLog.findFirst({
      where: { tableName: "users", recordId: u.id, operation: "UPDATE" },
      orderBy: { id: "desc" },
    });
    expect(audit?.actorUserId).toBe(admin.id);
  });

  it("setUserStatus active unblocks the account", async () => {
    // pending → active needs a linked card (0017); unblocking does not.
    const admin = await mkAdmin();
    const u = await mkUser({ status: "blocked" });
    await setUserStatus({ userId: admin.id, role: "admin" }, u.id, "active");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("active");
  });

  it("setUserStatus refuses a non-admin actor", async () => {
    const teacher = await mkUser({ role: "teacher" });
    const u = await mkUser();
    await expect(setUserStatus({ userId: teacher.id, role: "teacher" }, u.id, "blocked")).rejects.toThrow();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe("active");
  });

  it("the database refuses a status change without an admin actor", async () => {
    const u = await mkUser();
    await expect(prisma.user.update({ where: { id: u.id }, data: { status: "blocked" } })).rejects.toThrow(
      /SU_FORBIDDEN/,
    );
  });
});

describe("login vs password reset / block (session issuance)", () => {
  async function loginCredential(mail: string) {
    const r = await authenticate(mail, PASSWORD, META);
    if (!r.ok) throw new Error("login failed");
    return r;
  }

  it("a reset between password check and session creation issues no session", async () => {
    const u = await mkUser();
    const login = await loginCredential(u.email);
    const t = await captureResetToken(u.email);
    expect(await resetPassword(t, "brand-new-pass")).toBe("ok");
    expect(await createSessionRecord(login.userId, META, login.credential)).toBeNull();
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(0);
  });

  it("a block between password check and session creation issues no session", async () => {
    const u = await mkUser();
    const login = await loginCredential(u.email);
    await setUserStatus(await factoryAdmin(), u.id, "blocked");
    expect(await createSessionRecord(login.userId, META, login.credential)).toBeNull();
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(0);
  });

  it("a password change committed while the session is being issued wins (row lock)", async () => {
    const u = await mkUser();
    const login = await loginCredential(u.email);
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("UPDATE users SET password_hash = 'changed-meanwhile' WHERE id = $1", [u.id]);
      const pending = createSessionRecord(login.userId, META, login.credential);
      // Give the session transaction time to queue behind the uncommitted change.
      await new Promise((r) => setTimeout(r, 300));
      await c.query("COMMIT");
      expect(await pending).toBeNull();
    } finally {
      c.release();
    }
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(0);
  });

  it("an unchanged credential gets its session", async () => {
    const u = await mkUser();
    const login = await loginCredential(u.email);
    const s = await createSessionRecord(login.userId, META, login.credential);
    expect(s).not.toBeNull();
    expect(await findUserBySessionToken(s!.token)).toMatchObject({ id: u.id });
  });
});

describe("registerUser", () => {
  it("register creates pending student with card no", async () => {
    const e = email();
    const r = await registerUser({
      email: e,
      password: PASSWORD,
      role: "student",
      lastName: "Сидоров",
      firstName: "Сидор",
      middleName: "Сидорович",
      cardNo: "CARD-123",
    });
    expect(r).toEqual({ ok: true });
    const u = await prisma.user.findUniqueOrThrow({ where: { email: e }, include: { role: true } });
    expect(u).toMatchObject({ status: "pending", pendingCardNo: "CARD-123", displayName: "Сидоров Сидор" });
    expect(u.role.code).toBe("student");
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("register teacher has no card no", async () => {
    const e = email();
    await registerUser({ email: e, password: PASSWORD, role: "teacher", lastName: "А", firstName: "Б" });
    const u = await prisma.user.findUniqueOrThrow({ where: { email: e } });
    expect(u.pendingCardNo).toBeNull();
    expect(u.status).toBe("pending");
  });

  it("register duplicate email → email_taken", async () => {
    const u = await mkUser();
    const r = await registerUser({
      email: u.email,
      password: PASSWORD,
      role: "student",
      lastName: "А",
      firstName: "Б",
      cardNo: "X",
    });
    expect(r).toEqual({ ok: false, reason: "email_taken" });
  });
});

describe("password reset", () => {
  it("silently ignores unknown e-mail", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(requestPasswordReset(email())).resolves.toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it("reset token is single use and expires after 30 min", async () => {
    const u = await mkUser();
    const t1 = await captureResetToken(u.email);
    const row = await prisma.passwordReset.findUniqueOrThrow({ where: { tokenHash: hashToken(t1) } });
    const mins = (row.expiresAt.getTime() - Date.now()) / 60_000;
    expect(mins).toBeGreaterThan(29.9);
    expect(mins).toBeLessThanOrEqual(30);

    expect(await resetPassword(t1, "brand-new-pass")).toBe("ok");
    expect(await resetPassword(t1, "another-pass-1")).toBe("invalid");
    expect(await authenticate(u.email, "brand-new-pass", META)).toMatchObject({ ok: true });
    expect(await authenticate(u.email, PASSWORD, META)).toMatchObject({ ok: false });

    const t2 = await captureResetToken(u.email);
    await prisma.passwordReset.update({
      where: { tokenHash: hashToken(t2) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await resetPassword(t2, "yet-another-1")).toBe("expired");
    expect(await resetPassword("no-such-token", "yet-another-1")).toBe("invalid");
  });

  it("a successful reset voids the user's other unused reset links", async () => {
    const u = await mkUser();
    const t1 = await captureResetToken(u.email);
    const t2 = await captureResetToken(u.email);
    expect(await resetPassword(t2, "brand-new-pass")).toBe("ok");
    expect(await resetPassword(t1, "another-pass-1")).toBe("invalid");
    expect(await authenticate(u.email, "brand-new-pass", META)).toMatchObject({ ok: true });
  });

  it("reset kills sessions", async () => {
    const u = await mkUser();
    const { token } = await issueSession(u.id);
    const t = await captureResetToken(u.email);
    expect(await resetPassword(t, "brand-new-pass")).toBe("ok");
    expect(await findUserBySessionToken(token)).toBeNull();
  });

  it("e-mail case is normalized when requesting a reset", async () => {
    const u = await mkUser();
    const t = await captureResetToken(`  ${u.email.toUpperCase()} `);
    expect(await resetPassword(t, "brand-new-pass")).toBe("ok");
  });
});

describe("changePassword", () => {
  it("change password with wrong old → wrong_password", async () => {
    const u = await mkUser();
    expect(await changePassword({ userId: u.id, role: u.role }, "not-the-old", "brand-new-pass")).toBe(
      "wrong_password",
    );
    expect(await authenticate(u.email, PASSWORD, META)).toMatchObject({ ok: true });
  });

  it("change password with right old updates the hash", async () => {
    const u = await mkUser();
    expect(await changePassword({ userId: u.id, role: u.role }, PASSWORD, "brand-new-pass")).toBe("ok");
    expect(await authenticate(u.email, "brand-new-pass", META)).toMatchObject({ ok: true });
  });

  it("the audit trail records the user as the actor of his password change", async () => {
    const u = await mkUser();
    await changePassword({ userId: u.id, role: u.role }, PASSWORD, "brand-new-pass");
    const audit = await prisma.auditLog.findFirst({
      where: { tableName: "users", recordId: u.id, operation: "UPDATE" },
      orderBy: { id: "desc" },
    });
    expect(audit?.actorUserId).toBe(u.id);
  });
});

describe("loginSchema", () => {
  it("limits the password to 200 characters with a Russian message", () => {
    expect(loginSchema.safeParse({ email: "a@b.kz", password: "x".repeat(200) }).success).toBe(true);
    const r = loginSchema.safeParse({ email: "a@b.kz", password: "x".repeat(201) });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Пароль слишком длинный");
  });
});

describe("withActor", () => {
  it("sets app.user_id for the transaction only", async () => {
    const admin = await mkAdmin();
    const inside = await withActor({ userId: admin.id, role: "admin" }, (tx) =>
      tx.$queryRaw<{ a: number | null }[]>`SELECT fn_current_actor() AS a`,
    );
    expect(inside[0].a).toBe(admin.id);
    const outside = await prisma.$queryRaw<{ a: number | null }[]>`SELECT fn_current_actor() AS a`;
    expect(outside[0].a).toBeNull();
  });
});

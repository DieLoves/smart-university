import { prisma, withActor, type Actor, type RoleCode } from "@/server/db";
import { hashPassword, verifyPassword } from "./password";
import { hashToken, newToken } from "./tokens";

export type CurrentUser = { id: number; email: string; role: RoleCode; displayName: string };
export type RequestMeta = { ip: string | null; userAgent: string | null };
export type RegisterInput = {
  email: string;
  password: string;
  role: "student" | "teacher";
  lastName: string;
  firstName: string;
  middleName?: string;
  cardNo?: string;
};

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 30 * 60 * 1000;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

// Verified against when the e-mail is unknown, so a miss costs the same time as a wrong password.
let dummyHash: Promise<string> | undefined;

export async function authenticate(
  rawEmail: string,
  password: string,
  meta: RequestMeta,
): Promise<
  | { ok: true; userId: number; role: RoleCode; credential: string }
  | { ok: false; reason: "invalid" | "pending" | "blocked" }
> {
  const email = normalizeEmail(rawEmail);
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });

  let passwordOk: boolean;
  if (user) {
    passwordOk = await verifyPassword(user.passwordHash, password);
  } else {
    await verifyPassword(await (dummyHash ??= hashPassword("dummy-password")), password);
    passwordOk = false;
  }

  // Status is revealed only to someone who knows the password.
  const reason = !user || !passwordOk ? "invalid" : user.status === "active" ? null : (user.status as "pending" | "blocked");

  await prisma.loginHistory.create({
    data: {
      userId: user?.id ?? null,
      emailAttempted: email,
      success: reason === null,
      reason,
      ip: meta.ip,
      userAgent: meta.userAgent,
    },
  });

  if (reason !== null || !user) return { ok: false, reason: reason ?? "invalid" };
  // credential = the hash the password was checked against; it never leaves the server.
  return { ok: true, userId: user.id, role: user.role.code as RoleCode, credential: user.passwordHash };
}

/**
 * Issues a session for a login that verified `credential` (authenticate). A reset or a block may
 * commit between the password check and this call: the user row is locked (the same row a reset
 * or a block updates before deleting sessions) and the session is issued only if the password
 * hash is unchanged and the account is still active. null = refused.
 */
export async function createSessionRecord(
  userId: number,
  meta: RequestMeta,
  credential: string,
): Promise<{ token: string; expiresAt: Date } | null> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  return prisma.$transaction(async (tx) => {
    const [user] = await tx.$queryRaw<{ password_hash: string; status: string }[]>`
      SELECT password_hash, status FROM users WHERE id = ${userId} FOR UPDATE`;
    if (!user || user.password_hash !== credential || user.status !== "active") return null;
    await tx.session.create({
      data: { tokenHash: hashToken(token), userId, expiresAt, ip: meta.ip, userAgent: meta.userAgent },
    });
    return { token, expiresAt };
  });
}

export async function findUserBySessionToken(token: string): Promise<CurrentUser | null> {
  const session = await prisma.session.findFirst({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() }, user: { status: "active" } },
    include: {
      user: {
        include: {
          role: true,
          student: { select: { lastName: true, firstName: true } },
          teacher: { select: { lastName: true, firstName: true } },
        },
      },
    },
  });
  if (!session) return null;
  const { user } = session;
  const person = user.student ?? user.teacher;
  return {
    id: user.id,
    email: user.email,
    role: user.role.code as RoleCode,
    displayName: person ? `${person.lastName} ${person.firstName}` : user.email,
  };
}

export async function deleteSessionByToken(token: string): Promise<void> {
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function registerUser(
  input: RegisterInput,
): Promise<{ ok: true } | { ok: false; reason: "email_taken" }> {
  const email = normalizeEmail(input.email);
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return { ok: false, reason: "email_taken" };
  }
  const role = await prisma.role.findUniqueOrThrow({ where: { code: input.role } });
  try {
    await prisma.user.create({
      data: {
        email,
        passwordHash: await hashPassword(input.password),
        roleId: role.id,
        status: "pending",
        displayName: `${input.lastName} ${input.firstName}`,
        pendingCardNo: input.role === "student" ? (input.cardNo ?? null) : null,
      },
    });
  } catch (e) {
    // Lost a race against another registration with the same e-mail (P2002 = unique violation).
    if ((e as { code?: string }).code === "P2002") return { ok: false, reason: "email_taken" };
    throw e;
  }
  return { ok: true };
}

export async function requestPasswordReset(rawEmail: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(rawEmail) } });
  if (!user || user.status === "blocked") return;
  const token = newToken();
  await prisma.passwordReset.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
  });
  // No mail server: the link goes to the server log (and the admin's reset-requests page).
  console.log(`[demo-mail] ${process.env.APP_URL ?? "http://localhost:3000"}/reset-password/${token}`);
}

export async function resetPassword(token: string, newPassword: string): Promise<"ok" | "invalid" | "expired"> {
  const row = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.usedAt) return "invalid";
  if (row.expiresAt <= new Date()) return "expired";
  const passwordHash = await hashPassword(newPassword);
  return prisma.$transaction(async (tx) => {
    // The conditional update makes the token single-use even for concurrent requests.
    const claimed = await tx.passwordReset.updateMany({
      where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return "invalid";
    // Any other link the user requested is void now too.
    await tx.passwordReset.updateMany({
      where: { userId: row.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId: row.userId } });
    return "ok";
  });
}

/**
 * The authenticated user changes his own password; the audit trail records him as the actor.
 * Every session except the current one (keepToken) ends: a stolen session does not survive the change.
 * Without keepToken all sessions end.
 */
export async function changePassword(
  actor: Actor,
  oldPassword: string,
  newPassword: string,
  keepToken?: string,
): Promise<"ok" | "wrong_password"> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
  if (!(await verifyPassword(user.passwordHash, oldPassword))) return "wrong_password";
  const passwordHash = await hashPassword(newPassword);
  await withActor(actor, async (tx) => {
    await tx.user.update({ where: { id: actor.userId }, data: { passwordHash } });
    await tx.session.deleteMany({
      where: { userId: actor.userId, ...(keepToken ? { tokenHash: { not: hashToken(keepToken) } } : {}) },
    });
  });
  return "ok";
}

export async function setUserStatus(
  actor: Actor,
  userId: number,
  status: "pending" | "active" | "blocked",
): Promise<void> {
  // The database refuses it too (users guard, 0009); this keeps the rule visible in the app.
  if (actor.role !== "admin") throw new Error("setUserStatus: только администратор меняет статус учётной записи");
  await withActor(actor, async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { status } });
    if (status === "blocked") await tx.session.deleteMany({ where: { userId } });
  });
}

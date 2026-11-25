import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { RoleCode } from "@/server/db";
import {
  createSessionRecord,
  deleteSessionByToken,
  findUserBySessionToken,
  type CurrentUser,
  type RequestMeta,
} from "./service";

export type { CurrentUser };

export const SESSION_COOKIE = "su_session";

/** Dashboard of each role. */
export const dashboardPath = (role: RoleCode) => `/${role}` as const;

export async function getRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip");
  return { ip: ip || null, userAgent: h.get("user-agent") };
}

// Deliberately not a `use cache` scope: a block or logout must take effect on the next request.
// React cache() only de-duplicates the lookup within one render.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // The lookup compares the expiry with the current time: it belongs to the request itself, never
  // to a prerendered (prefetched) shell. Without this, Cache Components rejects `new Date()`.
  await connection();
  return findUserBySessionToken(token);
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(...roles: RoleCode[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect(dashboardPath(user.role));
  return user;
}

/** false = the password or the status changed since the check (createSessionRecord). */
export async function startSession(userId: number, credential: string): Promise<boolean> {
  const session = await createSessionRecord(userId, await getRequestMeta(), credential);
  if (!session) return false;
  const { token, expiresAt } = session;
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return true;
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSessionByToken(token);
  jar.delete(SESSION_COOKIE);
}

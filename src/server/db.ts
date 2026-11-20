import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";

export type RoleCode = "admin" | "teacher" | "student";
export type Actor = { userId: number; role: RoleCode };

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set (see .env.example)");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

// One client per process, also across dev-server module reloads.
const globalForPrisma = globalThis as unknown as { suPrisma?: PrismaClient };
export const prisma: PrismaClient = (globalForPrisma.suPrisma ??= createClient());

/**
 * Runs fn in an interactive transaction acting as `actor`. The database reads app.user_id
 * (trusted for the su_app connection) and derives the role itself: audit, grade history and
 * permission checks all see the same actor. The setting is transaction-local.
 */
export async function withActor<T>(
  actor: Actor,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${String(actor.userId)}, true)`;
    return fn(tx);
  });
}

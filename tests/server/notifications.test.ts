import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { FieldRuleError } from "@/server/forms";
import { countUnread, listMyNotifications, listTeacherGroups } from "@/server/notifications/queries";
import { adminSendSchema } from "@/server/notifications/schemas";
import { markRead, sendAsAdmin, sendToGroupAsTeacher } from "@/server/notifications/service";
import { appPool, ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));

let w: World;
let w2: World;
let teacher: Actor;
let admin: Actor;
const student = (i: number): Actor => ({ userId: w.students[i].userId, role: "student" });

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    w2 = await makeWorld(c);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
  admin = { userId: w.adminUserId, role: "admin" };
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await removeWorlds(c, [w, w2]);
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

const inbox = (i: number) => listMyNotifications(w.students[i].userId, 1);

describe("sending", () => {
  it("a teacher notifies his group: every student of his course gets it, unread", async () => {
    expect(await listTeacherGroups(w.teacher.userId)).toEqual([{ id: w.group.id, name: expect.any(String) }]);
    const n = await sendToGroupAsTeacher(teacher, { groupId: w.group.id, title: "Перенос пары", body: "Пара в среду переносится." });
    expect(n).toBe(3);
    for (let i = 0; i < 3; i++) {
      const box = await inbox(i);
      expect(box.items[0]).toMatchObject({ title: "Перенос пары", readAt: null, kind: "message" });
      expect(box.unread).toBeGreaterThanOrEqual(1);
    }
  });

  it("a teacher cannot notify a foreign group (service) nor a foreign student (database guard)", async () => {
    const e = await caught(() => sendToGroupAsTeacher(teacher, { groupId: w2.group.id, title: "Чужим", body: "Текст" }));
    expect(e).toBeInstanceOf(FieldRuleError);
    expect((e as FieldRuleError).field).toBe("groupId");

    const c = await appPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [String(w.teacher.userId)]);
      const db = await caught(() =>
        c.query(
          "INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body) VALUES ($1, $2, 'message', 'x', 'y')",
          [w2.students[0].userId, w.teacher.userId],
        ),
      );
      expect(parseDbError(db)?.code).toBe("SU_FORBIDDEN");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    expect((await inbox(0)).items.some((i) => i.title === "Чужим")).toBe(false);
  });

  it("a student cannot send notifications (database guard)", async () => {
    const c = await appPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [String(w.students[0].userId)]);
      const e = await caught(() =>
        c.query(
          "INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body) VALUES ($1, $2, 'message', 'x', 'y')",
          [w.students[1].userId, w.students[0].userId],
        ),
      );
      expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("the administrator sends to a group and to one user by e-mail", async () => {
    expect(await sendAsAdmin(admin, { audience: "group", groupId: w2.group.id, title: "Собрание", body: "В пятницу." })).toBe(3);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: w2.students[1].userId }, select: { email: true } });
    expect(await sendAsAdmin(admin, { audience: "user", email, title: "Лично", body: "Зайдите в деканат." })).toBe(1);
    const box = await listMyNotifications(w2.students[1].userId, 1);
    expect(box.items.map((i) => i.title).slice(0, 2)).toEqual(["Лично", "Собрание"]);

    const e = await caught(() => sendAsAdmin(admin, { audience: "user", email: "nobody@nowhere.test", title: "x", body: "y" }));
    expect((e as FieldRuleError).field).toBe("email");
  });

  it("the broadcast form needs a group or an e-mail for those audiences", () => {
    const base = { title: "Тема", body: "Текст" };
    expect(adminSendSchema.safeParse({ ...base, audience: "group" }).error?.issues[0].path).toEqual(["groupId"]);
    expect(adminSendSchema.safeParse({ ...base, audience: "user", email: "" }).error?.issues[0].path).toEqual(["email"]);
    expect(adminSendSchema.safeParse({ ...base, audience: "students" }).success).toBe(true);
  });
});

describe("reading", () => {
  it("a recipient marks one and then all as read; the unread counter follows", async () => {
    await sendToGroupAsTeacher(teacher, { groupId: w.group.id, title: "Второе", body: "Ещё одно." });
    const before = await inbox(1);
    expect(before.unread).toBeGreaterThanOrEqual(2);

    await markRead(student(1), before.items[0].id);
    expect(await countUnread(w.students[1].userId)).toBe(before.unread - 1);

    await markRead(student(1), "all");
    const after = await inbox(1);
    expect(after.unread).toBe(0);
    expect(after.items.every((i) => i.readAt !== null)).toBe(true);
  });

  it("someone else's notification cannot be marked as read (database guard)", async () => {
    const mine = (await inbox(2)).items.find((i) => i.readAt === null)!;
    const e = await caught(() => markRead(student(0), mine.id));
    expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: mine.id } })).readAt).toBeNull();
  });

  it("a low average grade notifies the student (trg_low_gpa_notify)", async () => {
    await prisma.notification.deleteMany({ where: { recipientUserId: w.students[0].userId, kind: "low_gpa" } });
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [String(w.teacher.userId)]);
      await c.query(
        "INSERT INTO grades (course_id, student_id, kind, value, comment, created_by) VALUES ($1, $2, 'control', 2, 'КР', $3)",
        [w.course.id, w.students[0].id, w.teacher.userId],
      );
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const box = await inbox(0);
    expect(box.items.find((i) => i.kind === "low_gpa")).toMatchObject({ title: "Низкий средний балл", readAt: null });
  });
});

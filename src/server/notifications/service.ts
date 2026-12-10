import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
import type { AdminSendInput, TeacherSendInput } from "./schemas";

/*
 * Кто кому может писать, решает БД (trg_notification_guard, 0008): преподаватель — только студентам,
 * записанным на его курсы; отметить прочитанным — только получатель и только read_at; администратор
 * не ограничен. Сервис лишь собирает список получателей одним INSERT … SELECT.
 */

const KIND = "message";

async function insertFor(actor: Actor, recipients: Prisma.Sql, title: string, body: string): Promise<number> {
  return withActor(actor, (tx) =>
    tx.$executeRaw(Prisma.sql`
      INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body)
      SELECT r.user_id, ${actor.userId}, ${KIND}, ${title}, ${body}
        FROM (${recipients}) r`),
  );
}

/** Активные учётные записи студентов группы (студент не в архиве). */
const groupStudents = (groupId: number) => Prisma.sql`
  SELECT DISTINCT s.user_id
    FROM students s JOIN users u ON u.id = s.user_id
   WHERE s.group_id = ${groupId} AND s.archived_at IS NULL AND u.status = 'active'`;

/**
 * Преподаватель пишет группе, где ведёт курс: получают студенты, записанные на его курсы в этой группе.
 * Чужая группа — ошибка под полем; в обход формы (SQL) чужому студенту не даст написать БД.
 */
export async function sendToGroupAsTeacher(actor: Actor, { groupId, title, body }: TeacherSendInput): Promise<number> {
  const count = await insertFor(
    actor,
    Prisma.sql`
      SELECT DISTINCT s.user_id
        FROM students s
        JOIN users u ON u.id = s.user_id AND u.status = 'active'
        JOIN enrollments e ON e.student_id = s.id AND e.status = 'active'
        JOIN teacher_subjects ts ON ts.id = e.course_id AND ts.group_id = s.group_id
        JOIN teachers t ON t.id = ts.teacher_id
       WHERE s.group_id = ${groupId} AND s.archived_at IS NULL AND t.user_id = ${actor.userId}`,
    title,
    body,
  );
  if (count === 0) throw new FieldRuleError("groupId", "В этой группе нет ваших студентов");
  return count;
}

/** Рассылка администратора: роль, все, группа или один пользователь по e-mail. */
export async function sendAsAdmin(actor: Actor, input: AdminSendInput): Promise<number> {
  const activeWithRole = (roles: string[]) => Prisma.sql`
    SELECT u.id AS user_id FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.status = 'active' AND r.code IN (${Prisma.join(roles)})`;
  const recipients: Record<AdminSendInput["audience"], () => Prisma.Sql> = {
    students: () => activeWithRole(["student"]),
    teachers: () => activeWithRole(["teacher"]),
    all: () => activeWithRole(["student", "teacher", "admin"]),
    group: () => groupStudents(input.groupId ?? 0),
    user: () => Prisma.sql`SELECT id AS user_id FROM users WHERE lower(email) = ${input.email ?? ""} AND status = 'active'`,
  };
  const count = await insertFor(actor, recipients[input.audience](), input.title, input.body);
  if (count === 0) {
    if (input.audience === "user") throw new FieldRuleError("email", "Активного пользователя с таким e-mail нет");
    if (input.audience === "group") throw new FieldRuleError("groupId", "В группе нет студентов с активной учётной записью");
    throw new FieldRuleError("audience", "Получателей нет");
  }
  return count;
}

/**
 * Отметить прочитанным. Одно уведомление — без фильтра по получателю: чужое не даст отметить БД
 * (SU_FORBIDDEN); «все» — только свои непрочитанные.
 */
export async function markRead(actor: Actor, id: number | "all"): Promise<void> {
  await withActor(actor, (tx) =>
    id === "all"
      ? tx.$executeRaw`UPDATE notifications SET read_at = now() WHERE recipient_user_id = ${actor.userId} AND read_at IS NULL`
      : tx.$executeRaw`UPDATE notifications SET read_at = now() WHERE id = ${id} AND read_at IS NULL`,
  );
}

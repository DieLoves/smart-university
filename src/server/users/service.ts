import "server-only";
import { prisma, withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
import { setUserStatus } from "@/server/auth/service";
import type { ActivateInput } from "./schemas";

const notFound = () => Object.assign(new Error("user not found"), { code: "P2025" });

/**
 * Активация ждущей учётной записи: привязать карточку и сделать запись активной — одной транзакцией.
 * Студенту карточку находим по номеру студбилета, преподавателю — по выбору из списка карточек без
 * учётной записи (e-mail при регистрации и в карточке могут не совпасть, номера у преподавателя нет).
 * Нет такой карточки, она занята другой записью или номер не указан — ошибка под полем, ничего не записано.
 * Кто вправе менять статус и привязывать карточку, решает БД (users guard, 0009).
 */
export async function activateUser(actor: Actor, { userId, cardNo, teacherId }: ActivateInput): Promise<void> {
  await withActor(actor, async (tx) => {
    const [user] = await tx.$queryRaw<{ id: number; status: string; role: string }[]>`
      SELECT u.id, u.status, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ${userId} FOR UPDATE OF u`;
    if (!user) throw notFound();
    if (user.status !== "pending") {
      throw new FieldRuleError("userId", "Учётная запись уже не ждёт активации — обновите страницу");
    }

    if (user.role === "student") {
      const number = cardNo ?? "";
      if (!number) throw new FieldRuleError("cardNo", "Укажите номер студенческого билета");
      const card = await tx.student.findUnique({ where: { cardNo: number }, select: { id: true, userId: true } });
      if (!card) throw new FieldRuleError("cardNo", "Студента с таким номером билета нет");
      if (card.userId !== null) throw new FieldRuleError("cardNo", "Эта карточка уже привязана к другой учётной записи");
      const linked = await tx.student.updateMany({ where: { id: card.id, userId: null }, data: { userId } });
      if (linked.count !== 1) throw new FieldRuleError("cardNo", "Эта карточка уже привязана к другой учётной записи");
    } else if (user.role === "teacher") {
      if (!teacherId) throw new FieldRuleError("teacherId", "Выберите карточку преподавателя");
      const card = await tx.teacher.findUnique({ where: { id: teacherId }, select: { userId: true } });
      if (!card) throw new FieldRuleError("teacherId", "Карточки преподавателя нет — обновите страницу");
      if (card.userId !== null) throw new FieldRuleError("teacherId", "Эта карточка уже привязана к другой учётной записи");
      const linked = await tx.teacher.updateMany({ where: { id: teacherId, userId: null }, data: { userId } });
      if (linked.count !== 1) throw new FieldRuleError("teacherId", "Эта карточка уже привязана к другой учётной записи");
    } else {
      throw new FieldRuleError("userId", "Администратора активировать не нужно");
    }

    await tx.user.update({ where: { id: userId }, data: { status: "active", pendingCardNo: null } });
  });
}

/** Блокировка гасит сессии пользователя (внутри setUserStatus); себя администратор заблокировать не может (БД, 0016). */
export async function setStatus(actor: Actor, { userId, status }: { userId: number; status: "active" | "blocked" }) {
  // Ждущую запись «разблокировать» нельзя: активация без привязки карточки оставила бы её без студента или преподавателя.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true } });
  if (!user) throw notFound();
  if (user.status === "pending") {
    throw new FieldRuleError("userId", "Ждущую учётную запись нужно активировать с привязкой карточки");
  }
  await setUserStatus(actor, userId, status);
}

/**
 * Удаление учётной записи (0020, sp_delete_user). Карточка студента или преподавателя остаётся — без
 * учётной записи; студента целиком удаляют в его карточке. Себя, а также автора оценок и тестов
 * удалить нельзя — это решает БД и отвечает текстом SU_FORBIDDEN.
 */
export async function deleteUser(actor: Actor, userId: number): Promise<void> {
  await withActor(actor, (tx) => tx.$executeRaw`CALL sp_delete_user(${userId})`);
}

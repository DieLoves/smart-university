import "server-only";
import { withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
import type { LessonTopicInput, SaveCellInput } from "./schemas";

/*
 * Правило комментария ячейки: он один на ячейку и хранится там, где есть «главная» отметка.
 *   есть оценка → комментарий лежит в grades.comment, а в attendance.comment пусто;
 *   оценки нет, есть посещаемость → комментарий в attendance.comment;
 *   нет ни того, ни другого → комментарию некуда лечь, он не сохраняется.
 * Если оценку сняли, комментарий переезжает на отметку посещаемости (и наоборот).
 */

/**
 * Сохраняет ячейку журнала (занятие × студент): посещаемость и текущую оценку в одной транзакции.
 * Права (преподаватель курса, студент записан) проверяют триггеры БД; сервис отвечает только за то,
 * что занятие действительно принадлежит курсу, и не пишет ничего, если ячейка не изменилась
 * (иначе в историю и аудит попадали бы пустые правки).
 */
export async function saveCell(actor: Actor, input: SaveCellInput): Promise<void> {
  const { courseId, lessonId, studentId } = input;
  const comment = input.comment?.trim() || null;
  const wantStatus = input.attendance === "none" ? null : input.attendance;
  const wantGrade = input.grade;
  const gradeComment = wantGrade !== null ? comment : null;
  const attendanceComment = wantGrade === null && wantStatus !== null ? comment : null;

  await withActor(actor, async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId }, select: { courseId: true } });
    if (!lesson || lesson.courseId !== courseId) {
      throw new FieldRuleError("lessonId", "Занятие не относится к этому курсу");
    }

    const [mark, grade] = await Promise.all([
      tx.attendance.findUnique({ where: { lessonId_studentId: { lessonId, studentId } } }),
      tx.grade.findFirst({ where: { lessonId, studentId, kind: "current" } }),
    ]);

    // Посещаемость.
    if (wantStatus === null) {
      if (mark) await tx.attendance.delete({ where: { id: mark.id } });
    } else if (!mark) {
      await tx.attendance.create({ data: { lessonId, studentId, status: wantStatus, comment: attendanceComment } });
    } else if (mark.status !== wantStatus || mark.comment !== attendanceComment) {
      await tx.attendance.update({ where: { id: mark.id }, data: { status: wantStatus, comment: attendanceComment } });
    }

    // Текущая оценка за занятие (одна на ячейку: grades_lesson_current_unique).
    if (wantGrade === null) {
      if (grade) await tx.grade.delete({ where: { id: grade.id } });
    } else if (!grade) {
      await tx.grade.create({
        data: { courseId, studentId, lessonId, kind: "current", value: wantGrade, comment: gradeComment, createdBy: actor.userId },
      });
    } else if (grade.value !== wantGrade || grade.comment !== gradeComment) {
      await tx.grade.update({ where: { id: grade.id }, data: { value: wantGrade, comment: gradeComment } });
    }
  });
}

/**
 * Тема занятия; права (преподаватель курса или админ, меняется только topic) проверяет
 * trg_schedule_write_guard. Занятия нет (удалили, пока журнал был открыт) → понятная ошибка формы.
 */
export async function setLessonTopic(actor: Actor, input: LessonTopicInput): Promise<void> {
  await withActor(actor, async (tx) => {
    const { count } = await tx.lesson.updateMany({ where: { id: input.lessonId }, data: { topic: input.topic ?? null } });
    if (count === 0) throw new FieldRuleError("lessonId", "Занятие не найдено");
  });
}

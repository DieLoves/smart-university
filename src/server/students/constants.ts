/** Статусы студента (CHECK students_status_check в БД) и их подписи для интерфейса. */
export const STUDENT_STATUSES = {
  studying: "Учится",
  academic_leave: "Академ. отпуск",
  expelled: "Отчислен",
  graduated: "Выпускник",
} as const;

export type StudentStatus = keyof typeof STUDENT_STATUSES;

export const isStudentStatus = (v: string | undefined): v is StudentStatus =>
  v !== undefined && Object.hasOwn(STUDENT_STATUSES, v);

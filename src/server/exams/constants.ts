/*
 * Значения тестов и экзаменов и их подписи. Отдельно от schemas.ts (zod) и queries.ts (server-only),
 * чтобы их могли импортировать клиентские компоненты конструктора.
 */

/** Совпадает с CHECK exams.kind. */
export const EXAM_KINDS = ["test", "exam"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const EXAM_KIND_LABELS: Record<ExamKind, string> = {
  test: "Тест",
  exam: "Экзамен",
};

/** Совпадает с CHECK questions.type: один верный ответ или несколько. */
export const QUESTION_TYPES = ["single", "multiple"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: "Один верный ответ",
  multiple: "Несколько верных ответов",
};

/** Состояние теста для преподавателя: черновик или опубликован (виден студентам). */
export type ExamStatus = "draft" | "published";

export const EXAM_STATUS_LABELS: Record<ExamStatus, string> = {
  draft: "Черновик",
  published: "Опубликован",
};

/** Статус попытки (exam_results.status). */
export type AttemptStatus = "in_progress" | "finished" | "expired";

export const ATTEMPT_STATUS_LABELS: Record<AttemptStatus, string> = {
  in_progress: "Идёт",
  finished: "Завершена",
  expired: "Время вышло",
};

/** Ограничения формы конструктора: в схеме и в подсказках интерфейса одни и те же числа. */
export const EXAM_LIMITS = {
  durationMin: { min: 1, max: 300 },
  passPercent: { min: 1, max: 100 },
  maxAttempts: { min: 1, max: 10 },
  answers: { min: 2, max: 8 },
  points: { min: 1, max: 100 },
} as const;

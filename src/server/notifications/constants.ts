/** Кому рассылает администратор. Преподаватель пишет только группе (своей). Без зависимостей: нужен и форме в браузере. */
export const AUDIENCES = {
  students: "Все студенты",
  teachers: "Все преподаватели",
  all: "Все пользователи",
  group: "Студенты группы",
  user: "Один пользователь (по e-mail)",
} as const;

export type Audience = keyof typeof AUDIENCES;

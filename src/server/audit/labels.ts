/*
 * Русские подписи для журнала действий. Чистые данные и функции без доступа к БД: их безопасно
 * импортировать и из страницы, и из тестов.
 */

/** Таблицы, на которых висит триггер audit_row() (миграции 0002 и 0012). */
export const AUDIT_TABLES: Record<string, string> = {
  users: "Пользователи",
  students: "Студенты",
  teachers: "Преподаватели",
  grades: "Оценки",
  attendance: "Посещаемость",
  schedule: "Расписание",
  teacher_subjects: "Назначения преподавателей",
  enrollments: "Зачисления студентов",
};

export const AUDIT_OPERATIONS = { INSERT: "Добавление", UPDATE: "Изменение", DELETE: "Удаление" } as const;
export type AuditOperation = keyof typeof AUDIT_OPERATIONS;

export const isAuditTable = (v: string | undefined): v is string => v !== undefined && Object.hasOwn(AUDIT_TABLES, v);
export const isAuditOperation = (v: string | undefined): v is AuditOperation =>
  v !== undefined && Object.hasOwn(AUDIT_OPERATIONS, v);

export const tableLabel = (name: string) => AUDIT_TABLES[name] ?? name;

/** Причины неудачного входа (login_history.reason). */
export const LOGIN_REASONS: Record<string, string> = {
  invalid: "Неверный e-mail или пароль",
  pending: "Учётная запись ждёт активации",
  blocked: "Учётная запись заблокирована",
};

/** Подписи колонок; неизвестная колонка показывается под своим именем. */
const FIELD_LABELS: Record<string, string> = {
  id: "Номер записи",
  user_id: "Пользователь",
  email: "E-mail",
  display_name: "Имя",
  role_id: "Роль",
  status: "Статус",
  pending_card_no: "Номер билета при регистрации",
  last_name: "Фамилия",
  first_name: "Имя",
  middle_name: "Отчество",
  birth_date: "Дата рождения",
  phone: "Телефон",
  card_no: "№ студбилета",
  group_id: "Группа",
  admission_year: "Год поступления",
  archived_at: "Дата архивации",
  student_id: "Студент",
  teacher_id: "Преподаватель",
  subject_id: "Предмет",
  period_id: "Период",
  classroom_id: "Аудитория",
  course_id: "Курс (назначение)",
  lesson_id: "Занятие",
  kind: "Вид оценки",
  value: "Значение",
  comment: "Комментарий",
  exam_result_id: "Результат экзамена",
  created_by: "Кем создано",
  hours: "Часы",
  enrolled_at: "Дата зачисления",
  created_at: "Создано",
  updated_at: "Изменено",
};

export const fieldLabel = (key: string) => FIELD_LABELS[key] ?? key;

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Значение колонки для человека: пусто → «—», да/нет, дата со временем. Форматтер дат приходит снаружи. */
export function formatAuditValue(value: unknown, formatDateTime: (d: Date) => string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (typeof value === "string" && ISO_DATETIME.test(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return formatDateTime(d);
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Коды в значениях колонок → по-русски (ключ «таблица.колонка»). */
const VALUE_LABELS: Record<string, Record<string, string>> = {
  "attendance.status": { present: "был", absent: "не был", late: "опоздал", excused: "уважительная причина" },
  "grades.kind": { current: "текущая", control: "рубежный контроль", final: "итоговая" },
  "users.status": { pending: "ждёт активации", active: "активна", blocked: "заблокирована" },
  "students.status": { studying: "учится", academic_leave: "академический отпуск", expelled: "отчислен", graduated: "выпускник" },
  "enrollments.status": { active: "учится", dropped: "отчислен с курса", archived: "в архиве" },
};

/** Значение колонки для человека с учётом таблицы: коды статусов переводятся, остальное — formatAuditValue. */
export function auditValue(table: string, field: string, value: unknown, formatDateTime: (d: Date) => string): string {
  const labels = VALUE_LABELS[`${table}.${field}`];
  if (labels && typeof value === "string" && Object.hasOwn(labels, value)) return labels[value];
  return formatAuditValue(value, formatDateTime);
}

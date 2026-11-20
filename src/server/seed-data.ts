/** Static reference data of the demo seed (prisma/seed.ts): faculties, specialties, subjects, rooms. */

export const FACULTIES = [
  { code: "FIT", name: "Факультет информационных технологий" },
  { code: "FEM", name: "Факультет экономики и менеджмента" },
  { code: "FIL", name: "Факультет иностранных языков" },
  { code: "FEN", name: "Факультет естественных наук" },
  { code: "FPR", name: "Юридический факультет" },
] as const;

/** facultyCode points into FACULTIES. */
export const SPECIALTIES = [
  { facultyCode: "FIT", code: "09.03.01", name: "Информатика и вычислительная техника" },
  { facultyCode: "FIT", code: "09.03.04", name: "Программная инженерия" },
  { facultyCode: "FEM", code: "38.03.01", name: "Экономика" },
  { facultyCode: "FEM", code: "38.03.02", name: "Менеджмент" },
  { facultyCode: "FIL", code: "45.03.02", name: "Лингвистика" },
  { facultyCode: "FIL", code: "45.03.01", name: "Филология" },
  { facultyCode: "FEN", code: "03.03.02", name: "Физика" },
  { facultyCode: "FEN", code: "04.03.01", name: "Химия" },
  { facultyCode: "FPR", code: "40.03.01", name: "Юриспруденция" },
  { facultyCode: "FPR", code: "40.05.01", name: "Правовое обеспечение национальной безопасности" },
] as const;

export const SUBJECTS = [
  { code: "MATH", name: "Высшая математика", credits: 6, hours: 108 },
  { code: "PROG", name: "Программирование", credits: 5, hours: 90 },
  { code: "DBMS", name: "Базы данных", credits: 5, hours: 90 },
  { code: "ALGO", name: "Алгоритмы и структуры данных", credits: 5, hours: 90 },
  { code: "ECON", name: "Экономическая теория", credits: 4, hours: 72 },
  { code: "MNGT", name: "Основы менеджмента", credits: 3, hours: 54 },
  { code: "ENGL", name: "Английский язык", credits: 3, hours: 72 },
  { code: "PHYS", name: "Физика", credits: 5, hours: 90 },
  { code: "CHEM", name: "Общая химия", credits: 4, hours: 72 },
  { code: "LAW", name: "Теория государства и права", credits: 4, hours: 72 },
  { code: "PHIL", name: "Философия", credits: 3, hours: 54 },
  { code: "HIST", name: "История", credits: 3, hours: 54 },
] as const;

export const CLASSROOMS = [
  { name: "А-101", building: "Корпус А", capacity: 30 },
  { name: "А-102", building: "Корпус А", capacity: 30 },
  { name: "А-201", building: "Корпус А", capacity: 40 },
  { name: "А-202", building: "Корпус А", capacity: 40 },
  { name: "А-305", building: "Корпус А", capacity: 60 },
  { name: "Б-101", building: "Корпус Б", capacity: 25 },
  { name: "Б-102", building: "Корпус Б", capacity: 25 },
  { name: "Б-210", building: "Корпус Б", capacity: 35 },
  { name: "Б-211", building: "Корпус Б", capacity: 35 },
  { name: "В-001", building: "Корпус В", capacity: 90 },
  { name: "В-110", building: "Корпус В", capacity: 28 },
  { name: "В-215", building: "Корпус В", capacity: 28 },
] as const;

export const DEPARTMENTS = [
  "Кафедра информатики",
  "Кафедра математики",
  "Кафедра экономики",
  "Кафедра иностранных языков",
  "Кафедра физики и химии",
  "Кафедра права",
] as const;

export const POSITIONS = ["ассистент", "старший преподаватель", "доцент", "профессор"] as const;

/** Pair grid (local time, Asia/Almaty): [start, end] of five pairs a day. */
export const PAIRS = [
  ["09:00", "10:30"],
  ["10:40", "12:10"],
  ["12:50", "14:20"],
  ["14:30", "16:00"],
  ["16:10", "17:40"],
] as const;

/** Offset of Asia/Almaty (no DST since 2024). Matches settings.timezone from migration 0004. */
export const TZ_OFFSET = "+05:00";

export const PERIOD = { yearStart: 2026, term: "fall", startsOn: "2026-09-01", endsOn: "2026-12-31" } as const;

export const LESSON_TOPICS = [
  "Введение и постановка задач",
  "Основные понятия",
  "Практическое занятие",
  "Разбор примеров",
  "Семинар",
  "Лабораторная работа",
  "Контрольный опрос",
  "Обобщение материала",
] as const;

/** Questions for the demo tests: [text, type, points, [[answer, isCorrect], …]]. */
export type QuestionSpec = [string, "single" | "multiple", number, [string, boolean][]];

export const QUESTION_BANKS: QuestionSpec[][] = [
  [
    ["Какой оператор SQL выбирает строки из таблицы?", "single", 1, [["SELECT", true], ["INSERT", false], ["DROP", false], ["GRANT", false]]],
    ["Какие из перечисленных — ограничения целостности?", "multiple", 2, [["PRIMARY KEY", true], ["FOREIGN KEY", true], ["ORDER BY", false], ["CHECK", true]]],
    ["Что делает ROLLBACK?", "single", 1, [["Отменяет транзакцию", true], ["Фиксирует транзакцию", false], ["Создаёт индекс", false]]],
    ["Что ускоряет поиск по столбцу?", "single", 1, [["Индекс", true], ["Комментарий", false], ["Представление", false]]],
  ],
  [
    ["Чему равна производная от x²?", "single", 1, [["2x", true], ["x", false], ["x²", false], ["2", false]]],
    ["Какие числа простые?", "multiple", 2, [["2", true], ["7", true], ["9", false], ["15", false]]],
    ["Сколько будет 12 × 12?", "single", 1, [["144", true], ["124", false], ["122", false]]],
    ["Предел 1/x при x → ∞ равен", "single", 1, [["0", true], ["1", false], ["∞", false]]],
  ],
  [
    ["Какая сложность у бинарного поиска?", "single", 1, [["O(log n)", true], ["O(n)", false], ["O(n²)", false]]],
    ["Какие структуры данных работают по принципу LIFO или FIFO?", "multiple", 2, [["Стек", true], ["Очередь", true], ["Хеш-таблица", false], ["Дерево", false]]],
    ["Какая сортировка в среднем самая быстрая из перечисленных?", "single", 1, [["Быстрая сортировка", true], ["Пузырьковая", false], ["Вставками", false]]],
    ["Что такое рекурсия?", "single", 1, [["Функция вызывает сама себя", true], ["Цикл for", false], ["Тип данных", false]]],
  ],
];

/** The eight demo groups: specialty (by code), name prefix and the year of admission. */
export const GROUP_PLAN = [
  { specialtyCode: "09.03.01", abbr: "ИВТ", admissionYear: 2026 },
  { specialtyCode: "09.03.04", abbr: "ПИ", admissionYear: 2026 },
  { specialtyCode: "38.03.01", abbr: "ЭК", admissionYear: 2025 },
  { specialtyCode: "38.03.02", abbr: "МН", admissionYear: 2025 },
  { specialtyCode: "45.03.02", abbr: "ЛИН", admissionYear: 2024 },
  { specialtyCode: "45.03.01", abbr: "ФИЛ", admissionYear: 2024 },
  { specialtyCode: "03.03.02", abbr: "ФЗ", admissionYear: 2023 },
  { specialtyCode: "40.03.01", abbr: "ЮР", admissionYear: 2023 },
] as const;

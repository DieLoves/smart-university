import "server-only";
import { prisma } from "@/server/db";
import { byRu } from "@/lib/sort";
import { periodLabel } from "@/lib/periods";
import type { AttemptStatus, ExamKind, ExamStatus, QuestionType } from "./constants";

const fullName = (s: { lastName: string; firstName: string; middleName: string | null }) =>
  [s.lastName, s.firstName, s.middleName].filter(Boolean).join(" ");

export type MyExam = {
  examId: number;
  courseId: number;
  subject: string;
  groupName: string;
  kind: ExamKind;
  title: string;
  status: ExamStatus;
  opensAt: Date | null;
  closesAt: Date | null;
  questions: number;
  /** Завершённые попытки (завершена или время вышло), как в v_exam_results_summary. */
  attempts: number;
  avgScore: number | null;
};

/** Тесты и экзамены курсов преподавателя, новые первыми. */
export async function listMyExams(teacherUserId: number): Promise<MyExam[]> {
  const rows = await prisma.$queryRaw<
    {
      exam_id: number;
      course_id: number;
      subject: string;
      group_name: string;
      kind: ExamKind;
      title: string;
      published_at: Date | null;
      opens_at: Date | null;
      closes_at: Date | null;
      questions: number;
      attempts: number;
      avg_score: number | null;
    }[]
  >`
    SELECT x.id AS exam_id, x.course_id, sj.name AS subject, g.name AS group_name, x.kind, x.title,
           x.published_at, x.opens_at, x.closes_at,
           (SELECT count(*)::int FROM questions q WHERE q.exam_id = x.id) AS questions,
           v.attempts_count::int AS attempts,
           v.avg_score::float8 AS avg_score
      FROM exams x
      JOIN teacher_subjects ts ON ts.id = x.course_id
      JOIN teachers t ON t.id = ts.teacher_id
      JOIN subjects sj ON sj.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
      JOIN v_exam_results_summary v ON v.exam_id = x.id
     WHERE t.user_id = ${teacherUserId}
     ORDER BY x.created_at DESC, x.id DESC`;
  return rows.map((r) => ({
    examId: r.exam_id,
    courseId: r.course_id,
    subject: r.subject,
    groupName: r.group_name,
    kind: r.kind,
    title: r.title,
    status: r.published_at ? "published" : "draft",
    opensAt: r.opens_at,
    closesAt: r.closes_at,
    questions: r.questions,
    attempts: r.attempts,
    avgScore: r.avg_score,
  }));
}

export type ExamForEdit = {
  examId: number;
  courseId: number;
  subject: string;
  groupName: string;
  kind: ExamKind;
  title: string;
  description: string | null;
  opensAt: Date | null;
  closesAt: Date | null;
  durationMin: number;
  maxAttempts: number | null;
  passPercent: number;
  status: ExamStatus;
  /** Есть хотя бы одна попытка (в том числе незавершённая): вопросы и параметры оценки заморожены. */
  hasAttempts: boolean;
  questions: {
    questionId: number;
    text: string;
    type: QuestionType;
    points: number;
    position: number;
    answers: { answerId: number; text: string; isCorrect: boolean; position: number }[];
  }[];
};

/** Тест со всеми вопросами и ответами для конструктора; чужой или несуществующий → null. */
export async function getExamForEdit(teacherUserId: number, examId: number): Promise<ExamForEdit | null> {
  const exam = await prisma.exam.findFirst({
    where: { id: examId, course: { teacher: { userId: teacherUserId } } },
    include: {
      course: { select: { subject: { select: { name: true } }, group: { select: { name: true } } } },
      questions: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
        include: { answers: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
      },
    },
  });
  if (!exam) return null;
  const attempts = await prisma.examResult.count({ where: { examId } });
  return {
    examId: exam.id,
    courseId: exam.courseId,
    subject: exam.course.subject.name,
    groupName: exam.course.group.name,
    kind: exam.kind as ExamKind,
    title: exam.title,
    description: exam.description,
    opensAt: exam.opensAt,
    closesAt: exam.closesAt,
    durationMin: exam.durationMin,
    maxAttempts: exam.maxAttempts,
    passPercent: exam.passPercent,
    status: exam.publishedAt ? "published" : "draft",
    hasAttempts: attempts > 0,
    questions: exam.questions.map((q) => ({
      questionId: q.id,
      text: q.text,
      type: q.type as QuestionType,
      points: q.points,
      position: q.position,
      answers: q.answers.map((a) => ({ answerId: a.id, text: a.text, isCorrect: a.isCorrect, position: a.position })),
    })),
  };
}

export type ExamResultRow = {
  studentId: number;
  fullName: string;
  cardNo: string;
  /** Все попытки, включая идущую. */
  attempts: number;
  /** Лучший процент среди завершённых попыток; null — завершённых нет. */
  bestScore: number | null;
  /** Сдал хотя бы одной завершённой попыткой; null — завершённых попыток нет. */
  passed: boolean | null;
  /** Статус последней попытки; null — попыток нет. */
  lastStatus: AttemptStatus | null;
};

export type ExamResults = {
  exam: { examId: number; title: string; kind: ExamKind; passPercent: number; courseId: number };
  /** Сводка из v_exam_results_summary: студентов с попытками, попыток, средний балл, доля сдавших. */
  summary: { studentsCount: number; attemptsCount: number; avgScore: number | null; passRate: number | null };
  rows: ExamResultRow[];
};

/**
 * Результаты по студентам курса: все с активной записью плюс те, кто выбыл, но уже пытался.
 * Чужой или несуществующий тест → null.
 */
export async function getExamResults(teacherUserId: number, examId: number): Promise<ExamResults | null> {
  const exam = await prisma.exam.findFirst({
    where: { id: examId, course: { teacher: { userId: teacherUserId } } },
    select: { id: true, title: true, kind: true, passPercent: true, courseId: true },
  });
  if (!exam) return null;

  const [summary, rows] = await Promise.all([
    prisma.$queryRaw<{ students_count: number; attempts_count: number; avg_score: number | null; pass_rate: number | null }[]>`
      SELECT students_count::int, attempts_count::int, avg_score::float8, pass_rate::float8
        FROM v_exam_results_summary WHERE exam_id = ${examId}`,
    prisma.$queryRaw<
      {
        student_id: number;
        last_name: string;
        first_name: string;
        middle_name: string | null;
        card_no: string;
        attempts: number;
        best_score: number | null;
        passed: boolean | null;
        last_status: AttemptStatus | null;
      }[]
    >`
      SELECT st.id AS student_id, st.last_name, st.first_name, st.middle_name, st.card_no,
             (SELECT count(*)::int FROM exam_results r WHERE r.exam_id = ${examId} AND r.student_id = st.id) AS attempts,
             (SELECT max(r.score_percent)::float8 FROM exam_results r
               WHERE r.exam_id = ${examId} AND r.student_id = st.id AND r.status IN ('finished', 'expired')) AS best_score,
             (SELECT bool_or(r.passed) FROM exam_results r
               WHERE r.exam_id = ${examId} AND r.student_id = st.id AND r.status IN ('finished', 'expired')) AS passed,
             (SELECT r.status FROM exam_results r
               WHERE r.exam_id = ${examId} AND r.student_id = st.id ORDER BY r.attempt_no DESC LIMIT 1) AS last_status
        FROM students st
       WHERE st.id IN (SELECT e.student_id FROM enrollments e WHERE e.course_id = ${exam.courseId} AND e.status = 'active')
          OR st.id IN (SELECT r.student_id FROM exam_results r WHERE r.exam_id = ${examId})`,
  ]);

  const s = summary[0];
  return {
    exam: { examId: exam.id, title: exam.title, kind: exam.kind as ExamKind, passPercent: exam.passPercent, courseId: exam.courseId },
    summary: {
      studentsCount: s?.students_count ?? 0,
      attemptsCount: s?.attempts_count ?? 0,
      avgScore: s?.avg_score ?? null,
      passRate: s?.pass_rate ?? null,
    },
    rows: rows
      .map((r) => ({
        studentId: r.student_id,
        fullName: fullName({ lastName: r.last_name, firstName: r.first_name, middleName: r.middle_name }),
        cardNo: r.card_no,
        attempts: r.attempts,
        bestScore: r.best_score,
        passed: r.passed,
        lastStatus: r.last_status,
      }))
      .sort((a, b) => byRu(a.fullName, b.fullName)),
  };
}

export type CopyTarget = { courseId: number; label: string };

/**
 * Куда можно скопировать тест (0019): курсы того же преподавателя, кроме курса теста. Сначала тот же
 * семестр, в нём — та же дисциплина; дальше семестры от новых к старым. Чужой или несуществующий тест → null.
 */
export async function listCopyTargets(teacherUserId: number, examId: number): Promise<CopyTarget[] | null> {
  const rows = await prisma.$queryRaw<{ course_id: number; subject: string; group_name: string; year_start: number; term: string }[]>`
    SELECT ts.id AS course_id, sb.name AS subject, g.name AS group_name, p.year_start, p.term
      FROM exams e
      JOIN teacher_subjects src ON src.id = e.course_id
      JOIN teachers t ON t.id = src.teacher_id AND t.user_id = ${teacherUserId}
      JOIN teacher_subjects ts ON ts.teacher_id = t.id AND ts.id <> src.id
      JOIN subjects sb ON sb.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE e.id = ${examId}
     ORDER BY ts.period_id = src.period_id DESC, ts.subject_id = src.subject_id DESC,
              p.starts_on DESC, sb.name, g.name`;
  if (rows.length === 0) {
    const own = await prisma.exam.count({ where: { id: examId, course: { teacher: { userId: teacherUserId } } } });
    if (own === 0) return null;
  }
  return rows.map((r) => ({ courseId: r.course_id, label: `${r.subject} · ${r.group_name} · ${periodLabel(r.year_start, r.term)}` }));
}

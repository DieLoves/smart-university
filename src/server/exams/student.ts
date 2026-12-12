import "server-only";
import { prisma, withActor, type Actor } from "@/server/db";
import type { AttemptStatus, ExamKind, QuestionType } from "./constants";
import type { SaveAnswerInput } from "./schemas";

/*
 * Сторона студента: список тестов, попытка, ответы, завершение, история.
 * Все правила движка — в БД (0005_exams, 0009): sp_start_exam (публикация, окно, запись на курс,
 * лимит попыток, продолжение незавершённой попытки, дедлайн), trg_exam_answer_guard (своя попытка,
 * открыта и до дедлайна, иначе SU_EXAM_CLOSED), sp_finish_attempt (только своя попытка; подсчёт,
 * finished/expired, итоговая оценка экзамена). Здесь — только вызовы и чтение.
 *
 * Студент определяется по учётной записи (students.user_id), id из формы — только тест или попытка,
 * и чужое отклоняет БД.
 */

/** Карточка студента по учётной записи: нет карточки → null. */
async function studentOf(userId: number) {
  return prisma.student.findUnique({ where: { userId }, select: { id: true, archivedAt: true } });
}

/**
 * Брошенные попытки после дедлайна закрываются лениво, без cron: перед показом списков и результатов.
 * Процедура БД работает без актора (оценка экзамена пишется от имени движка).
 */
async function closeExpiredAttempts(): Promise<void> {
  await prisma.$queryRaw`SELECT fn_close_expired_attempts()`;
}

// ---------------------------------------------------------------- список тестов

export type StudentExam = {
  examId: number;
  courseId: number;
  subject: string;
  kind: ExamKind;
  title: string;
  description: string | null;
  opensAt: Date | null;
  closesAt: Date | null;
  durationMin: number;
  /** null — без лимита. */
  maxAttempts: number | null;
  /** Все попытки, включая идущую (так их считает sp_start_exam). */
  attemptsUsed: number;
  /** Лучший процент среди завершённых попыток; null — завершённых нет. */
  bestScore: number | null;
  /** Сдал хотя бы одной завершённой попыткой; null — завершённых нет. */
  passed: boolean | null;
  /** Сейчас можно начать новую попытку или продолжить идущую. */
  canStart: boolean;
  /** Идущая попытка (продолжить); null — нет. */
  inProgressResultId: number | null;
};

export type MyExams = {
  /** Окно открыто и есть попытка: начать или продолжить. */
  available: StudentExam[];
  /** Окно ещё не открылось. */
  upcoming: StudentExam[];
  /** Окно закрыто или попытки закончились. */
  done: StudentExam[];
};

/**
 * Опубликованные тесты курсов студента (активная запись на курс) и тесты, по которым у него уже
 * есть попытки. Нет карточки студента или она в архиве → null.
 */
export async function listMyExams(studentUserId: number): Promise<MyExams | null> {
  const student = await studentOf(studentUserId);
  if (!student || student.archivedAt) return null;
  await closeExpiredAttempts();

  const rows = await prisma.$queryRaw<
    {
      exam_id: number;
      course_id: number;
      subject: string;
      kind: ExamKind;
      title: string;
      description: string | null;
      opens_at: Date | null;
      closes_at: Date | null;
      duration_min: number;
      max_attempts: number | null;
      attempts_used: number;
      best_score: number | null;
      passed: boolean | null;
      in_progress_id: number | null;
      upcoming: boolean;
      can_start: boolean;
    }[]
  >`
    WITH mine AS (
      SELECT x.*, sj.name AS subject,
             EXISTS (SELECT 1 FROM enrollments en
                      WHERE en.student_id = ${student.id} AND en.course_id = x.course_id AND en.status = 'active') AS enrolled,
             (x.opens_at IS NULL OR x.opens_at <= now()) AND (x.closes_at IS NULL OR now() < x.closes_at) AS is_open,
             a.attempts_used, a.best_score, a.passed, a.in_progress_id
        FROM exams x
        JOIN teacher_subjects ts ON ts.id = x.course_id
        JOIN subjects sj ON sj.id = ts.subject_id
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS attempts_used,
                 (max(r.score_percent) FILTER (WHERE r.status IN ('finished', 'expired')))::float8 AS best_score,
                 bool_or(r.passed) FILTER (WHERE r.status IN ('finished', 'expired')) AS passed,
                 max(r.id) FILTER (WHERE r.status = 'in_progress') AS in_progress_id
            FROM exam_results r
           WHERE r.exam_id = x.id AND r.student_id = ${student.id}
        ) a
       WHERE x.published_at IS NOT NULL AND x.published_at <= now()
    )
    SELECT id AS exam_id, course_id, subject, kind, title, description, opens_at, closes_at, duration_min,
           max_attempts, attempts_used, best_score, passed, in_progress_id,
           enrolled AND opens_at IS NOT NULL AND opens_at > now() AS upcoming,
           enrolled AND is_open AND (in_progress_id IS NOT NULL OR max_attempts IS NULL OR attempts_used < max_attempts) AS can_start
      FROM mine
     WHERE enrolled OR attempts_used > 0
     ORDER BY closes_at NULLS LAST, opens_at NULLS FIRST, title, id`;

  const result: MyExams = { available: [], upcoming: [], done: [] };
  for (const r of rows) {
    const exam: StudentExam = {
      examId: r.exam_id,
      courseId: r.course_id,
      subject: r.subject,
      kind: r.kind,
      title: r.title,
      description: r.description,
      opensAt: r.opens_at,
      closesAt: r.closes_at,
      durationMin: r.duration_min,
      maxAttempts: r.max_attempts,
      attemptsUsed: r.attempts_used,
      bestScore: r.best_score,
      passed: r.passed,
      canStart: r.can_start,
      inProgressResultId: r.in_progress_id,
    };
    (r.can_start ? result.available : r.upcoming ? result.upcoming : result.done).push(exam);
  }
  return result;
}

// ---------------------------------------------------------------- попытка

export type AttemptQuestion = {
  questionId: number;
  text: string;
  type: QuestionType;
  points: number;
  /** Без признака верности: ключ теста студенту не отправляется. */
  answers: { answerId: number; text: string }[];
  /**
   * Сколько баллов вопрос принёс (v_attempt_question_scores, частичные баллы — 0018); только у закрытой
   * попытки, пока попытка идёт — null.
   */
  earned: number | null;
};

export type Attempt = {
  resultId: number;
  examId: number;
  courseId: number;
  title: string;
  kind: ExamKind;
  subject: string;
  passPercent: number;
  attemptNo: number;
  status: AttemptStatus;
  startedAt: Date;
  deadlineAt: Date;
  finishedAt: Date | null;
  /** Сколько осталось до дедлайна по часам БД (мс, не меньше 0): таймер не зависит от часов браузера. */
  remainingMs: number;
  scorePercent: number | null;
  passed: boolean | null;
  questions: AttemptQuestion[];
  /** Выбранные варианты по вопросам: { questionId: [answerId, …] }; вопросы без ответа не входят. */
  selected: Record<number, number[]>;
};

/** Статус попытки и остаток времени по часам БД; только своя попытка (иначе пусто). */
function clockRow(studentUserId: number, resultId: number) {
  return prisma.$queryRaw<{ id: number; status: AttemptStatus; overdue: boolean; remaining_ms: number }[]>`
    SELECT r.id, r.status, r.deadline_at < clock_timestamp() AS overdue,
           GREATEST(0, floor(extract(epoch FROM r.deadline_at - clock_timestamp()) * 1000))::float8 AS remaining_ms
      FROM exam_results r JOIN students s ON s.id = r.student_id
     WHERE r.id = ${resultId} AND s.user_id = ${studentUserId}`;
}

/**
 * Сверка таймера: сколько осталось у идущей попытки по часам БД. open=false — попытка уже не идёт
 * (завершена, время вышло или дедлайн прошёл и её закроет getAttempt). Чужая или несуществующая → null.
 * Только чтение: ничего не закрывает.
 */
export async function getAttemptClock(studentUserId: number, resultId: number): Promise<{ open: boolean; remainingMs: number } | null> {
  const [row] = await clockRow(studentUserId, resultId);
  if (!row) return null;
  const open = row.status === "in_progress" && !row.overdue;
  return { open, remainingMs: open ? row.remaining_ms : 0 };
}

/**
 * Попытка студента для прохождения или просмотра результата. Чужая или несуществующая → null.
 * Идущая попытка после дедлайна сначала закрывается (sp_finish_attempt от имени студента: БД
 * ставит «Время вышло» и считает балл) и возвращается уже закрытой.
 */
export async function getAttempt(studentUserId: number, resultId: number): Promise<Attempt | null> {
  const load = () => clockRow(studentUserId, resultId);

  let [own] = await load();
  if (!own) return null;
  if (own.status === "in_progress" && own.overdue) {
    await finishAttempt({ userId: studentUserId, role: "student" }, resultId);
    [own] = await load();
  }

  const r = await prisma.examResult.findUniqueOrThrow({
    where: { id: resultId },
    include: {
      exam: {
        select: {
          id: true,
          courseId: true,
          title: true,
          kind: true,
          passPercent: true,
          course: { select: { subject: { select: { name: true } } } },
          questions: {
            orderBy: [{ position: "asc" }, { id: "asc" }],
            select: {
              id: true,
              text: true,
              type: true,
              points: true,
              answers: { orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, text: true } },
            },
          },
        },
      },
      answers: { orderBy: { answerId: "asc" }, select: { questionId: true, answerId: true } },
    },
  });

  const selected: Record<number, number[]> = {};
  for (const a of r.answers) (selected[a.questionId] ??= []).push(a.answerId);

  const earned = new Map<number, number>();
  if (r.status !== "in_progress") {
    const rows = await prisma.$queryRaw<{ question_id: number; earned: number }[]>`
      SELECT question_id, earned::float8 AS earned FROM v_attempt_question_scores WHERE result_id = ${r.id}`;
    for (const row of rows) earned.set(row.question_id, row.earned);
  }

  return {
    resultId: r.id,
    examId: r.exam.id,
    courseId: r.exam.courseId,
    title: r.exam.title,
    kind: r.exam.kind as ExamKind,
    subject: r.exam.course.subject.name,
    passPercent: r.exam.passPercent,
    attemptNo: r.attemptNo,
    status: r.status as AttemptStatus,
    startedAt: r.startedAt,
    deadlineAt: r.deadlineAt,
    finishedAt: r.finishedAt,
    remainingMs: r.status === "in_progress" ? own.remaining_ms : 0,
    scorePercent: r.scorePercent === null ? null : Number(r.scorePercent),
    passed: r.passed,
    questions: r.exam.questions.map((q) => ({
      questionId: q.id,
      text: q.text,
      type: q.type as QuestionType,
      points: q.points,
      answers: q.answers.map((a) => ({ answerId: a.id, text: a.text })),
      earned: r.status === "in_progress" ? null : (earned.get(q.id) ?? 0),
    })),
    selected,
  };
}

/** Начинает попытку (или возвращает идущую) — sp_start_exam. Возвращает id попытки. */
export async function startExam(actor: Actor, examId: number): Promise<number> {
  return withActor(actor, async (tx) => {
    const [{ id }] = await tx.$queryRaw<{ id: number }[]>`SELECT sp_start_exam(${examId}::int) AS id`;
    return id;
  });
}

/**
 * Заменяет выбор по вопросу целиком: прежние варианты удаляются, новые записываются (пустой список —
 * ответ снят). Чужая попытка → SU_FORBIDDEN, после дедлайна или завершения → SU_EXAM_CLOSED (триггер).
 */
export async function saveAnswer(actor: Actor, input: SaveAnswerInput): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.examResultAnswer.deleteMany({ where: { resultId: input.resultId, questionId: input.questionId } });
    if (input.answerIds.length === 0) return;
    await tx.examResultAnswer.createMany({
      data: input.answerIds.map((answerId) => ({ resultId: input.resultId, questionId: input.questionId, answerId })),
    });
  });
}

/** Завершает попытку и возвращает процент (sp_finish_attempt; повторный вызов отдаёт тот же балл). */
export async function finishAttempt(actor: Actor, resultId: number): Promise<number> {
  return withActor(actor, async (tx) => {
    const [{ score }] = await tx.$queryRaw<{ score: number }[]>`SELECT sp_finish_attempt(${resultId}::int)::float8 AS score`;
    return score;
  });
}

// ---------------------------------------------------------------- история попыток (F07)

export type MyAttempt = {
  resultId: number;
  examId: number;
  courseId: number;
  title: string;
  kind: ExamKind;
  subject: string;
  attemptNo: number;
  startedAt: Date;
  finishedAt: Date | null;
  status: AttemptStatus;
  scorePercent: number | null;
  passed: boolean | null;
};

/** Все попытки студента, новые первыми. Брошенные после дедлайна сначала закрываются. Нет карточки → null. */
export async function listMyAttempts(studentUserId: number): Promise<MyAttempt[] | null> {
  const student = await studentOf(studentUserId);
  if (!student) return null;
  await closeExpiredAttempts();

  const rows = await prisma.$queryRaw<
    {
      result_id: number;
      exam_id: number;
      course_id: number;
      title: string;
      kind: ExamKind;
      subject: string;
      attempt_no: number;
      started_at: Date;
      finished_at: Date | null;
      status: AttemptStatus;
      score_percent: number | null;
      passed: boolean | null;
    }[]
  >`
    SELECT r.id AS result_id, x.id AS exam_id, x.course_id, x.title, x.kind, sj.name AS subject, r.attempt_no,
           r.started_at, r.finished_at, r.status, r.score_percent::float8 AS score_percent, r.passed
      FROM exam_results r
      JOIN exams x ON x.id = r.exam_id
      JOIN teacher_subjects ts ON ts.id = x.course_id
      JOIN subjects sj ON sj.id = ts.subject_id
     WHERE r.student_id = ${student.id}
     ORDER BY r.started_at DESC, r.id DESC`;

  return rows.map((r) => ({
    resultId: r.result_id,
    examId: r.exam_id,
    courseId: r.course_id,
    title: r.title,
    kind: r.kind,
    subject: r.subject,
    attemptNo: r.attempt_no,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    status: r.status,
    scorePercent: r.score_percent,
    passed: r.passed,
  }));
}

/**
 * Demo seed: a deterministic university (faker ru, seed 42) written as su_owner through the real
 * triggers and procedures — no trigger is disabled. Every write has a realistic actor
 * (set_config('app.user_id')): the administrator for reference data and people, the course teacher
 * for grades, attendance and tests, the student for exam attempts.
 *
 * seedDemo(client) does not own BEGIN/COMMIT: this file's main() wraps it in one transaction;
 * tests/db/seed.test.ts runs it inside BEGIN … ROLLBACK.
 *
 * Usage: bun prisma/seed.ts   (bun run db:seed; bun run db:reset runs it after the migrations)
 */
import { hash } from "@node-rs/argon2";
import { fakerRU as faker } from "@faker-js/faker";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, type PoolClient } from "pg";
import { assertOwnerUrl, assertSchemaOwnedByOwner, loadDotEnv } from "../scripts/db-admin";
import { assertResettable } from "../scripts/prisma-reset";
import {
  CLASSROOMS,
  DEPARTMENTS,
  FACULTIES,
  GROUP_PLAN,
  LESSON_TOPICS,
  PERIOD,
  POSITIONS,
  QUESTION_BANKS,
  SPECIALTIES,
  SUBJECTS,
  TZ_OFFSET,
  type QuestionSpec,
} from "../src/server/seed-data";
import { PAIRS } from "../src/lib/pairs";

/** A pg Client or PoolClient: anything that can run a query. */
export type Db = Pick<PoolClient, "query">;

export const DEMO_PASSWORD = "demo12345";
export const ADMIN_EMAIL = "admin@smartuni.local";
export const ALREADY_SEEDED = "база уже заполнена, используйте bun run db:reset";

const STUDENTS_TOTAL = 60;
const TEACHERS_TOTAL = 12;
const LESSONS_PER_WEEK = 2;

// ------------------------------------------------------------------ shared helpers

/** argon2id (the library default); hashed once and reused for every seeded user. */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function actAs(db: Db, userId: number): Promise<void> {
  await db.query("SELECT set_config('app.user_id', $1, true)", [String(userId)]);
}

/**
 * Multi-row INSERT in chunks; returns the RETURNING rows in insertion order.
 * Triggers still fire for every row.
 */
export async function insertMany<T extends Record<string, unknown> = { id: number }>(
  db: Db,
  table: string,
  columns: string[],
  rows: unknown[][],
  returning = "id",
): Promise<T[]> {
  const out: T[] = [];
  const chunk = Math.max(1, Math.floor(30000 / columns.length));
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const values = part
      .map((row) => `(${row.map((v) => (params.push(v), `$${params.length}`)).join(", ")})`)
      .join(", ");
    const sql =
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${values}` +
      (returning ? ` RETURNING ${returning}` : "");
    const res = await db.query(sql, params);
    out.push(...(res.rows as T[]));
  }
  return out;
}

/** Deterministic pseudo-random number in [0, 1) from integer keys (independent of call order). */
export function rnd(...keys: number[]): number {
  let h = 2166136261;
  for (const k of keys) {
    h = Math.imul(h ^ k, 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export type WeeklyRequest = { key: number; groupKey: number; teacherKey: number; perWeek: number };
export type WeeklySlot = { weekday: number; pair: number; room: number };

/**
 * Lays out weekly slots (weekday 0–4 × pair 0–4) so that no group, teacher or room is used twice
 * in one slot. A trigger error later would mean a bug here, so it fails loudly when full.
 * Lessons of one course fall on different weekdays.
 */
export function planWeekly(requests: WeeklyRequest[], roomCount: number): Map<number, WeeklySlot[]> {
  const slots = 5 * PAIRS.length;
  const groupBusy = new Set<string>();
  const teacherBusy = new Set<string>();
  const roomBusy = new Set<string>();
  const plan = new Map<number, WeeklySlot[]>();
  requests.forEach((req, idx) => {
    const chosen: WeeklySlot[] = [];
    for (let j = 0; j < req.perWeek; j++) {
      let placed = false;
      for (let a = 0; a < slots && !placed; a++) {
        const s = (idx * 7 + j * 12 + a) % slots;
        const weekday = Math.floor(s / PAIRS.length);
        const pair = s % PAIRS.length;
        if (chosen.some((c) => c.weekday === weekday)) continue;
        if (groupBusy.has(`${req.groupKey}:${s}`) || teacherBusy.has(`${req.teacherKey}:${s}`)) continue;
        for (let r = 0; r < roomCount; r++) {
          const room = (idx + r) % roomCount;
          if (roomBusy.has(`${room}:${s}`)) continue;
          groupBusy.add(`${req.groupKey}:${s}`);
          teacherBusy.add(`${req.teacherKey}:${s}`);
          roomBusy.add(`${room}:${s}`);
          chosen.push({ weekday, pair, room });
          placed = true;
          break;
        }
      }
      if (!placed) throw new Error(`seed: нет свободного слота для курса ${req.key}`);
    }
    plan.set(req.key, chosen);
  });
  return plan;
}

export type Lesson = { startsAt: string; endsAt: string };

/** Concrete lessons of one weekly slot between two dates (inclusive), local time with the zone offset. */
export function lessonsOfSlot(slot: WeeklySlot, fromDate: string, toDate: string): Lesson[] {
  const out: Lesson[] = [];
  const end = Date.parse(`${toDate}T00:00:00Z`);
  for (let t = Date.parse(`${fromDate}T00:00:00Z`); t <= end; t += 86_400_000) {
    const d = new Date(t);
    if ((d.getUTCDay() + 6) % 7 !== slot.weekday) continue; // Monday = 0
    const day = d.toISOString().slice(0, 10);
    const [from, to] = PAIRS[slot.pair];
    out.push({ startsAt: `${day}T${from}:00${TZ_OFFSET}`, endsAt: `${day}T${to}:00${TZ_OFFSET}` });
  }
  return out;
}

export type Quality = "weak" | "avg" | "good";

/** How a student studies: drives grades, attendance and test answers. */
export function qualityOf(i: number, count: number): Quality {
  if (i % 7 === 3 && i < count - 4) return "weak"; // 8 of 60: average below 3 → debts, notices
  return i % 5 === 0 ? "good" : "avg";
}

export function gradeValue(q: Quality, r: number): number {
  if (q === "weak") return r < 0.6 ? 2 : r < 0.9 ? 3 : 4;
  if (q === "good") return r < 0.05 ? 3 : r < 0.35 ? 4 : 5;
  return r < 0.1 ? 2 : r < 0.35 ? 3 : r < 0.75 ? 4 : 5;
}

export function attendanceStatus(q: Quality, r: number, deepWeak: boolean): "present" | "late" | "absent" | "excused" {
  const absent = deepWeak ? 0.6 : q === "weak" ? 0.35 : q === "good" ? 0.03 : 0.08;
  if (r < absent) return "absent";
  if (r < absent + 0.03) return "excused";
  if (r < absent + 0.09) return "late";
  return "present";
}

// ------------------------------------------------------------------ the demo seed

type Teacher = { id: number; userId: number };
type Course = { id: number; groupIdx: number; subjectIdx: number; teacher: Teacher };

export type SeedSummary = { students: number; lessons: number; grades: number; attendance: number; attempts: number };

export async function seedDemo(db: Db): Promise<SeedSummary> {
  const exists = await db.query("SELECT 1 FROM users WHERE email = $1", [ADMIN_EMAIL]);
  if (exists.rowCount) throw new Error(ALREADY_SEEDED);

  faker.seed(42);
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const nowDate = (await db.query<{ n: Date }>("SELECT now() AS n")).rows[0].n;

  const roles = new Map<string, number>(
    (await db.query<{ id: number; code: string }>("SELECT id, code FROM roles")).rows.map((r) => [r.code, r.id]),
  );
  const role = (code: string) => roles.get(code) as number;

  // ---- people (names first: the faker stream must not depend on later steps)
  const person = () => {
    const sex = faker.person.sex() as "female" | "male";
    return {
      last: faker.person.lastName(sex),
      first: faker.person.firstName(sex),
      middle: faker.person.middleName(sex),
    };
  };
  const teacherPeople = Array.from({ length: TEACHERS_TOTAL }, person);
  const studentPeople = Array.from({ length: STUDENTS_TOTAL }, () => ({
    ...person(),
    birth: faker.date.between({ from: "2003-01-01T00:00:00Z", to: "2008-12-31T00:00:00Z" }).toISOString().slice(0, 10),
  }));
  const pendingPeople = [person(), person()];

  // ---- users: the administrator first (no actor yet), then everything else as the administrator
  const admin = (
    await insertMany(db, "users", ["email", "password_hash", "role_id", "status", "display_name"], [
      [ADMIN_EMAIL, passwordHash, role("admin"), "active", "Администратор системы"],
    ])
  )[0];
  await actAs(db, admin.id);

  const userRows: unknown[][] = [];
  const emailOfTeacher = (n: number) => (n === 0 ? "teacher@smartuni.local" : `teacher${n + 1}@smartuni.local`);
  const emailOfStudent = (n: number) => (n === 0 ? "student@smartuni.local" : `student${n + 1}@smartuni.local`);
  teacherPeople.forEach((p, n) =>
    userRows.push([emailOfTeacher(n), passwordHash, role("teacher"), "active", `${p.last} ${p.first}`]),
  );
  studentPeople.forEach((p, n) =>
    userRows.push([emailOfStudent(n), passwordHash, role("student"), "active", `${p.last} ${p.first}`]),
  );
  const users = await insertMany<{ id: number; email: string }>(
    db, "users", ["email", "password_hash", "role_id", "status", "display_name"], userRows, "id, email",
  );
  const userId = new Map(users.map((u) => [u.email, u.id]));
  // Waiting for activation (registered, card number given, no card linked yet).
  await insertMany(
    db, "users", ["email", "password_hash", "role_id", "status", "display_name", "pending_card_no"],
    pendingPeople.map((p, n) => [
      `new.student${n + 1}@smartuni.local`, passwordHash, role("student"), "pending",
      `${p.last} ${p.first}`, `SU-2026-9000${n + 1}`,
    ]),
    "",
  );

  // ---- structure
  const faculties = await insertMany<{ id: number; code: string }>(
    db, "faculties", ["code", "name"], FACULTIES.map((f) => [f.code, f.name]), "id, code",
  );
  const facultyId = new Map(faculties.map((f) => [f.code, f.id]));
  const specialties = await insertMany<{ id: number; code: string }>(
    db, "specialties", ["faculty_id", "code", "name"],
    SPECIALTIES.map((s) => [facultyId.get(s.facultyCode), s.code, s.name]), "id, code",
  );
  const specialtyId = new Map(specialties.map((s) => [s.code, s.id]));
  const subjects = await insertMany(
    db, "subjects", ["code", "name", "credits", "hours"], SUBJECTS.map((s) => [s.code, s.name, s.credits, s.hours]),
  );
  const classrooms = await insertMany(
    db, "classrooms", ["name", "building", "capacity"], CLASSROOMS.map((c) => [c.name, c.building, c.capacity]),
  );
  const period = (
    await insertMany(db, "academic_periods", ["year_start", "term", "starts_on", "ends_on"], [
      [PERIOD.yearStart, PERIOD.term, PERIOD.startsOn, PERIOD.endsOn],
    ])
  )[0];

  const teachers: Teacher[] = (
    await insertMany<{ id: number; user_id: number }>(
      db, "teachers",
      ["user_id", "last_name", "first_name", "middle_name", "phone", "email", "department", "position", "db_login"],
      teacherPeople.map((p, n) => [
        userId.get(emailOfTeacher(n)), p.last, p.first, p.middle,
        `+7701${String(1000000 + n * 7919).slice(-7)}`, `teacher${n + 1}@university.smartuni.local`,
        DEPARTMENTS[n % DEPARTMENTS.length], POSITIONS[n % POSITIONS.length],
        n === 0 ? "t_demo1" : n === 1 ? "t_demo2" : null,
      ]),
      "id, user_id",
    )
  ).map((t) => ({ id: t.id, userId: t.user_id }));

  const groups = await insertMany(
    db, "groups", ["specialty_id", "name", "admission_year"],
    GROUP_PLAN.map((g) => [specialtyId.get(g.specialtyCode), `${g.abbr}-${String(g.admissionYear).slice(2)}1`, g.admissionYear]),
  );

  // ---- students (before the courses: a new course enrolls the whole group)
  const groupOfStudent = (n: number) => n % GROUP_PLAN.length;
  const students = await insertMany(
    db, "students",
    ["user_id", "group_id", "last_name", "first_name", "middle_name", "birth_date", "phone", "email", "card_no", "admission_year"],
    studentPeople.map((p, n) => {
      const year = GROUP_PLAN[groupOfStudent(n)].admissionYear;
      return [
        userId.get(emailOfStudent(n)), groups[groupOfStudent(n)].id, p.last, p.first, p.middle, p.birth,
        `+7702${String(2000000 + n * 6007).slice(-7)}`, `student${n + 1}@students.smartuni.local`,
        `SU-${year}-${String(10001 + n)}`, year,
      ];
    }),
  );

  // ---- curricula and courses: 4–5 subjects per group, a subject always has the same teacher
  const courses: Course[] = [];
  for (let g = 0; g < GROUP_PLAN.length; g++) {
    const semester = (PERIOD.yearStart - GROUP_PLAN[g].admissionYear) * 2 + 1;
    const curriculum = (
      await insertMany(db, "curricula", ["specialty_id", "semester_no"], [[specialtyId.get(GROUP_PLAN[g].specialtyCode), semester]])
    )[0];
    const subjectIdxs = Array.from({ length: 4 + (g % 2) }, (_, k) => (g * 3 + k) % SUBJECTS.length);
    await insertMany(
      db, "curriculum_subjects", ["curriculum_id", "subject_id", "hours", "credits", "control_form"],
      subjectIdxs.map((s, k) => [curriculum.id, subjects[s].id, SUBJECTS[s].hours, SUBJECTS[s].credits, k % 2 === 0 ? "экзамен" : "зачёт"]),
      "",
    );
    const rows = await insertMany(
      db, "teacher_subjects", ["teacher_id", "subject_id", "group_id", "period_id", "hours"],
      subjectIdxs.map((s) => [teachers[s % TEACHERS_TOTAL].id, subjects[s].id, groups[g].id, period.id, SUBJECTS[s].hours]),
    );
    rows.forEach((r, k) =>
      courses.push({ id: r.id, groupIdx: g, subjectIdx: subjectIdxs[k], teacher: teachers[subjectIdxs[k] % TEACHERS_TOTAL] }),
    );
  }

  // ---- schedule for the whole period on the pair grid
  const plan = planWeekly(
    courses.map((c, i) => ({ key: i, groupKey: c.groupIdx, teacherKey: c.subjectIdx % TEACHERS_TOTAL, perWeek: LESSONS_PER_WEEK })),
    classrooms.length,
  );
  const lessonRows: unknown[][] = [];
  const lessonCourse: number[] = []; // index into courses, parallel to lessonRows
  courses.forEach((c, i) => {
    let no = 0;
    const all = (plan.get(i) as WeeklySlot[]).flatMap((slot) =>
      lessonsOfSlot(slot, PERIOD.startsOn, PERIOD.endsOn).map((l) => ({ ...l, room: classrooms[slot.room].id })),
    );
    all.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    for (const l of all) {
      lessonRows.push([c.id, l.room, l.startsAt, l.endsAt, LESSON_TOPICS[no++ % LESSON_TOPICS.length]]);
      lessonCourse.push(i);
    }
  });
  const lessons = await insertMany<{ id: number; course_id: number; starts_at: Date }>(
    db, "schedule", ["course_id", "classroom_id", "starts_at", "ends_at", "topic"], lessonRows, "id, course_id, starts_at",
  );

  // ---- attendance and grades, as the course teacher, only for lessons that have started
  const enrollment = new Map<number, number[]>(); // course → student ids
  for (const r of (await db.query<{ course_id: number; student_id: number }>(
    "SELECT course_id, student_id FROM enrollments WHERE status = 'active' ORDER BY course_id, student_id",
  )).rows) {
    (enrollment.get(r.course_id) ?? enrollment.set(r.course_id, []).get(r.course_id)!).push(r.student_id);
  }
  const studentIdx = new Map(students.map((s, i) => [s.id, i]));
  const lessonsByCourse = new Map<number, typeof lessons>();
  for (const l of lessons) (lessonsByCourse.get(l.course_id) ?? lessonsByCourse.set(l.course_id, []).get(l.course_id)!).push(l);

  let attendanceCount = 0;
  let gradeCount = 0;
  for (const c of courses) {
    await actAs(db, c.teacher.userId);
    const enrolled = enrollment.get(c.id) ?? [];
    const past = (lessonsByCourse.get(c.id) ?? []).filter((l) => l.starts_at < nowDate);
    const attendance: unknown[][] = [];
    const grades: unknown[][] = [];
    for (const l of past) {
      for (const sid of enrolled) {
        const i = studentIdx.get(sid) as number;
        const q = qualityOf(i, STUDENTS_TOTAL);
        const st = attendanceStatus(q, rnd(1, l.id, sid), q === "weak" && i % 14 === 3);
        attendance.push([l.id, sid, st, st === "excused" ? "По справке" : null]);
        if ((st === "present" || st === "late") && rnd(2, l.id, sid) < 0.35) {
          grades.push([c.id, sid, l.id, "current", gradeValue(q, rnd(3, l.id, sid)), null, c.teacher.userId, l.starts_at]);
        }
      }
    }
    // Two control grades per student that do not depend on the run date.
    for (const sid of enrolled) {
      const q = qualityOf(studentIdx.get(sid) as number, STUDENTS_TOTAL);
      for (let k = 0; k < 2; k++) {
        grades.push([c.id, sid, null, "control", gradeValue(q, rnd(4, c.id, sid, k)), `Контрольная работа ${k + 1}`, c.teacher.userId, nowDate]);
      }
    }
    await insertMany(db, "attendance", ["lesson_id", "student_id", "status", "comment"], attendance, "");
    await insertMany(
      db, "grades", ["course_id", "student_id", "lesson_id", "kind", "value", "comment", "created_by", "created_at"], grades, "",
    );
    attendanceCount += attendance.length;
    gradeCount += grades.length;
  }

  // ---- tests and exams, with finished attempts made by the students themselves
  const attempts = await seedExams(db, courses, students, nowDate);

  // ---- cards of the two pending accounts: the dean's office entered them, the administrator links them
  // on /admin/users (card number given at registration). Last, so they take no part in grades or exams.
  await actAs(db, admin.id);
  await insertMany(
    db, "students",
    ["group_id", "last_name", "first_name", "middle_name", "birth_date", "phone", "email", "card_no", "admission_year"],
    pendingPeople.map((p, n) => [
      groups[0].id, p.last, p.first, p.middle, `2007-0${n + 3}-1${n + 4}`, `+7702900000${n + 1}`,
      `new.student${n + 1}@students.smartuni.local`, `SU-2026-9000${n + 1}`, GROUP_PLAN[0].admissionYear,
    ]),
    "",
  );
  return { students: students.length, lessons: lessons.length, grades: gradeCount, attendance: attendanceCount, attempts };
}

/** Three exams: a free test and two strict exams; students answer through sp_start_exam/sp_finish_attempt. */
async function seedExams(db: Db, courses: Course[], students: { id: number }[], now: Date): Promise<number> {
  const day = 86_400_000;
  const specs = [
    { group: 0, nth: 0, bank: 0, kind: "test", title: "Входной тест", dur: 20, max: null, opens: null, closes: null },
    { group: 0, nth: 1, bank: 1, kind: "exam", title: "Экзамен", dur: 30, max: 2, opens: new Date(+now - 2 * day), closes: new Date(+now + 30 * day) },
    { group: 1, nth: 0, bank: 2, kind: "exam", title: "Экзамен", dur: 30, max: 2, opens: new Date(+now - day), closes: new Date(+now + 14 * day) },
  ] as const;
  let attempts = 0;
  for (const [n, s] of specs.entries()) {
    const course = courses.filter((c) => c.groupIdx === s.group)[s.nth];
    const subject = SUBJECTS[course.subjectIdx].name;
    await actAs(db, course.teacher.userId);
    const exam = (
      await insertMany(
        db, "exams",
        ["course_id", "kind", "title", "description", "opens_at", "closes_at", "duration_min", "max_attempts", "pass_percent", "created_by"],
        [[course.id, s.kind, `${s.title}: ${subject}`, `Демонстрационный ${s.kind === "test" ? "тест" : "экзамен"}`,
          s.opens, s.closes, s.dur, s.max, 60, course.teacher.userId]],
      )
    )[0];
    const bank: QuestionSpec[] = QUESTION_BANKS[s.bank];
    const questions = await insertMany(
      db, "questions", ["exam_id", "text", "type", "points", "position"],
      bank.map((q, k) => [exam.id, q[0], q[1], q[2], k + 1]),
    );
    const answers = await insertMany<{ id: number; question_id: number }>(
      db, "answers", ["question_id", "text", "is_correct", "position"],
      bank.flatMap((q, k) => q[3].map((a, p) => [questions[k].id, a[0], a[1], p + 1])),
      "id, question_id",
    );
    await db.query("UPDATE exams SET published_at = now() - interval '1 hour' WHERE id = $1", [exam.id]);

    // answers[] is flat in (question, position) order, so slice it back per question
    let offset = 0;
    const key = bank.map((q, k) => {
      const opts = answers.slice(offset, offset + q[3].length).map((a, p) => ({ id: a.id, correct: q[3][p][1] }));
      offset += q[3].length;
      return { id: questions[k].id, type: q[1], opts };
    });

    const group = students
      .map((st, i) => ({ st, i }))
      .filter(({ i }) => i % GROUP_PLAN.length === s.group);
    for (const { st, i } of group) {
      const userRow = await db.query<{ user_id: number }>("SELECT user_id FROM students WHERE id = $1", [st.id]);
      await actAs(db, userRow.rows[0].user_id);
      const q = qualityOf(i, STUDENTS_TOTAL);
      const tries = s.max && i % 3 === 0 ? 2 : 1;
      for (let t = 0; t < tries; t++) {
        const rid = (await db.query<{ id: number }>("SELECT sp_start_exam($1) AS id", [exam.id])).rows[0].id;
        const picked: unknown[][] = [];
        key.forEach((question, k) => {
          const good = rnd(5, n, st.id, k, t) < (q === "good" ? 0.9 : q === "avg" ? 0.7 : 0.35);
          const chosen = good
            ? question.opts.filter((o) => o.correct)
            : [question.opts.filter((o) => !o.correct)[Math.floor(rnd(6, n, st.id, k, t) * question.opts.filter((o) => !o.correct).length)]];
          for (const o of chosen) picked.push([rid, question.id, o.id]);
        });
        await insertMany(db, "exam_result_answers", ["result_id", "question_id", "answer_id"], picked, "");
        await db.query("SELECT sp_finish_attempt($1)", [rid]);
        attempts++;
      }
    }
  }
  return attempts;
}

// ------------------------------------------------------------------ entry point

async function main(): Promise<void> {
  loadDotEnv();
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("seed: MIGRATE_DATABASE_URL не задан");
  assertResettable(url); // only the two local project databases
  assertOwnerUrl(url);
  const client = new Client({ connectionString: url });
  await client.connect();
  await assertSchemaOwnedByOwner(client).catch(async (e) => {
    await client.end();
    throw e;
  });
  const started = Date.now();
  try {
    await client.query("BEGIN");
    const summary = await seedDemo(client);
    await client.query("COMMIT");
    console.log(
      `seed: готово за ${((Date.now() - started) / 1000).toFixed(1)} с — ` +
        `студентов ${summary.students}, занятий ${summary.lessons}, оценок ${summary.grades}, ` +
        `отметок посещаемости ${summary.attendance}, попыток тестов ${summary.attempts}`,
    );
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}

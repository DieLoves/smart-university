/**
 * Load seed (dev only): +5000 students in separate groups with courses, lessons, attendance
 * and grades (~90 000 rows) for EXPLAIN / index demos. Needs the demo seed first.
 * Everything goes through the real triggers (auto-enrollment, schedule conflicts, grade checks);
 * only the INSERTs are batched (multi-row).
 *
 * Refuses to run twice: its groups carry the name prefix "LD-".
 * Usage: bun scripts/seed-load.ts   (bun run db:seed:load)
 */
import { fakerRU as faker } from "@faker-js/faker";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import {
  actAs, ADMIN_EMAIL, attendanceStatus, gradeValue, hashPassword, DEMO_PASSWORD, insertMany,
  lessonsOfSlot, planWeekly, qualityOf, rnd, type Db,
} from "../prisma/seed";
import { PERIOD } from "../src/server/seed-data";
import { assertOwnerUrl, loadDotEnv } from "./db-admin";
import { assertResettable } from "./prisma-reset";

export const LOAD_GROUP_PREFIX = "LD-";
const GROUPS = 200;
const PER_GROUP = 25; // 200 × 25 = 5000 students
const COURSES_PER_GROUP = 2;
const TEACHERS = 40;
const ROOMS = 40;
const WEEKS = 6; // first weeks of the period, only lessons that have already started

/** Only the dev database: the demo/test guard of prisma-reset plus an exact name check. */
export function assertLoadTarget(url: string): void {
  if (assertResettable(url) !== "smartuni") {
    throw new Error("seed-load: нагрузочные данные только для локальной базы smartuni");
  }
}

export async function seedLoad(db: Db): Promise<Record<string, number>> {
  if ((await db.query("SELECT 1 FROM groups WHERE name LIKE $1 LIMIT 1", [`${LOAD_GROUP_PREFIX}%`])).rowCount) {
    throw new Error("seed-load: нагрузочные данные уже загружены (группы LD-…), используйте bun run db:reset");
  }
  const admin = (await db.query<{ id: number }>("SELECT id FROM users WHERE email = $1", [ADMIN_EMAIL])).rows[0];
  const period = (await db.query<{ id: number }>("SELECT id FROM academic_periods WHERE year_start = $1 AND term = $2", [PERIOD.yearStart, PERIOD.term])).rows[0];
  if (!admin || !period) throw new Error("seed-load: сначала демо-данные: bun run db:reset");
  await actAs(db, admin.id);

  faker.seed(4242);
  const nowDate = (await db.query<{ n: Date }>("SELECT now() AS n")).rows[0].n;
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const studentRole = (await db.query<{ id: number }>("SELECT id FROM roles WHERE code = 'student'")).rows[0].id;
  const specialties = (await db.query<{ id: number }>("SELECT id FROM specialties ORDER BY id")).rows;
  const subjects = (await db.query<{ id: number; hours: number }>("SELECT id, hours FROM subjects ORDER BY id")).rows;

  const groups = await insertMany(
    db, "groups", ["specialty_id", "name", "admission_year"],
    Array.from({ length: GROUPS }, (_, g) => [specialties[g % specialties.length].id, `${LOAD_GROUP_PREFIX}${String(g + 1).padStart(3, "0")}`, 2023 + (g % 4)]),
  );

  // 5000 students with accounts; the group is known up front, so no transfer is needed.
  const total = GROUPS * PER_GROUP;
  const people = Array.from({ length: total }, () => {
    const sex = faker.person.sex() as "female" | "male";
    return { last: faker.person.lastName(sex), first: faker.person.firstName(sex), middle: faker.person.middleName(sex) };
  });
  const users = await insertMany<{ id: number }>(
    db, "users", ["email", "password_hash", "role_id", "status", "display_name"],
    people.map((p, n) => [`load${n + 1}@load.smartuni.local`, passwordHash, studentRole, "active", `${p.last} ${p.first}`]),
  );
  const students = await insertMany(
    db, "students", ["user_id", "group_id", "last_name", "first_name", "middle_name", "birth_date", "phone", "email", "card_no", "admission_year"],
    people.map((p, n) => [
      users[n].id, groups[Math.floor(n / PER_GROUP)].id, p.last, p.first, p.middle,
      new Date(Date.UTC(2003 + (n % 6), n % 12, 1 + (n % 28))).toISOString().slice(0, 10),
      `+7703${String(3000000 + n).slice(-7)}`, `load${n + 1}@students.load.smartuni.local`,
      `LD-${String(100001 + n)}`, 2023 + (Math.floor(n / PER_GROUP) % 4),
    ]),
  );

  // Teachers (no accounts: the administrator grades) and rooms of their own keep the grid conflict-free.
  const teachers = await insertMany(
    db, "teachers", ["last_name", "first_name", "phone", "email", "department", "position"],
    Array.from({ length: TEACHERS }, (_, n) => [`Нагрузочный-${n + 1}`, "Преподаватель", `+7704${String(4000000 + n).slice(-7)}`, `load-teacher${n + 1}@university.smartuni.local`, "Кафедра нагрузки", "доцент"]),
  );
  const rooms = await insertMany(
    db, "classrooms", ["name", "building", "capacity"],
    Array.from({ length: ROOMS }, (_, n) => [`${LOAD_GROUP_PREFIX}${n + 1}`, "Корпус Н", 30]),
  );

  // Courses after the students: the course trigger enrolls the whole group.
  const courseRows: { groupIdx: number; subjectIdx: number; teacherIdx: number }[] = [];
  for (let g = 0; g < GROUPS; g++) {
    for (let k = 0; k < COURSES_PER_GROUP; k++) {
      courseRows.push({ groupIdx: g, subjectIdx: (g + k * 5) % subjects.length, teacherIdx: (g * COURSES_PER_GROUP + k) % TEACHERS });
    }
  }
  const courses = await insertMany(
    db, "teacher_subjects", ["teacher_id", "subject_id", "group_id", "period_id", "hours"],
    courseRows.map((c) => [teachers[c.teacherIdx].id, subjects[c.subjectIdx].id, groups[c.groupIdx].id, period.id, subjects[c.subjectIdx].hours]),
  );

  const plan = planWeekly(courseRows.map((c, i) => ({ key: i, groupKey: c.groupIdx, teacherKey: c.teacherIdx, perWeek: 1 })), ROOMS);
  const until = new Date(Date.parse(`${PERIOD.startsOn}T00:00:00Z`) + WEEKS * 7 * 86_400_000).toISOString().slice(0, 10);
  const lessonRows: unknown[][] = [];
  courseRows.forEach((_, i) => {
    for (const slot of plan.get(i)!) {
      for (const l of lessonsOfSlot(slot, PERIOD.startsOn, until)) {
        if (new Date(l.startsAt) < nowDate) lessonRows.push([courses[i].id, rooms[slot.room].id, l.startsAt, l.endsAt, "Нагрузочное занятие"]);
      }
    }
  });
  const lessons = await insertMany<{ id: number; course_id: number; starts_at: Date }>(
    db, "schedule", ["course_id", "classroom_id", "starts_at", "ends_at", "topic"], lessonRows, "id, course_id, starts_at",
  );

  const studentIdx = new Map(students.map((s, i) => [s.id, i]));
  const enrolled = new Map<number, number[]>();
  for (const r of (await db.query<{ course_id: number; student_id: number }>(
    "SELECT course_id, student_id FROM enrollments WHERE course_id = ANY($1) AND status = 'active'", [courses.map((c) => c.id)],
  )).rows) (enrolled.get(r.course_id) ?? enrolled.set(r.course_id, []).get(r.course_id)!).push(r.student_id);

  const attendance: unknown[][] = [];
  const grades: unknown[][] = [];
  lessons.forEach((l, n) => {
    for (const sid of enrolled.get(l.course_id) ?? []) {
      const q = qualityOf(studentIdx.get(sid)!, 100);
      const st = attendanceStatus(q, rnd(11, l.id, sid), false);
      attendance.push([l.id, sid, st, null]);
      if (n % 2 === 0 || rnd(12, l.id, sid) < 0.5) {
        grades.push([l.course_id, sid, l.id, "current", gradeValue(q, rnd(13, l.id, sid)), null, admin.id, l.starts_at]);
      }
    }
  });
  await insertMany(db, "attendance", ["lesson_id", "student_id", "status", "comment"], attendance, "");
  await insertMany(db, "grades", ["course_id", "student_id", "lesson_id", "kind", "value", "comment", "created_by", "created_at"], grades, "");

  return { students: students.length, courses: courses.length, lessons: lessons.length, attendance: attendance.length, grades: grades.length };
}

async function main(): Promise<void> {
  loadDotEnv();
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("seed-load: MIGRATE_DATABASE_URL не задан");
  assertLoadTarget(url);
  assertOwnerUrl(url);
  const client = new Client({ connectionString: url });
  await client.connect();
  const started = Date.now();
  try {
    await client.query("BEGIN");
    const s = await seedLoad(client);
    await client.query("COMMIT");
    console.log(`seed-load: готово за ${((Date.now() - started) / 1000).toFixed(1)} с — ${JSON.stringify(s)}`);
    await client.query("ANALYZE");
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

import type { PoolClient } from "pg";

export type World = {
  adminUserId: number;
  teacher: { id: number; userId: number };
  otherTeacher: { id: number; userId: number };
  group: { id: number };
  otherGroup: { id: number };
  period: { id: number };
  subject: { id: number };
  /** teacher_subjects row: teacher × subject × group × period. */
  course: { id: number };
  /** Three studying students of `group`, each with an active student account. */
  students: { id: number; userId: number }[];
  classroom: { id: number };
  otherClassroom: { id: number };
};

let seq = 0;

async function one<T = { id: number }>(c: PoolClient, sql: string, params: unknown[] = []) {
  const { rows } = await c.query(sql, params);
  if (rows.length !== 1) throw new Error(`factory: expected one row from: ${sql}`);
  return rows[0] as T;
}

async function makeUser(c: PoolClient, tag: string, role: string, name: string) {
  const u = await one(
    c,
    `INSERT INTO users (email, password_hash, role_id, status, display_name)
     VALUES ($1, 'factory-no-login', (SELECT id FROM roles WHERE code = $2), 'active', $3)
     RETURNING id`,
    [`${name}.${tag}@factory.test`.toLowerCase(), role, name],
  );
  return u.id;
}

/** Period that covers CURRENT_DATE (auto-enrollment works with the current period). */
async function currentPeriod(c: PoolClient) {
  const { rows } = await c.query<{ id: number }>(
    `SELECT id FROM academic_periods
      WHERE CURRENT_DATE BETWEEN starts_on AND ends_on
      ORDER BY id LIMIT 1`,
  );
  if (rows[0]) return rows[0];
  const inserted = await c.query<{ id: number }>(
    `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
     SELECT CASE WHEN m >= 8 THEN y ELSE y - 1 END,
            CASE WHEN m >= 8 OR m = 1 THEN 'fall' ELSE 'spring' END,
            CURRENT_DATE - 60, CURRENT_DATE + 60
       FROM (SELECT extract(year FROM CURRENT_DATE)::int AS y,
                    extract(month FROM CURRENT_DATE)::int AS m) d
     ON CONFLICT (year_start, term) DO NOTHING
     RETURNING id`,
  );
  if (!inserted.rows[0]) {
    throw new Error("factory: a period for this term exists but does not cover CURRENT_DATE");
  }
  return inserted.rows[0];
}

/**
 * Builds a small consistent university inside the caller's transaction.
 * Plain owner SQL without an actor; every name is unique per call.
 */
export async function makeWorld(c: PoolClient): Promise<World> {
  const tag = `${Date.now().toString(36)}${(seq++).toString(36)}`;

  const adminUserId = await makeUser(c, tag, "admin", "admin");

  const makeTeacher = async (name: string) => {
    const userId = await makeUser(c, tag, "teacher", name);
    const t = await one(
      c,
      `INSERT INTO teachers (user_id, last_name, first_name, middle_name, phone, email,
                             department, position)
       VALUES ($1, $2, 'Преподаватель', NULL, '+77010000000', $3, 'Кафедра тестов', 'доцент')
       RETURNING id`,
      [userId, `Учитель-${name}-${tag}`, `${name}.${tag}@teachers.test`],
    );
    return { id: t.id, userId };
  };
  const teacher = await makeTeacher("teacher");
  const otherTeacher = await makeTeacher("otherteacher");

  const faculty = await one(
    c,
    `INSERT INTO faculties (name, code) VALUES ($1, $2) RETURNING id`,
    [`Факультет ${tag}`, `F-${tag}`],
  );
  const specialty = await one(
    c,
    `INSERT INTO specialties (faculty_id, name, code) VALUES ($1, $2, $3) RETURNING id`,
    [faculty.id, `Специальность ${tag}`, `S-${tag}`],
  );
  const makeGroup = (name: string) =>
    one(
      c,
      `INSERT INTO groups (specialty_id, name, admission_year)
       VALUES ($1, $2, extract(year FROM CURRENT_DATE)::int) RETURNING id`,
      [specialty.id, `${name}-${tag}`],
    );
  const group = await makeGroup("G");
  const otherGroup = await makeGroup("OG");

  const period = await currentPeriod(c);
  const subject = await one(
    c,
    `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 5, 72) RETURNING id`,
    [`Дисциплина ${tag}`, `SUB-${tag}`],
  );

  const students: World["students"] = [];
  for (let i = 1; i <= 3; i++) {
    const userId = await makeUser(c, tag, "student", `student${i}`);
    const s = await one(
      c,
      `INSERT INTO students (user_id, group_id, last_name, first_name, birth_date, phone,
                             email, card_no, admission_year)
       VALUES ($1, $2, $3, 'Студент', DATE '2005-05-05', '+77020000000', $4, $5,
               extract(year FROM CURRENT_DATE)::int)
       RETURNING id`,
      [userId, group.id, `Студентов-${i}-${tag}`, `student${i}.${tag}@students.test`, `C-${tag}-${i}`],
    );
    students.push({ id: s.id, userId });
  }

  const course = await one(
    c,
    `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
     VALUES ($1, $2, $3, $4, 72) RETURNING id`,
    [teacher.id, subject.id, group.id, period.id],
  );
  // Task 4 adds auto-enrollment on course insert, so this must tolerate existing rows.
  await c.query(
    `INSERT INTO enrollments (student_id, course_id)
     SELECT unnest($1::int[]), $2
     ON CONFLICT (student_id, course_id) DO NOTHING`,
    [students.map((s) => s.id), course.id],
  );

  const makeRoom = (name: string) =>
    one(
      c,
      `INSERT INTO classrooms (name, building, capacity) VALUES ($1, 'Корпус 1', 30) RETURNING id`,
      [`${name}-${tag}`],
    );
  const classroom = await makeRoom("R");
  const otherClassroom = await makeRoom("OR");

  return {
    adminUserId,
    teacher,
    otherTeacher,
    group: { id: group.id },
    otherGroup: { id: otherGroup.id },
    period: { id: period.id },
    subject: { id: subject.id },
    course: { id: course.id },
    students,
    classroom: { id: classroom.id },
    otherClassroom: { id: otherClassroom.id },
  };
}

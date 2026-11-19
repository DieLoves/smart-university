-- Reporting views and indexes (Task 9).
--
-- The views are plain (not materialized) views with the default owner security, so su_reader
-- can read them without any table rights (db/admin/02_grants.sql grants SELECT on every v_*).
-- Views never write: they do NOT call fn_close_expired_attempts(). Readers of exam data
-- (the application) call it first, so overdue attempts are already finished/expired.
-- Archive semantics: rating, top-10 and debts hide students with archived_at set; restoring
-- brings them back because everything is computed on the fly.

-- ---------------------------------------------------------------- views
CREATE VIEW v_student_card AS
SELECT st.id AS student_id,
       st.last_name || ' ' || st.first_name || coalesce(' ' || st.middle_name, '') AS full_name,
       st.card_no,
       g.id AS group_id,
       g.name AS group_name,
       sp.name AS specialty_name,
       f.id AS faculty_id,
       f.name AS faculty_name,
       st.status,
       st.admission_year,
       (st.archived_at IS NOT NULL) AS is_archived
  FROM students st
  JOIN groups g ON g.id = st.group_id
  JOIN specialties sp ON sp.id = g.specialty_id
  JOIN faculties f ON f.id = sp.faculty_id;

CREATE VIEW v_student_performance AS
SELECT e.student_id,
       e.course_id,
       sj.name AS subject_name,
       fn_course_avg(e.student_id, e.course_id) AS avg_grade,
       fn_attendance_percent(e.student_id, e.course_id) AS attendance_percent,
       (SELECT gr.value FROM grades gr
         WHERE gr.student_id = e.student_id AND gr.course_id = e.course_id AND gr.kind = 'final') AS final_grade
  FROM enrollments e
  JOIN teacher_subjects ts ON ts.id = e.course_id
  JOIN subjects sj ON sj.id = ts.subject_id;

CREATE VIEW v_student_rating AS
SELECT t.student_id, t.full_name, t.group_name, t.gpa,
       RANK() OVER (ORDER BY t.gpa DESC) AS rank
  FROM (
    SELECT st.id AS student_id,
           st.last_name || ' ' || st.first_name || coalesce(' ' || st.middle_name, '') AS full_name,
           g.name AS group_name,
           fn_student_gpa(st.id) AS gpa
      FROM students st
      JOIN groups g ON g.id = st.group_id
     WHERE st.archived_at IS NULL
  ) t
 WHERE t.gpa IS NOT NULL;

CREATE VIEW v_top10_students AS
SELECT student_id, full_name, group_name, gpa, rank
  FROM v_student_rating
 ORDER BY gpa DESC, full_name
 LIMIT 10;

-- One row per (student, course, reason); active enrollments of non-archived students only.
CREATE VIEW v_academic_debts AS
WITH base AS (
    SELECT st.id AS student_id,
           st.last_name || ' ' || st.first_name || coalesce(' ' || st.middle_name, '') AS full_name,
           g.name AS group_name,
           e.course_id,
           sj.name AS subject_name
      FROM enrollments e
      JOIN students st ON st.id = e.student_id
      JOIN groups g ON g.id = st.group_id
      JOIN teacher_subjects ts ON ts.id = e.course_id
      JOIN subjects sj ON sj.id = ts.subject_id
     WHERE e.status = 'active' AND st.archived_at IS NULL
)
SELECT b.student_id, b.full_name, b.group_name, b.course_id, b.subject_name, 'low_grade'::text AS reason
  FROM base b
 WHERE fn_course_avg(b.student_id, b.course_id) < 3.0
UNION ALL
SELECT b.student_id, b.full_name, b.group_name, b.course_id, b.subject_name, 'low_attendance'
  FROM base b
 WHERE fn_attendance_percent(b.student_id, b.course_id) < 50
UNION ALL
SELECT b.student_id, b.full_name, b.group_name, b.course_id, b.subject_name, 'exam_failed'
  FROM base b
 WHERE EXISTS (
        SELECT 1 FROM exams x
         WHERE x.course_id = b.course_id AND x.kind = 'exam' AND x.closes_at < now()
           AND NOT EXISTS (
                SELECT 1 FROM exam_results r
                 WHERE r.exam_id = x.id AND r.student_id = b.student_id
                   AND r.status IN ('finished', 'expired') AND r.passed IS TRUE));

CREATE VIEW v_attendance_stats AS
SELECT ts.group_id,
       g.name AS group_name,
       ts.id AS course_id,
       sj.name AS subject_name,
       (SELECT count(*) FROM schedule s WHERE s.course_id = ts.id) AS lessons_count,
       (SELECT CASE WHEN count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')) = 0 THEN NULL
                    ELSE round(100.0 * count(*) FILTER (WHERE a.status IN ('present', 'late'))
                               / count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')), 2)
               END::numeric(5,2)
          FROM attendance a
          JOIN schedule s ON s.id = a.lesson_id
          JOIN students st ON st.id = a.student_id
         WHERE s.course_id = ts.id AND st.archived_at IS NULL) AS attendance_percent
  FROM teacher_subjects ts
  JOIN groups g ON g.id = ts.group_id
  JOIN subjects sj ON sj.id = ts.subject_id;

CREATE VIEW v_teacher_load AS
SELECT t.id AS teacher_id,
       t.last_name || ' ' || t.first_name || coalesce(' ' || t.middle_name, '') AS full_name,
       ts.period_id,
       count(*) AS courses_count,
       count(DISTINCT ts.group_id) AS groups_count,
       sum(ts.hours) AS hours_total
  FROM teachers t
  JOIN teacher_subjects ts ON ts.teacher_id = t.id
 GROUP BY t.id, t.last_name, t.first_name, t.middle_name, ts.period_id;

CREATE VIEW v_exam_results_summary AS
WITH done AS (
    SELECT r.exam_id, r.student_id, r.score_percent, r.passed
      FROM exam_results r
     WHERE r.status IN ('finished', 'expired')
), per_student AS (
    SELECT exam_id, student_id, coalesce(bool_or(passed), false) AS best_passed
      FROM done GROUP BY exam_id, student_id
)
SELECT x.id AS exam_id,
       x.title,
       x.kind,
       x.course_id,
       (SELECT count(*) FROM per_student p WHERE p.exam_id = x.id) AS students_count,
       (SELECT count(*) FROM done d WHERE d.exam_id = x.id) AS attempts_count,
       (SELECT round(avg(d.score_percent), 2) FROM done d WHERE d.exam_id = x.id) AS avg_score,
       (SELECT round(100.0 * count(*) FILTER (WHERE p.best_passed) / nullif(count(*), 0), 2)
          FROM per_student p WHERE p.exam_id = x.id) AS pass_rate
  FROM exams x;

CREATE VIEW v_schedule_full AS
SELECT s.id AS lesson_id,
       s.starts_at,
       s.ends_at,
       s.course_id,
       ts.group_id,
       g.name AS group_name,
       sj.name AS subject_name,
       ts.teacher_id,
       t.last_name || ' ' || t.first_name || coalesce(' ' || t.middle_name, '') AS teacher_name,
       s.classroom_id,
       cr.name AS classroom_name
  FROM schedule s
  JOIN teacher_subjects ts ON ts.id = s.course_id
  JOIN groups g ON g.id = ts.group_id
  JOIN subjects sj ON sj.id = ts.subject_id
  JOIN teachers t ON t.id = ts.teacher_id
  JOIN classrooms cr ON cr.id = s.classroom_id;

-- ---------------------------------------------------------------- indexes
-- Full-name search (ILIKE '%…%') — the query must use exactly this expression.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX students_fio_trgm_idx ON students
    USING gin ((last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) gin_trgm_ops);

-- Foreign keys not already covered by the leading column of a unique/primary index.
CREATE INDEX users_role_id_idx ON users (role_id);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX login_history_user_id_created_at_idx ON login_history (user_id, created_at);
CREATE INDEX password_resets_user_id_idx ON password_resets (user_id);
CREATE INDEX specialties_faculty_id_idx ON specialties (faculty_id);
CREATE INDEX groups_specialty_id_idx ON groups (specialty_id);
CREATE INDEX students_group_id_idx ON students (group_id);
CREATE INDEX student_status_history_student_id_idx ON student_status_history (student_id);
CREATE INDEX student_status_history_changed_by_idx ON student_status_history (changed_by);
CREATE INDEX curriculum_subjects_subject_id_idx ON curriculum_subjects (subject_id);
CREATE INDEX teacher_subjects_teacher_id_idx ON teacher_subjects (teacher_id);
CREATE INDEX teacher_subjects_group_id_idx ON teacher_subjects (group_id);
CREATE INDEX teacher_subjects_period_id_idx ON teacher_subjects (period_id);
CREATE INDEX enrollments_course_id_idx ON enrollments (course_id);
CREATE INDEX schedule_course_id_idx ON schedule (course_id);
CREATE INDEX schedule_starts_at_idx ON schedule (starts_at);
CREATE INDEX schedule_classroom_id_starts_at_idx ON schedule (classroom_id, starts_at);
CREATE INDEX attendance_student_id_idx ON attendance (student_id);
CREATE INDEX grades_student_id_course_id_idx ON grades (student_id, course_id);
CREATE INDEX grades_course_id_idx ON grades (course_id);
CREATE INDEX grades_lesson_id_idx ON grades (lesson_id);
CREATE INDEX grades_exam_result_id_idx ON grades (exam_result_id);
CREATE INDEX grades_created_by_idx ON grades (created_by);
CREATE INDEX grade_history_student_id_idx ON grade_history (student_id);
CREATE INDEX grade_history_course_id_idx ON grade_history (course_id);
CREATE INDEX grade_history_changed_by_idx ON grade_history (changed_by);
CREATE INDEX exams_course_id_idx ON exams (course_id);
CREATE INDEX exams_created_by_idx ON exams (created_by);
CREATE INDEX questions_exam_id_idx ON questions (exam_id);
CREATE INDEX answers_question_id_idx ON answers (question_id);
CREATE INDEX exam_results_student_id_idx ON exam_results (student_id);
CREATE INDEX exam_result_answers_question_id_idx ON exam_result_answers (question_id);
CREATE INDEX exam_result_answers_answer_id_question_id_idx ON exam_result_answers (answer_id, question_id);
CREATE INDEX notifications_recipient_user_id_idx ON notifications (recipient_user_id);
CREATE INDEX notifications_sender_user_id_idx ON notifications (sender_user_id);
CREATE INDEX audit_logs_actor_user_id_idx ON audit_logs (actor_user_id);
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at);

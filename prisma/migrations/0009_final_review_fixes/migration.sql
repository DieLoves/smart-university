-- Final review fix wave of wave 1: enrollment follows restore/transfer/status, guards for account
-- role/status, journal deletes and course reassignment, teacher role in the permission helper,
-- wall-clock exam deadlines. Functions are replaced with CREATE OR REPLACE; 0001-0008 stay untouched.

-- ================================================================ A. enrollment
-- One rule for "the student takes the courses of his group": every course of the CURRENT group
-- whose period has not ended yet (current and future periods; past periods are history).
-- Re-activates dropped/archived rows of those courses. Only a non-archived studying student.
-- Idempotent. Internal: called from triggers and the student procedures (02_grants.sql keeps it
-- away from su_app).
CREATE FUNCTION fn_enroll_into_group_courses(p_student_id integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    INSERT INTO enrollments (student_id, course_id)
    SELECT s.id, ts.id
      FROM students s
      JOIN teacher_subjects ts ON ts.group_id = s.group_id
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE s.id = p_student_id
       AND s.status = 'studying'
       AND s.archived_at IS NULL
       AND p.ends_on >= CURRENT_DATE
    ON CONFLICT (student_id, course_id)
        DO UPDATE SET status = 'active' WHERE enrollments.status IN ('dropped', 'archived');
END
$$;

REVOKE EXECUTE ON FUNCTION fn_enroll_into_group_courses(integer) FROM PUBLIC;

-- Replaces the 0002 version: a new student / a group change goes through the shared rule
-- (which also checks status and archive).
CREATE OR REPLACE FUNCTION student_auto_enroll() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM fn_enroll_into_group_courses(NEW.id);
    RETURN NULL;
END
$$;

-- Status transitions: back to 'studying' → enrolled again; leaving 'studying' (expelled,
-- graduated, academic leave) → the active enrollments of current/future periods are dropped.
-- Past periods keep their history.
CREATE FUNCTION student_status_enrollment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.status = 'studying' THEN
        PERFORM fn_enroll_into_group_courses(NEW.id);
    ELSIF OLD.status = 'studying' THEN
        UPDATE enrollments e SET status = 'dropped'
          FROM teacher_subjects ts
          JOIN academic_periods p ON p.id = ts.period_id
         WHERE e.student_id = NEW.id
           AND e.status = 'active'
           AND e.course_id = ts.id
           AND p.ends_on >= CURRENT_DATE;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_student_status_enrollment AFTER UPDATE OF status ON students
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION student_status_enrollment();

-- Replaces the 0006 version: after re-activating the archived rows the student also catches up
-- with the courses his group got while he was in the archive.
CREATE OR REPLACE PROCEDURE sp_restore_student(p_student_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_archived timestamptz;
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: восстанавливать студентов может только администратор';
    END IF;

    SELECT archived_at INTO v_archived FROM students WHERE id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент % не найден', p_student_id;
    END IF;
    IF v_archived IS NULL THEN
        RETURN; -- not archived: nothing to do
    END IF;

    UPDATE students SET archived_at = NULL WHERE id = p_student_id;
    UPDATE enrollments SET status = 'active'
     WHERE student_id = p_student_id AND status = 'archived';
    PERFORM fn_enroll_into_group_courses(p_student_id);
END
$$;

-- Replaces the 0006 version: the old group's courses are left with the same period rule as
-- fn_enroll_into_group_courses (current and future periods), so a future course of the old group
-- does not stay active.
CREATE OR REPLACE PROCEDURE sp_transfer_student(p_student_id integer, p_new_group_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old_group integer;
    v_archived  timestamptz;
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: переводить студентов может только администратор';
    END IF;

    SELECT group_id, archived_at INTO v_old_group, v_archived
      FROM students WHERE id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент % не найден', p_student_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM groups WHERE id = p_new_group_id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: группа % не найдена', p_new_group_id;
    END IF;
    IF v_archived IS NOT NULL THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент в архиве, сначала восстановите студента';
    END IF;
    IF v_old_group = p_new_group_id THEN
        RAISE EXCEPTION 'SU_SAME_GROUP: студент уже состоит в этой группе';
    END IF;

    -- Leave the courses of the old group in the current and future periods...
    UPDATE enrollments e SET status = 'dropped'
      FROM teacher_subjects ts
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE e.student_id = p_student_id
       AND e.status = 'active'
       AND e.course_id = ts.id
       AND ts.group_id = v_old_group
       AND p.ends_on >= CURRENT_DATE;

    -- ...and change the group: trg_student_auto_enroll_group enrolls into the new group's courses
    -- (fn_enroll_into_group_courses).
    UPDATE students SET group_id = p_new_group_id WHERE id = p_student_id;
END
$$;

REVOKE EXECUTE ON PROCEDURE sp_restore_student(integer) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_transfer_student(integer, integer) FROM PUBLIC;

-- ================================================================ B. guards
-- ---------------------------------------------------------------- users: role and status
-- Only an administrator sets the role or the status of an account. Without an actor (self-
-- registration) only a pending student or teacher may be inserted. Other columns (the password
-- hash of a reset, the display name) are not checked here. The owner (seed) is not checked.
CREATE FUNCTION user_role_status_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF fn_actor_role() IS NOT DISTINCT FROM 'admin' THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' AND fn_current_actor() IS NULL AND NEW.status = 'pending'
       AND (SELECT code FROM roles WHERE id = NEW.role_id) IN ('student', 'teacher') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'SU_FORBIDDEN: роль и статус учётной записи задаёт только администратор';
END
$$;

CREATE TRIGGER trg_user_role_status_insert BEFORE INSERT ON users
    FOR EACH ROW WHEN (current_user <> 'su_owner')
    EXECUTE FUNCTION user_role_status_guard();
CREATE TRIGGER trg_user_role_status_update BEFORE UPDATE OF role_id, status ON users
    FOR EACH ROW WHEN (current_user <> 'su_owner'
                       AND (OLD.role_id IS DISTINCT FROM NEW.role_id
                            OR OLD.status IS DISTINCT FROM NEW.status))
    EXECUTE FUNCTION user_role_status_guard();

-- ---------------------------------------------------------------- permission helper
-- Replaces the 0003 version: the teacher card alone is not enough, the account must still have
-- the teacher role (a demoted teacher loses the course). Administrators are checked separately.
CREATE OR REPLACE FUNCTION fn_teacher_can_grade(p_user_id integer, p_course_id integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
          FROM teacher_subjects ts
          JOIN teachers t ON t.id = ts.teacher_id
          JOIN users u ON u.id = t.user_id
          JOIN roles r ON r.id = u.role_id
         WHERE ts.id = p_course_id AND t.user_id = p_user_id AND r.code = 'teacher'
    )
$$;

-- ---------------------------------------------------------------- journal deletes
-- A grade or an attendance mark is deleted by the course teacher or an administrator, like it is
-- written. A lesson delete cascades to its attendance: the lesson row is already gone then, so
-- only an administrator passes (lessons are administered anyway).
CREATE FUNCTION grade_delete_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_require_actor();
BEGIN
    IF fn_actor_role() IS DISTINCT FROM 'admin' AND NOT fn_teacher_can_grade(actor, OLD.course_id) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: удалять оценки может только преподаватель этого курса или администратор';
    END IF;
    RETURN OLD;
END
$$;

CREATE TRIGGER trg_grade_delete_check BEFORE DELETE ON grades
    FOR EACH ROW EXECUTE FUNCTION grade_delete_check();

CREATE FUNCTION attendance_delete_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_require_actor();
BEGIN
    IF fn_actor_role() IS DISTINCT FROM 'admin' AND NOT COALESCE(
        fn_teacher_can_grade(actor, (SELECT course_id FROM schedule WHERE id = OLD.lesson_id)), false) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: удалять отметки посещаемости может только преподаватель этого курса или администратор';
    END IF;
    RETURN OLD;
END
$$;

CREATE TRIGGER trg_attendance_delete_check BEFORE DELETE ON attendance
    FOR EACH ROW EXECUTE FUNCTION attendance_delete_check();

-- ---------------------------------------------------------------- course reassignment
-- A course is "teacher × subject × group × period": enrollments, journal and exams hang on the
-- group and the period, so only the teacher may change. A new teacher must be free at every
-- lesson of the course (the same overlap rule as trg_schedule_conflict). Owner maintenance (FK
-- cascades run as the owner) is not checked.
CREATE FUNCTION course_assignment_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    tz    text := COALESCE((SELECT value FROM settings WHERE key = 'timezone'), 'Asia/Almaty');
    other record;
BEGIN
    IF NEW.group_id IS DISTINCT FROM OLD.group_id
       OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
       OR NEW.period_id IS DISTINCT FROM OLD.period_id THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: у назначения нельзя менять группу, дисциплину или семестр — создайте новое назначение';
    END IF;

    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
        SELECT sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at INTO other
          FROM schedule mine
          JOIN schedule o ON o.course_id <> NEW.id
                         AND o.starts_at < mine.ends_at AND mine.starts_at < o.ends_at
          JOIN teacher_subjects ts ON ts.id = o.course_id
          JOIN subjects sub ON sub.id = ts.subject_id
          JOIN groups g ON g.id = ts.group_id
         WHERE mine.course_id = NEW.id
           AND ts.teacher_id = NEW.teacher_id
         ORDER BY o.starts_at, o.id LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION 'SU_SCHEDULE_TEACHER_BUSY: преподаватель занят: «%», %, %–%',
                other.subject, other.grp,
                to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
                to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
        END IF;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_course_assignment BEFORE UPDATE ON teacher_subjects
    FOR EACH ROW WHEN (current_user <> 'su_owner')
    EXECUTE FUNCTION course_assignment_check();

-- ---------------------------------------------------------------- lesson course
-- Attendance and lesson grades belong to the lesson's course: once a lesson has them, it cannot
-- move to another course (the marks would silently count for that course).
CREATE FUNCTION lesson_course_locked() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM attendance WHERE lesson_id = OLD.id)
       OR EXISTS (SELECT 1 FROM grades WHERE lesson_id = OLD.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: по занятию уже есть посещаемость или оценки, перенести его на другой курс нельзя';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_lesson_course_locked BEFORE UPDATE OF course_id ON schedule
    FOR EACH ROW WHEN (current_user <> 'su_owner' AND OLD.course_id IS DISTINCT FROM NEW.course_id)
    EXECUTE FUNCTION lesson_course_locked();

-- ---------------------------------------------------------------- exam-linked grades
-- Replaces the 0008 version: a direct write to an exam-linked grade needs an actor (no anonymous
-- su_app edits of its comment or author). The engine writes as the owner and is skipped by the
-- trigger's WHEN, so fn_close_expired_attempts still works under any (or no) reader's actor.
CREATE OR REPLACE FUNCTION grade_exam_actor_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_require_actor();
BEGIN
    IF fn_actor_role() IS DISTINCT FROM 'admin'
       AND NOT COALESCE(fn_teacher_can_grade(actor, NEW.course_id), false) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: итоговую оценку за экзамен может менять только преподаватель курса или администратор';
    END IF;
    RETURN NEW;
END
$$;

-- ================================================================ C. exam deadlines
-- now() is the start of the transaction: a transaction opened before the deadline could still
-- answer (and finish as 'finished') after it. Both decisions read the wall clock after the
-- attempt row is locked.

-- Replaces the 0005 version (only the deadline check changed).
CREATE OR REPLACE FUNCTION exam_answer_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.result_id ELSE NEW.result_id END;
    r   exam_results%ROWTYPE;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.result_id IS DISTINCT FROM OLD.result_id THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: ответ нельзя перенести в другую попытку';
    END IF;
    -- Same row lock as fn_finalize_attempt: answers and finishing (and parallel answers) serialise.
    SELECT * INTO r FROM exam_results WHERE id = rid FOR UPDATE;
    IF r.status IS DISTINCT FROM 'in_progress' OR clock_timestamp() > r.deadline_at THEN
        RAISE EXCEPTION 'SU_EXAM_CLOSED: попытка завершена или время вышло';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM students WHERE id = r.student_id AND user_id = fn_require_actor()) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: отвечать может только студент, начавший попытку';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM questions WHERE id = NEW.question_id AND exam_id = r.exam_id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: вопрос не относится к этому тесту';
    END IF;
    IF (SELECT type FROM questions WHERE id = NEW.question_id) = 'single' AND EXISTS (
        SELECT 1 FROM exam_result_answers
         WHERE result_id = NEW.result_id AND question_id = NEW.question_id
           AND id IS DISTINCT FROM NEW.id
    ) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: в вопросе с одним вариантом можно выбрать только один ответ';
    END IF;
    RETURN NEW;
END
$$;

-- Replaces the 0005 version: 'finished' vs 'expired' (and finished_at) are decided by the wall
-- clock read after the lock; p_now is only a lower bound (callers pass now()).
CREATE OR REPLACE FUNCTION fn_finalize_attempt(p_result_id integer, p_now timestamptz) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r       exam_results%ROWTYPE;
    e       exams%ROWTYPE;
    v_now   timestamptz;
    v_total numeric;
    v_got   numeric;
    v_score numeric(5,2);
BEGIN
    SELECT * INTO r FROM exam_results WHERE id = p_result_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: попытка не найдена';
    END IF;
    IF r.status <> 'in_progress' THEN
        RETURN r.score_percent;
    END IF;
    v_now := GREATEST(p_now, clock_timestamp());
    SELECT * INTO e FROM exams WHERE id = r.exam_id;

    SELECT COALESCE(sum(q.points), 0),
           COALESCE(sum(q.points) FILTER (WHERE
               ARRAY(SELECT a.id FROM answers a
                      WHERE a.question_id = q.id AND a.is_correct ORDER BY a.id)
             = ARRAY(SELECT x.answer_id FROM exam_result_answers x
                      WHERE x.result_id = r.id AND x.question_id = q.id ORDER BY x.answer_id)), 0)
      INTO v_total, v_got
      FROM questions q
     WHERE q.exam_id = r.exam_id;
    v_score := CASE WHEN v_total = 0 THEN 0 ELSE round(v_got / v_total * 100, 2) END;

    UPDATE exam_results
       SET status        = CASE WHEN v_now > r.deadline_at THEN 'expired' ELSE 'finished' END,
           finished_at   = LEAST(v_now, r.deadline_at),
           score_percent = v_score,
           passed        = v_score >= e.pass_percent
     WHERE id = r.id;

    IF e.kind = 'exam' AND EXISTS (
        SELECT 1 FROM enrollments
         WHERE student_id = r.student_id AND course_id = e.course_id AND status = 'active'
    ) THEN
        INSERT INTO grades (course_id, student_id, kind, value, exam_result_id, created_by)
        VALUES (e.course_id, r.student_id, 'final', fn_exam_grade(v_score, e.pass_percent), r.id,
                e.created_by)
        ON CONFLICT (student_id, course_id) WHERE kind = 'final'
        DO UPDATE SET value = EXCLUDED.value, exam_result_id = EXCLUDED.exam_result_id
              WHERE grades.value < EXCLUDED.value;
    END IF;
    RETURN v_score;
END
$$;

REVOKE EXECUTE ON FUNCTION fn_finalize_attempt(integer, timestamptz) FROM PUBLIC;

-- Final review of wave 2 (M4): archiving an archived student and restoring a non-archived one no longer
-- succeed silently. A stale card (second tab) now gets a clear refusal instead of a toast that claims
-- an action which did nothing. Everything else is as in 0006 (archive) and 0010 (restore).
-- CREATE OR REPLACE keeps the owner, SECURITY DEFINER and the EXECUTE grants.

CREATE OR REPLACE PROCEDURE sp_archive_student(p_student_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_archived timestamptz;
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: архивировать студентов может только администратор';
    END IF;

    SELECT archived_at INTO v_archived FROM students WHERE id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент % не найден', p_student_id;
    END IF;
    IF v_archived IS NOT NULL THEN
        RAISE EXCEPTION 'SU_ALREADY_ARCHIVED: студент уже в архиве';
    END IF;

    UPDATE students SET archived_at = now() WHERE id = p_student_id;
    UPDATE enrollments SET status = 'archived'
     WHERE student_id = p_student_id AND status = 'active';
END
$$;

CREATE OR REPLACE PROCEDURE sp_restore_student(p_student_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_archived timestamptz;
    v_status   text;
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: восстанавливать студентов может только администратор';
    END IF;

    SELECT archived_at, status INTO v_archived, v_status
      FROM students WHERE id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент % не найден', p_student_id;
    END IF;
    IF v_archived IS NULL THEN
        RAISE EXCEPTION 'SU_NOT_ARCHIVED: студент не в архиве, восстанавливать нечего';
    END IF;

    UPDATE students SET archived_at = NULL WHERE id = p_student_id;
    UPDATE enrollments e
       SET status = CASE WHEN v_status = 'studying' OR p.ends_on < CURRENT_DATE
                         THEN 'active' ELSE 'dropped' END
      FROM teacher_subjects ts
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE e.student_id = p_student_id
       AND e.status = 'archived'
       AND e.course_id = ts.id;
    PERFORM fn_enroll_into_group_courses(p_student_id);
END
$$;

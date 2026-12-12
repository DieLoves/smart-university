-- Full removal of a student and of an account. Until now only the archive existed: the foreign
-- keys from enrollments, attendance, grades, grade_history and exam_results to students are
-- RESTRICT, and su_app may not delete grade_history at all. These two procedures are the only way
-- to remove such rows: SECURITY DEFINER, administrator only. The deletion itself stays in
-- audit_logs (the audit triggers write the removed rows with the administrator as the actor).
-- 0001-0019 stay untouched.

-- ---------------------------------------------------------------- a student card with everything on it
CREATE PROCEDURE sp_delete_student(p_student_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user integer;
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: удалять студентов может только администратор';
    END IF;

    SELECT user_id INTO v_user FROM students WHERE id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: студент не найден';
    END IF;

    -- Grades first: trg_grade_history writes a DELETE row for each, then the history goes.
    DELETE FROM grades WHERE student_id = p_student_id;
    DELETE FROM grade_history WHERE student_id = p_student_id;
    DELETE FROM exam_results WHERE student_id = p_student_id;   -- answers: ON DELETE CASCADE
    DELETE FROM attendance WHERE student_id = p_student_id;
    DELETE FROM enrollments WHERE student_id = p_student_id;
    DELETE FROM students WHERE id = p_student_id;               -- status history: CASCADE
    IF v_user IS NOT NULL THEN
        DELETE FROM users WHERE id = v_user;                     -- sessions, resets, notifications: CASCADE
    END IF;
END
$$;

-- ---------------------------------------------------------------- an account only
-- A linked student or teacher card stays, without an account (students/teachers.user_id SET NULL):
-- the card is the deanery's record, it is removed by sp_delete_student. Grades and tests keep
-- their author (grades/exams.created_by RESTRICT): such an account is blocked, not removed.
CREATE PROCEDURE sp_delete_user(p_user_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM fn_require_actor();
    IF fn_actor_role() IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: удалять пользователей может только администратор';
    END IF;
    IF p_user_id = fn_current_actor() THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя удалить собственную учётную запись';
    END IF;

    PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: пользователь не найден';
    END IF;
    IF EXISTS (SELECT 1 FROM grades WHERE created_by = p_user_id)
       OR EXISTS (SELECT 1 FROM exams WHERE created_by = p_user_id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: пользователь ставил оценки или создавал тесты, они останутся без автора — заблокируйте учётную запись вместо удаления';
    END IF;

    DELETE FROM users WHERE id = p_user_id;
END
$$;

REVOKE EXECUTE ON PROCEDURE sp_delete_student(integer) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_delete_user(integer) FROM PUBLIC;

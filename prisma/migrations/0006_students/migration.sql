-- Task 8: archive, restore and transfer of students as procedures.
-- The procedures never COMMIT: the caller's transaction decides (COMMIT or ROLLBACK).
-- Only an administrator may call them; EXECUTE is granted explicitly in 02_grants.sql.

CREATE PROCEDURE sp_archive_student(p_student_id integer)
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
        RETURN; -- already archived: nothing to do
    END IF;

    UPDATE students SET archived_at = now() WHERE id = p_student_id;
    UPDATE enrollments SET status = 'archived'
     WHERE student_id = p_student_id AND status = 'active';
END
$$;

CREATE PROCEDURE sp_restore_student(p_student_id integer)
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
END
$$;

CREATE PROCEDURE sp_transfer_student(p_student_id integer, p_new_group_id integer)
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

    -- Leave the courses of the old group in the current period...
    UPDATE enrollments e SET status = 'dropped'
      FROM teacher_subjects ts
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE e.student_id = p_student_id
       AND e.status = 'active'
       AND e.course_id = ts.id
       AND ts.group_id = v_old_group
       AND CURRENT_DATE BETWEEN p.starts_on AND p.ends_on;

    -- ...and change the group: trg_student_auto_enroll_group enrolls into the new courses.
    UPDATE students SET group_id = p_new_group_id WHERE id = p_student_id;
END
$$;

REVOKE EXECUTE ON PROCEDURE sp_archive_student(integer) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_restore_student(integer) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_transfer_student(integer, integer) FROM PUBLIC;

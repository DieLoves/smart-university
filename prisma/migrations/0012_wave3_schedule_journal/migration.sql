-- Wave 3 (schedule, journal, exams): who writes the schedule, attendance history, grade triggers
-- that ignore repeated writes of the same cell, one current grade per lesson and student.
-- 0001-0011 stay untouched; functions are replaced with CREATE OR REPLACE.

-- ================================================================ A. schedule write guard
-- Lessons are created and deleted by the administrator (fn_require_admin: the admin actor of the
-- web application or the su_admin login). The course teacher may change only the topic of a
-- lesson; anyone else is refused. A lesson with attendance or grades is never deleted (the FK
-- would silently drop attendance and detach grades): it is moved instead.
-- trg_lesson_course_locked (0009) and trg_schedule_conflict (0004) keep working as before.
CREATE FUNCTION schedule_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_current_actor();
BEGIN
    IF TG_OP = 'UPDATE'
       AND (fn_actor_role() IS DISTINCT FROM 'admin' AND session_user <> 'su_admin') THEN
        IF actor IS NULL OR NOT fn_teacher_can_grade(actor, OLD.course_id) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: менять занятие может только администратор или преподаватель этого курса';
        END IF;
        IF to_jsonb(NEW) - 'topic' IS DISTINCT FROM to_jsonb(OLD) - 'topic' THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: преподаватель может менять только тему занятия';
        END IF;
        RETURN NEW;
    END IF;

    PERFORM fn_require_admin();
    IF TG_OP = 'DELETE'
       AND (EXISTS (SELECT 1 FROM attendance WHERE lesson_id = OLD.id)
            OR EXISTS (SELECT 1 FROM grades WHERE lesson_id = OLD.id)) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: у занятия есть отметки посещаемости или оценки — удалить его нельзя, перенесите его';
    END IF;
    RETURN COALESCE(NEW, OLD);
END
$$;

REVOKE EXECUTE ON FUNCTION schedule_write_guard() FROM PUBLIC;

-- WHEN uses current_user like the guards of 0008-0010: the owner (seed, FK cascades) and our own
-- SECURITY DEFINER routines run as su_owner and are not checked.
CREATE TRIGGER trg_schedule_write_guard BEFORE INSERT OR UPDATE OR DELETE ON schedule
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION schedule_write_guard();

-- ================================================================ B. attendance audit
-- The history of a journal cell: who marked, changed or removed an attendance mark and when.
CREATE TRIGGER trg_audit_attendance AFTER INSERT OR UPDATE OR DELETE ON attendance
    FOR EACH ROW EXECUTE FUNCTION audit_row();

-- ================================================================ C. quieter grade triggers
-- Replaces the 0003 trigger: GPA changes only with a new grade or a changed value, so an edit of
-- the comment or a repeated write of the same value does not send "low GPA" again. WHEN may not
-- reference OLD in an INSERT trigger, hence two triggers on the same function.
DROP TRIGGER trg_low_gpa_notify ON grades;
CREATE TRIGGER trg_low_gpa_notify_ins AFTER INSERT ON grades
    FOR EACH ROW EXECUTE FUNCTION low_gpa_notify();
CREATE TRIGGER trg_low_gpa_notify_upd AFTER UPDATE OF value ON grades
    FOR EACH ROW WHEN (OLD.value IS DISTINCT FROM NEW.value) EXECUTE FUNCTION low_gpa_notify();

-- Replaces the 0003 version: an UPDATE that changes neither the value nor the comment is not a
-- change of the grade and leaves no history row. INSERT and DELETE are recorded as before.
CREATE OR REPLACE FUNCTION grade_history_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO grade_history (grade_id, student_id, course_id, operation,
                                   old_value, new_value, old_comment, new_comment, changed_by)
        VALUES (OLD.id, OLD.student_id, OLD.course_id, 'DELETE',
                OLD.value, NULL, OLD.comment, NULL, fn_current_actor());
    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.value IS NOT DISTINCT FROM OLD.value AND NEW.comment IS NOT DISTINCT FROM OLD.comment THEN
            RETURN NULL;
        END IF;
        INSERT INTO grade_history (grade_id, student_id, course_id, operation,
                                   old_value, new_value, old_comment, new_comment, changed_by)
        VALUES (NEW.id, NEW.student_id, NEW.course_id, 'UPDATE',
                OLD.value, NEW.value, OLD.comment, NEW.comment, fn_current_actor());
    ELSE
        INSERT INTO grade_history (grade_id, student_id, course_id, operation,
                                   old_value, new_value, old_comment, new_comment, changed_by)
        VALUES (NEW.id, NEW.student_id, NEW.course_id, 'INSERT',
                NULL, NEW.value, NULL, NEW.comment, fn_current_actor());
    END IF;
    RETURN NULL;
END
$$;

-- ================================================================ D. one current grade per lesson
-- A journal cell (lesson × student) holds at most one current grade; the journal updates it in
-- place. Mirrored in schema.prisma as @@unique(..., map: "grades_lesson_current_unique").
CREATE UNIQUE INDEX grades_lesson_current_unique ON grades (lesson_id, student_id)
    WHERE kind = 'current' AND lesson_id IS NOT NULL;

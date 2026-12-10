-- Follow-up to 0012 (already applied, not edited): the schedule guard speaks about the schedule
-- and fires before the conflict check.

-- Replaces the 0012 version. The administrator is the admin actor of the web application or the
-- su_admin login (the same test as fn_require_admin, whose message is about reference tables).
-- Any other session needs an actor (SU_NO_ACTOR otherwise). Lessons are created and deleted only
-- by the administrator; the course teacher may change only the topic. A lesson with attendance
-- or grades is never deleted: it is moved instead.
CREATE OR REPLACE FUNCTION schedule_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor    integer;
    is_admin boolean := session_user = 'su_admin';
BEGIN
    IF NOT is_admin THEN
        actor := fn_require_actor();
        is_admin := fn_actor_role() IS NOT DISTINCT FROM 'admin';
    END IF;

    IF NOT is_admin THEN
        IF TG_OP <> 'UPDATE' THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: расписание (добавлять и удалять занятия) меняет только администратор';
        END IF;
        IF NOT fn_teacher_can_grade(actor, OLD.course_id) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: менять занятие может только администратор или преподаватель этого курса';
        END IF;
        IF to_jsonb(NEW) - 'topic' IS DISTINCT FROM to_jsonb(OLD) - 'topic' THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: преподаватель может менять только тему занятия';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE'
       AND (EXISTS (SELECT 1 FROM attendance WHERE lesson_id = OLD.id)
            OR EXISTS (SELECT 1 FROM grades WHERE lesson_id = OLD.id)) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: у занятия есть отметки посещаемости или оценки — удалить его нельзя, перенесите его';
    END IF;
    RETURN COALESCE(NEW, OLD);
END
$$;

-- BEFORE triggers of one table fire in name order. trg_schedule_access_guard sorts before
-- trg_schedule_conflict (0004), so a teacher who moves a lesson into an occupied slot is refused
-- for lack of rights (SU_FORBIDDEN), not told about the conflict. Same timing, events and WHEN.
-- trg_lesson_course_locked (0009) still fires first; it refuses too (SU_FORBIDDEN).
DROP TRIGGER trg_schedule_write_guard ON schedule;
CREATE TRIGGER trg_schedule_access_guard BEFORE INSERT OR UPDATE OR DELETE ON schedule
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION schedule_write_guard();

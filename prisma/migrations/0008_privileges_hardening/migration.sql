-- Task 10 fix round: closes the gaps that real DBMS logins (su_teacher, su_admin, su_app) found.
-- Functions are replaced with CREATE OR REPLACE; 0001-0007 stay untouched.

-- ---------------------------------------------------------------- actor: teacher logins only
-- The db_login mapping is trusted only for members of su_teacher. Otherwise an administrator
-- login could map itself to a teacher row (UPDATE teachers SET db_login = 'su_admin') and
-- obtain an actor.
CREATE OR REPLACE FUNCTION fn_current_actor() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v text;
    uid integer;
BEGIN
    IF session_user IN ('su_app', 'su_owner') THEN
        v := NULLIF(current_setting('app.user_id', true), '');
        IF v IS NOT NULL THEN
            RETURN v::integer;
        END IF;
        RETURN NULL;
    END IF;
    IF NOT pg_has_role(session_user, 'su_teacher', 'MEMBER') THEN
        RETURN NULL;
    END IF;
    SELECT t.user_id INTO uid FROM teachers t WHERE t.db_login = session_user;
    RETURN uid;
END
$$;

-- ---------------------------------------------------------------- grades
-- Replaces the 0005 version. New: the plain branch pins created_by to the actor (INSERT) and makes it immutable (UPDATE), except
-- for administrators.
CREATE OR REPLACE FUNCTION grade_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer;
    is_admin boolean;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.course_id IS DISTINCT FROM OLD.course_id
                          OR NEW.student_id IS DISTINCT FROM OLD.student_id
                          OR (OLD.exam_result_id IS NOT NULL AND NEW.exam_result_id IS NULL)) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя переносить оценку на другой курс, другому студенту или отвязывать её от результата экзамена';
    END IF;
    IF NEW.exam_result_id IS NOT NULL THEN
        IF NEW.kind <> 'final' OR NOT EXISTS (
            SELECT 1
              FROM exam_results r JOIN exams e ON e.id = r.exam_id
             WHERE r.id = NEW.exam_result_id
               AND r.student_id = NEW.student_id
               AND e.course_id = NEW.course_id
               AND e.kind = 'exam'
               AND r.status IN ('finished', 'expired')
               AND NEW.value = fn_exam_grade(r.score_percent, e.pass_percent)
        ) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: итоговая оценка не соответствует завершённому экзамену этого студента по этому курсу';
        END IF;
        -- Who may write it directly is checked by trg_grade_exam_actor (see below); the engine's
        -- own writes run as the owner and must not depend on the reader's session.
        -- The engine only raises a final grade; lowering it stays with the course teacher or admin.
        IF TG_OP = 'UPDATE' AND NEW.value < OLD.value
           AND fn_actor_role() IS DISTINCT FROM 'admin'
           AND NOT COALESCE(fn_teacher_can_grade(fn_current_actor(), NEW.course_id), false) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: понизить итоговую оценку может только преподаватель курса или администратор';
        END IF;
    ELSE
        actor := fn_require_actor();
        is_admin := fn_actor_role() IS NOT DISTINCT FROM 'admin';
        IF NOT is_admin AND NOT fn_teacher_can_grade(actor, NEW.course_id) THEN
            RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: оценки может выставлять только преподаватель этого курса или администратор';
        END IF;
        IF NOT is_admin THEN
            IF TG_OP = 'INSERT' AND NEW.created_by IS DISTINCT FROM actor THEN
                RAISE EXCEPTION 'SU_FORBIDDEN: автором оценки может быть только выставляющий её пользователь';
            END IF;
            IF TG_OP = 'UPDATE' AND NEW.created_by IS DISTINCT FROM OLD.created_by THEN
                RAISE EXCEPTION 'SU_FORBIDDEN: автора оценки может менять только администратор';
            END IF;
        END IF;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM enrollments
         WHERE student_id = NEW.student_id AND course_id = NEW.course_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'SU_NOT_ENROLLED: студент не записан на этот курс';
    END IF;
    RETURN NEW;
END
$$;

-- Direct writes to an exam-linked grade: only an administrator or the course teacher (or no actor
-- at all). The student of the result gets no exception: he must not edit his own grade.
-- WHEN uses current_user like the guards below: the exam engine runs as the owner inside its
-- SECURITY DEFINER routines (fn_close_expired_attempts may be called by any reader), so it skips this.
CREATE FUNCTION grade_exam_actor_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_current_actor();
BEGIN
    IF actor IS NOT NULL AND fn_actor_role() IS DISTINCT FROM 'admin'
       AND NOT COALESCE(fn_teacher_can_grade(actor, NEW.course_id), false) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: итоговую оценку за экзамен может менять только преподаватель курса или администратор';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_grade_exam_actor BEFORE INSERT OR UPDATE ON grades
    FOR EACH ROW WHEN (current_user <> 'su_owner' AND NEW.exam_result_id IS NOT NULL)
    EXECUTE FUNCTION grade_exam_actor_check();

-- ---------------------------------------------------------------- notifications
-- Outside our own SECURITY DEFINER routines (low-GPA notice, owner seed: current_user is the owner
-- there) a notification is checked. WHEN is evaluated in the caller's context, where current_user
-- is still the real role; inside a SECURITY DEFINER trigger function it would always be the owner.
-- INSERT: the sender is the actor; only a teacher writes, and only to students enrolled in
-- his own courses. UPDATE: only the recipient, only read_at. Administrators are unrestricted.
CREATE FUNCTION notification_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_require_actor();
    arole text := fn_actor_role();
BEGIN
    IF arole IS NOT DISTINCT FROM 'admin' THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.sender_user_id IS DISTINCT FROM actor THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: отправителем уведомления может быть только действующий пользователь';
        END IF;
        IF arole IS DISTINCT FROM 'teacher' THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: уведомления может отправлять только преподаватель или администратор';
        END IF;
        IF NOT EXISTS (
            SELECT 1
              FROM students s
              JOIN enrollments e ON e.student_id = s.id AND e.status = 'active'
              JOIN teacher_subjects ts ON ts.id = e.course_id
              JOIN teachers t ON t.id = ts.teacher_id
             WHERE s.user_id = NEW.recipient_user_id AND t.user_id = actor
        ) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: преподаватель может писать только студентам своих курсов';
        END IF;
    ELSE
        IF actor IS DISTINCT FROM OLD.recipient_user_id
           OR (to_jsonb(NEW) - 'read_at') IS DISTINCT FROM (to_jsonb(OLD) - 'read_at') THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: уведомление может только отметить прочитанным его получатель';
        END IF;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_notification_guard BEFORE INSERT OR UPDATE ON notifications
    FOR EACH ROW WHEN (current_user <> 'su_owner')
    EXECUTE FUNCTION notification_guard();

-- ---------------------------------------------------------------- students: archive and group
-- archived_at and group_id change only through sp_archive_student / sp_restore_student /
-- sp_transfer_student (they also fix enrollments). current_user is deliberate here and in WHEN:
-- inside those SECURITY DEFINER procedures it is su_owner, while session_user would still be the
-- caller. For a direct UPDATE by su_app/su_admin it is that login, so the write is refused.
CREATE FUNCTION student_protected_fields() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'SU_FORBIDDEN: архив и группу студента меняют только процедуры sp_archive_student, sp_restore_student и sp_transfer_student';
END
$$;

CREATE TRIGGER trg_student_protected_fields BEFORE UPDATE OF archived_at, group_id ON students
    FOR EACH ROW WHEN (current_user <> 'su_owner'
                       AND (OLD.archived_at IS DISTINCT FROM NEW.archived_at
                            OR OLD.group_id IS DISTINCT FROM NEW.group_id))
    EXECUTE FUNCTION student_protected_fields();

-- A student cannot be inserted already archived either (WHEN cannot mention OLD on INSERT).
CREATE TRIGGER trg_student_protected_insert BEFORE INSERT ON students
    FOR EACH ROW WHEN (current_user <> 'su_owner' AND NEW.archived_at IS NOT NULL)
    EXECUTE FUNCTION student_protected_fields();

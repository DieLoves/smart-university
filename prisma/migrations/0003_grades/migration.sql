-- Task 5: who may grade whom, grade history, GPA / attendance functions, low-GPA notifications.

INSERT INTO settings (key, value) VALUES ('gpa_threshold', '3.0') ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- helpers
CREATE FUNCTION fn_teacher_can_grade(p_user_id integer, p_course_id integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
          FROM teacher_subjects ts
          JOIN teachers t ON t.id = ts.teacher_id
         WHERE ts.id = p_course_id AND t.user_id = p_user_id
    )
$$;

CREATE FUNCTION fn_student_gpa(p_student_id integer) RETURNS numeric(3,2)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT round(avg(value), 2)::numeric(3,2) FROM grades WHERE student_id = p_student_id
$$;

CREATE FUNCTION fn_course_avg(p_student_id integer, p_course_id integer) RETURNS numeric(3,2)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT round(avg(value), 2)::numeric(3,2)
      FROM grades WHERE student_id = p_student_id AND course_id = p_course_id
$$;

-- (present + late) / (present + late + absent); excused lessons are not counted.
CREATE FUNCTION fn_attendance_percent(p_student_id integer, p_course_id integer DEFAULT NULL)
RETURNS numeric(5,2)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT CASE WHEN count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')) = 0 THEN NULL
                ELSE round(100.0 * count(*) FILTER (WHERE a.status IN ('present', 'late'))
                           / count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')), 2)
           END::numeric(5,2)
      FROM attendance a
      JOIN schedule s ON s.id = a.lesson_id
     WHERE a.student_id = p_student_id
       AND (p_course_id IS NULL OR s.course_id = p_course_id)
$$;

-- ---------------------------------------------------------------- write rules
CREATE FUNCTION grade_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.course_id IS DISTINCT FROM OLD.course_id
                          OR NEW.student_id IS DISTINCT FROM OLD.student_id
                          OR NEW.exam_result_id IS DISTINCT FROM OLD.exam_result_id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя переносить оценку на другой курс, другому студенту или к другому результату экзамена';
    END IF;
    IF NEW.exam_result_id IS NOT NULL THEN
        -- Written by the exam functions (Task 7); the result must be finished and match.
        IF NOT EXISTS (
            SELECT 1
              FROM exam_results r JOIN exams e ON e.id = r.exam_id
             WHERE r.id = NEW.exam_result_id
               AND r.student_id = NEW.student_id
               AND e.course_id = NEW.course_id
               AND r.status <> 'in_progress'
        ) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: результат экзамена не относится к этому студенту и курсу или ещё не завершён';
        END IF;
    ELSE
        actor := fn_require_actor();
        IF fn_actor_role() IS DISTINCT FROM 'admin'
           AND NOT fn_teacher_can_grade(actor, NEW.course_id) THEN
            RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: оценки может выставлять только преподаватель этого курса или администратор';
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

CREATE TRIGGER trg_grade_check BEFORE INSERT OR UPDATE ON grades
    FOR EACH ROW EXECUTE FUNCTION grade_check();

CREATE FUNCTION attendance_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer := fn_require_actor();
    v_course integer;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.lesson_id IS DISTINCT FROM OLD.lesson_id
                          OR NEW.student_id IS DISTINCT FROM OLD.student_id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя переносить отметку посещаемости на другое занятие или другому студенту';
    END IF;
    SELECT course_id INTO v_course FROM schedule WHERE id = NEW.lesson_id;
    IF fn_actor_role() IS DISTINCT FROM 'admin'
       AND NOT fn_teacher_can_grade(actor, v_course) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: посещаемость может отмечать только преподаватель этого курса или администратор';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM enrollments
         WHERE student_id = NEW.student_id AND course_id = v_course AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'SU_NOT_ENROLLED: студент не записан на этот курс';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_attendance_check BEFORE INSERT OR UPDATE ON attendance
    FOR EACH ROW EXECUTE FUNCTION attendance_check();

-- ---------------------------------------------------------------- history
CREATE FUNCTION grade_history_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO grade_history (grade_id, student_id, course_id, operation,
                                   old_value, new_value, old_comment, new_comment, changed_by)
        VALUES (OLD.id, OLD.student_id, OLD.course_id, 'DELETE',
                OLD.value, NULL, OLD.comment, NULL, fn_current_actor());
    ELSIF TG_OP = 'UPDATE' THEN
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

CREATE TRIGGER trg_grade_history AFTER INSERT OR UPDATE OR DELETE ON grades
    FOR EACH ROW EXECUTE FUNCTION grade_history_row();

-- ---------------------------------------------------------------- low GPA
CREATE FUNCTION low_gpa_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_gpa numeric;
    v_threshold numeric;
    v_user integer;
BEGIN
    SELECT value::numeric INTO v_threshold FROM settings WHERE key = 'gpa_threshold';
    v_gpa := fn_student_gpa(NEW.student_id);
    IF v_threshold IS NULL OR v_gpa IS NULL OR v_gpa >= v_threshold THEN
        RETURN NULL;
    END IF;
    SELECT user_id INTO v_user FROM students WHERE id = NEW.student_id;
    IF v_user IS NULL THEN
        RETURN NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM notifications
         WHERE recipient_user_id = v_user AND kind = 'low_gpa'
           AND created_at > now() - interval '24 hours'
    ) THEN
        RETURN NULL;
    END IF;
    INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body)
    VALUES (v_user, fn_current_actor(), 'low_gpa', 'Низкий средний балл',
            format('Ваш средний балл %s ниже порога %s. Обратитесь к преподавателю или куратору.',
                   to_char(v_gpa, 'FM0.00'), to_char(v_threshold, 'FM0.00')));
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_low_gpa_notify AFTER INSERT OR UPDATE ON grades
    FOR EACH ROW EXECUTE FUNCTION low_gpa_notify();

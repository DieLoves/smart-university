-- Wave 2 (administration): reference tables are written only by an administrator, restore
-- follows the student status, rating and debts follow the status, control form is a closed list.
-- Functions and views are replaced with CREATE OR REPLACE; 0001-0009 stay untouched.

-- ================================================================ A. admin-only reference tables
-- Passes for the administrator behind the actor (the web application) and for the su_admin login
-- (the DBMS administrator in psql/pgAdmin, who has no actor). session_user, not current_user:
-- inside this SECURITY DEFINER function current_user is always the owner.
CREATE FUNCTION fn_require_admin() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF fn_actor_role() IS NOT DISTINCT FROM 'admin' OR session_user = 'su_admin' THEN
        RETURN;
    END IF;
    RAISE EXCEPTION 'SU_FORBIDDEN: изменять справочники может только администратор';
END
$$;

CREATE FUNCTION admin_only_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM fn_require_admin();
    RETURN COALESCE(NEW, OLD);
END
$$;

REVOKE EXECUTE ON FUNCTION fn_require_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION admin_only_write() FROM PUBLIC;

-- WHEN uses current_user like the guards of 0008/0009: the owner (seed, FK cascades) and our own
-- SECURITY DEFINER routines (sp_archive/restore/transfer_student, auto-enrollment) run as
-- su_owner and are not checked. enrollments are not guarded: the auto-enrollment triggers own them.
CREATE TRIGGER trg_admin_only_faculties BEFORE INSERT OR UPDATE OR DELETE ON faculties
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_specialties BEFORE INSERT OR UPDATE OR DELETE ON specialties
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_groups BEFORE INSERT OR UPDATE OR DELETE ON groups
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_subjects BEFORE INSERT OR UPDATE OR DELETE ON subjects
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_classrooms BEFORE INSERT OR UPDATE OR DELETE ON classrooms
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_academic_periods BEFORE INSERT OR UPDATE OR DELETE ON academic_periods
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_curricula BEFORE INSERT OR UPDATE OR DELETE ON curricula
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_curriculum_subjects BEFORE INSERT OR UPDATE OR DELETE ON curriculum_subjects
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_teacher_subjects BEFORE INSERT OR UPDATE OR DELETE ON teacher_subjects
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_teachers BEFORE INSERT OR UPDATE OR DELETE ON teachers
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();
CREATE TRIGGER trg_admin_only_students BEFORE INSERT OR UPDATE OR DELETE ON students
    FOR EACH ROW WHEN (current_user <> 'su_owner') EXECUTE FUNCTION admin_only_write();

-- ================================================================ B. restore follows the status
-- Replaces the 0009 version. An archived row becomes active again only if the student is studying
-- or the course's period has already ended (history). A student who stopped studying while in
-- the archive (expelled, graduated, academic leave) is dropped from the current and future
-- courses — the same result as trg_student_status_enrollment for a non-archived student.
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
        RETURN; -- not archived: nothing to do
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

-- ================================================================ C. reports follow the status
-- Replaces the 0007 version (same columns): only studying, non-archived students are ranked.
-- v_top10_students reads this view and follows it.
CREATE OR REPLACE VIEW v_student_rating AS
SELECT t.student_id, t.full_name, t.group_name, t.gpa,
       RANK() OVER (ORDER BY t.gpa DESC) AS rank
  FROM (
    SELECT st.id AS student_id,
           st.last_name || ' ' || st.first_name || coalesce(' ' || st.middle_name, '') AS full_name,
           g.name AS group_name,
           fn_student_gpa(st.id) AS gpa
      FROM students st
      JOIN groups g ON g.id = st.group_id
     WHERE st.archived_at IS NULL AND st.status = 'studying'
  ) t
 WHERE t.gpa IS NOT NULL;

-- Replaces the 0007 version (same columns): debts belong to students who still study or are on
-- academic leave; expelled and graduated students have none.
CREATE OR REPLACE VIEW v_academic_debts AS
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
       AND st.status IN ('studying', 'academic_leave')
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

-- ================================================================ D. control form
ALTER TABLE curriculum_subjects ADD CONSTRAINT curriculum_subjects_control_form_check
    CHECK (control_form IN ('экзамен', 'зачёт', 'дифференцированный зачёт'));

-- Task 4: acting user context, audit log, student status history, updated_at, auto-enrollment.

-- ---------------------------------------------------------------- actor context
-- Trusted connections (the web app, the owner) pass the acting user in app.user_id.
-- Teacher logins t_* are mapped through teachers.db_login = session_user.
-- session_user is used on purpose: inside SECURITY DEFINER current_user is the owner.
CREATE FUNCTION fn_current_actor() RETURNS integer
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
    SELECT t.user_id INTO uid FROM teachers t WHERE t.db_login = session_user;
    RETURN uid;
END
$$;

CREATE FUNCTION fn_require_actor() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    uid integer := fn_current_actor();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'SU_NO_ACTOR: не задан действующий пользователь';
    END IF;
    RETURN uid;
END
$$;

CREATE FUNCTION fn_actor_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT r.code
      FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = fn_current_actor()
$$;

-- ---------------------------------------------------------------- audit
CREATE FUNCTION audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    o jsonb;
    n jsonb;
    rid integer;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        o := to_jsonb(OLD) - 'password_hash';
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        n := to_jsonb(NEW) - 'password_hash';
    END IF;
    rid := COALESCE(n ->> 'id', o ->> 'id')::integer;
    INSERT INTO audit_logs (actor_user_id, db_user, table_name, operation, record_id, old_data, new_data)
    VALUES (fn_current_actor(), session_user, TG_TABLE_NAME, TG_OP, rid, o, n);
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_audit_users AFTER INSERT OR UPDATE OR DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_students AFTER INSERT OR UPDATE OR DELETE ON students
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_teachers AFTER INSERT OR UPDATE OR DELETE ON teachers
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_grades AFTER INSERT OR UPDATE OR DELETE ON grades
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_schedule AFTER INSERT OR UPDATE OR DELETE ON schedule
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_teacher_subjects AFTER INSERT OR UPDATE OR DELETE ON teacher_subjects
    FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER trg_audit_enrollments AFTER INSERT OR UPDATE OR DELETE ON enrollments
    FOR EACH ROW EXECUTE FUNCTION audit_row();

-- ---------------------------------------------------------------- status history
CREATE FUNCTION student_status_history_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        INSERT INTO student_status_history (student_id, old_status, new_status, changed_by)
        VALUES (NEW.id, OLD.status, NEW.status, fn_current_actor());
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_student_status_history AFTER UPDATE OF status ON students
    FOR EACH ROW EXECUTE FUNCTION student_status_history_row();

-- ---------------------------------------------------------------- updated_at
-- Raw SQL writes do not go through Prisma's @updatedAt.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_students_updated_at BEFORE UPDATE ON students
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_grades_updated_at BEFORE UPDATE ON grades
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- auto-enrollment
-- A new course enrolls every non-archived studying student of the group.
-- A dropped enrollment is re-activated; archived rows are never touched.
CREATE FUNCTION course_auto_enroll() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    INSERT INTO enrollments (student_id, course_id)
    SELECT s.id, NEW.id
      FROM students s
     WHERE s.group_id = NEW.group_id
       AND s.status = 'studying'
       AND s.archived_at IS NULL
    ON CONFLICT (student_id, course_id)
        DO UPDATE SET status = 'active' WHERE enrollments.status = 'dropped';
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_course_auto_enroll AFTER INSERT ON teacher_subjects
    FOR EACH ROW EXECUTE FUNCTION course_auto_enroll();

-- A student entering a group is enrolled in the group's courses of the current period.
CREATE FUNCTION student_auto_enroll() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.status <> 'studying' OR NEW.archived_at IS NOT NULL THEN
        RETURN NULL;
    END IF;
    INSERT INTO enrollments (student_id, course_id)
    SELECT NEW.id, ts.id
      FROM teacher_subjects ts
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE ts.group_id = NEW.group_id
       AND CURRENT_DATE BETWEEN p.starts_on AND p.ends_on
    ON CONFLICT (student_id, course_id)
        DO UPDATE SET status = 'active' WHERE enrollments.status = 'dropped';
    RETURN NULL;
END
$$;

-- UPDATE OF fires when the column is merely listed in SET, so filter on a real change.
CREATE TRIGGER trg_student_auto_enroll AFTER INSERT ON students
    FOR EACH ROW EXECUTE FUNCTION student_auto_enroll();
CREATE TRIGGER trg_student_auto_enroll_group AFTER UPDATE OF group_id ON students
    FOR EACH ROW WHEN (OLD.group_id IS DISTINCT FROM NEW.group_id)
    EXECUTE FUNCTION student_auto_enroll();

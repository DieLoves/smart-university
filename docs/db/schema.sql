--
-- PostgreSQL database dump
--

\restrict ccGxrU1F6AAXY2Bb2nm4JYb1FiNKnN276drmOC6Su47gA70G8Dirw29RUFHB3G5

-- Dumped from database version 17.11 (Debian 17.11-1.pgdg13+2)
-- Dumped by pg_dump version 17.11 (Debian 17.11-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- *not* creating schema, since initdb creates it


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS '';


--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;


--
-- Name: EXTENSION pg_trgm; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pg_trgm IS 'text similarity measurement and index searching based on trigrams';


--
-- Name: admin_only_write(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_only_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    PERFORM fn_require_admin();
    RETURN COALESCE(NEW, OLD);
END
$$;


--
-- Name: attendance_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.attendance_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: attendance_delete_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.attendance_delete_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: audit_row(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_row() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: course_assignment_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.course_assignment_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: course_auto_enroll(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.course_auto_enroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: exam_answer_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exam_answer_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: exam_author_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exam_author_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    actor    integer := fn_require_actor();
    is_admin boolean := fn_actor_role() IS NOT DISTINCT FROM 'admin';
    j        jsonb;
    v_exam   integer;
    v_course integer;
    v_tried  boolean := false;
    v_published boolean := false;
BEGIN
    -- Both the old and the new row are checked, so nothing can be moved out of or into a course.
    FOREACH j IN ARRAY ARRAY[to_jsonb(OLD), to_jsonb(NEW)] LOOP
        CONTINUE WHEN j IS NULL;
        IF TG_TABLE_NAME = 'exams' THEN
            v_exam := (j ->> 'id')::integer;
            v_course := (j ->> 'course_id')::integer;
        ELSE
            v_exam := COALESCE((j ->> 'exam_id')::integer,
                               (SELECT exam_id FROM questions WHERE id = (j ->> 'question_id')::integer));
            SELECT course_id INTO v_course FROM exams WHERE id = v_exam;
            CONTINUE WHEN NOT FOUND;  -- the parent is being deleted (cascade) and was checked itself
            v_published := v_published OR EXISTS (SELECT 1 FROM exams WHERE id = v_exam AND published_at IS NOT NULL);
        END IF;
        IF NOT is_admin AND NOT fn_teacher_can_grade(actor, v_course) THEN
            RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: тесты курса может составлять только его преподаватель или администратор';
        END IF;
        PERFORM pg_advisory_xact_lock(7001, v_exam);
        v_tried := v_tried OR EXISTS (SELECT 1 FROM exam_results WHERE exam_id = v_exam);
    END LOOP;

    IF TG_TABLE_NAME <> 'exams' THEN
        IF v_tried THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: по этому тесту уже есть попытки, вопросы и ответы менять нельзя';
        END IF;
        IF v_published THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: тест опубликован — чтобы изменить вопросы, снимите его с публикации';
        END IF;
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF v_tried THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: по этому тесту уже есть попытки, удалить его нельзя';
        END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.created_by IS DISTINCT FROM actor AND NOT is_admin THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: автором теста может быть только тот, кто его создаёт';
        END IF;
    ELSE
        IF NEW.created_by IS DISTINCT FROM OLD.created_by AND NOT is_admin THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: сменить автора теста может только администратор';
        END IF;
        IF v_tried AND (NEW.course_id IS DISTINCT FROM OLD.course_id
                     OR NEW.kind IS DISTINCT FROM OLD.kind
                     OR NEW.pass_percent IS DISTINCT FROM OLD.pass_percent
                     OR NEW.duration_min IS DISTINCT FROM OLD.duration_min
                     OR (NEW.max_attempts IS NOT NULL
                         AND (OLD.max_attempts IS NULL OR NEW.max_attempts < OLD.max_attempts))) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: по этому тесту уже есть попытки, менять курс, вид, порог, длительность или уменьшать число попыток нельзя';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.published_at IS NOT NULL AND NEW.published_at IS NULL AND v_tried THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: по этому тесту уже есть попытки — снять его с публикации нельзя';
    END IF;

    -- Publishing: at least one question; every question has a correct answer, 'single' exactly one.
    IF NEW.published_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.published_at IS NULL) THEN
        IF NOT EXISTS (SELECT 1 FROM questions WHERE exam_id = NEW.id) OR EXISTS (
            SELECT 1
              FROM questions q
              CROSS JOIN LATERAL (SELECT count(*) AS n FROM answers a
                                   WHERE a.question_id = q.id AND a.is_correct) c
             WHERE q.exam_id = NEW.id
               AND (c.n = 0 OR (q.type = 'single' AND c.n <> 1))
        ) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: нельзя опубликовать: нужен хотя бы один вопрос, у каждого вопроса — верный ответ, у вопроса с одним вариантом — ровно один';
        END IF;
    END IF;
    RETURN NEW;
END
$$;


--
-- Name: fn_actor_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_actor_role() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    SELECT r.code
      FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = fn_current_actor()
$$;


--
-- Name: fn_attendance_percent(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attendance_percent(p_student_id integer, p_course_id integer DEFAULT NULL::integer) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    SELECT CASE WHEN count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')) = 0 THEN NULL
                ELSE round(100.0 * count(*) FILTER (WHERE a.status IN ('present', 'late'))
                           / count(*) FILTER (WHERE a.status IN ('present', 'late', 'absent')), 2)
           END::numeric(5,2)
      FROM attendance a
      JOIN schedule s ON s.id = a.lesson_id
     WHERE a.student_id = p_student_id
       AND (p_course_id IS NULL OR s.course_id = p_course_id)
$$;


--
-- Name: fn_close_expired_attempts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_close_expired_attempts() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    v_id integer;
    n    integer := 0;
BEGIN
    FOR v_id IN
        SELECT id FROM exam_results
         WHERE status = 'in_progress' AND deadline_at < now()
         ORDER BY id
    LOOP
        PERFORM fn_finalize_attempt(v_id, now());
        n := n + 1;
    END LOOP;
    RETURN n;
END
$$;


--
-- Name: fn_course_avg(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_course_avg(p_student_id integer, p_course_id integer) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    SELECT round(avg(value), 2)::numeric(3,2)
      FROM grades WHERE student_id = p_student_id AND course_id = p_course_id
$$;


--
-- Name: fn_current_actor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_current_actor() RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: fn_enroll_into_group_courses(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_enroll_into_group_courses(p_student_id integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: fn_exam_grade(numeric, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_exam_grade(p_score numeric, p_pass_percent integer) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT CASE WHEN p_score IS NULL OR p_score < p_pass_percent THEN 2
                WHEN p_score >= 85 THEN 5
                WHEN p_score >= 70 THEN 4
                ELSE 3
           END
$$;


--
-- Name: fn_finalize_attempt(integer, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_finalize_attempt(p_result_id integer, p_now timestamp with time zone) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: fn_require_actor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_require_actor() RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    uid integer := fn_current_actor();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'SU_NO_ACTOR: не задан действующий пользователь';
    END IF;
    RETURN uid;
END
$$;


--
-- Name: fn_require_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_require_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    IF fn_actor_role() IS NOT DISTINCT FROM 'admin' OR session_user = 'su_admin' THEN
        RETURN;
    END IF;
    RAISE EXCEPTION 'SU_FORBIDDEN: изменять справочники может только администратор';
END
$$;


--
-- Name: fn_schedule_conflicts(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_schedule_conflicts(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS TABLE(lesson_id integer, other_lesson_id integer, kind text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    WITH l AS (
        SELECT s.id, s.classroom_id, s.starts_at, s.ends_at, ts.teacher_id, ts.group_id
          FROM schedule s JOIN teacher_subjects ts ON ts.id = s.course_id
         WHERE s.starts_at < p_to AND p_from < s.ends_at
    )
    SELECT a.id, b.id, k.kind
      FROM l a
      JOIN l b ON a.id < b.id AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at
      CROSS JOIN LATERAL (VALUES
          ('teacher', a.teacher_id = b.teacher_id),
          ('room',    a.classroom_id = b.classroom_id),
          ('group',   a.group_id = b.group_id)
      ) AS k(kind, hit)
     WHERE k.hit
     ORDER BY 1, 2, 3
$$;


--
-- Name: fn_student_gpa(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_student_gpa(p_student_id integer) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    SELECT round(avg(value), 2)::numeric(3,2) FROM grades WHERE student_id = p_student_id
$$;


--
-- Name: fn_teacher_can_grade(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_teacher_can_grade(p_user_id integer, p_course_id integer) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    SELECT EXISTS (
        SELECT 1
          FROM teacher_subjects ts
          JOIN teachers t ON t.id = ts.teacher_id
          JOIN users u ON u.id = t.user_id
          JOIN roles r ON r.id = u.role_id
         WHERE ts.id = p_course_id AND t.user_id = p_user_id AND r.code = 'teacher'
    )
$$;


--
-- Name: grade_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.grade_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: grade_delete_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.grade_delete_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    actor integer := fn_require_actor();
BEGIN
    IF fn_actor_role() IS DISTINCT FROM 'admin' AND NOT fn_teacher_can_grade(actor, OLD.course_id) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: удалять оценки может только преподаватель этого курса или администратор';
    END IF;
    RETURN OLD;
END
$$;


--
-- Name: grade_exam_actor_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.grade_exam_actor_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: grade_history_row(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.grade_history_row() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: lesson_course_locked(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lesson_course_locked() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM attendance WHERE lesson_id = OLD.id)
       OR EXISTS (SELECT 1 FROM grades WHERE lesson_id = OLD.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: по занятию уже есть посещаемость или оценки, перенести его на другой курс нельзя';
    END IF;
    RETURN NEW;
END
$$;


--
-- Name: low_gpa_notify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.low_gpa_notify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: notification_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: schedule_write_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.schedule_write_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;


--
-- Name: sp_archive_student(integer); Type: PROCEDURE; Schema: public; Owner: -
--

CREATE PROCEDURE public.sp_archive_student(IN p_student_id integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: sp_finish_attempt(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_finish_attempt(p_result_id integer) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    actor integer := fn_require_actor();
BEGIN
    IF fn_actor_role() IS DISTINCT FROM 'admin' AND NOT EXISTS (
        SELECT 1 FROM exam_results r JOIN students s ON s.id = r.student_id
         WHERE r.id = p_result_id AND s.user_id = actor
    ) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: завершить попытку может только её студент';
    END IF;
    RETURN fn_finalize_attempt(p_result_id, now());
END
$$;


--
-- Name: sp_restore_student(integer); Type: PROCEDURE; Schema: public; Owner: -
--

CREATE PROCEDURE public.sp_restore_student(IN p_student_id integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: sp_start_exam(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_start_exam(p_exam_id integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    actor     integer := fn_require_actor();
    v_student integer;
    e         exams%ROWTYPE;
    v_id      integer;
    v_count   integer;
    v_last    integer;
BEGIN
    SELECT s.id INTO v_student FROM students s WHERE s.user_id = actor;
    IF fn_actor_role() IS DISTINCT FROM 'student' OR v_student IS NULL THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: начать тест может только студент';
    END IF;

    -- Authoring holds this lock exclusively: the exam and its key are stable from here on.
    PERFORM pg_advisory_xact_lock_shared(7001, p_exam_id);
    SELECT * INTO e FROM exams WHERE id = p_exam_id;
    IF NOT FOUND OR e.published_at IS NULL OR e.published_at > now()
       OR now() < e.opens_at OR now() >= e.closes_at THEN
        RAISE EXCEPTION 'SU_EXAM_NOT_OPEN: тест не опубликован или сейчас закрыт';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM enrollments
         WHERE student_id = v_student AND course_id = e.course_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'SU_NOT_ENROLLED: студент не записан на этот курс';
    END IF;

    -- One start at a time per student and exam (single-bigint key space, separate from 7001).
    PERFORM pg_advisory_xact_lock((p_exam_id::bigint << 32) | v_student);

    -- Lazy close: an abandoned attempt is scored now, at its deadline.
    PERFORM fn_finalize_attempt(r.id, now())
       FROM exam_results r
      WHERE r.exam_id = p_exam_id AND r.student_id = v_student
        AND r.status = 'in_progress' AND r.deadline_at < now();

    SELECT id INTO v_id
      FROM exam_results
     WHERE exam_id = p_exam_id AND student_id = v_student AND status = 'in_progress'
     ORDER BY attempt_no DESC LIMIT 1;
    IF FOUND THEN
        RETURN v_id;
    END IF;

    SELECT count(*), COALESCE(max(attempt_no), 0) INTO v_count, v_last
      FROM exam_results WHERE exam_id = p_exam_id AND student_id = v_student;
    IF v_count >= e.max_attempts THEN
        RAISE EXCEPTION 'SU_EXAM_ATTEMPTS_EXCEEDED: попытки закончились (%)', e.max_attempts;
    END IF;

    INSERT INTO exam_results (exam_id, student_id, attempt_no, started_at, deadline_at)
    VALUES (p_exam_id, v_student, v_last + 1, now(),
            LEAST(now() + make_interval(mins => e.duration_min), e.closes_at))
    RETURNING id INTO v_id;
    RETURN v_id;
END
$$;


--
-- Name: sp_transfer_student(integer, integer); Type: PROCEDURE; Schema: public; Owner: -
--

CREATE PROCEDURE public.sp_transfer_student(IN p_student_id integer, IN p_new_group_id integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: student_auto_enroll(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.student_auto_enroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    PERFORM fn_enroll_into_group_courses(NEW.id);
    RETURN NULL;
END
$$;


--
-- Name: student_protected_fields(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.student_protected_fields() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    RAISE EXCEPTION 'SU_FORBIDDEN: архив и группу студента меняют только процедуры sp_archive_student, sp_restore_student и sp_transfer_student';
END
$$;


--
-- Name: student_status_enrollment(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.student_status_enrollment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: student_status_history_row(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.student_status_history_row() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        INSERT INTO student_status_history (student_id, old_status, new_status, changed_by)
        VALUES (NEW.id, OLD.status, NEW.status, fn_current_actor());
    END IF;
    RETURN NULL;
END
$$;


--
-- Name: trg_schedule_conflict_fn(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_schedule_conflict_fn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    tz        text := COALESCE((SELECT value FROM settings WHERE key = 'timezone'), 'Asia/Almaty');
    me        teacher_subjects%ROWTYPE;
    other     record;
BEGIN
    SELECT * INTO me FROM teacher_subjects WHERE id = NEW.course_id;

    -- teacher
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND ts.teacher_id = me.teacher_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_TEACHER_BUSY: преподаватель занят: «%», %, %–%',
            other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    -- classroom
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at,
           (SELECT name FROM classrooms WHERE id = NEW.classroom_id) AS room INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND o.classroom_id = NEW.classroom_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_ROOM_BUSY: аудитория «%» занята: «%», %, %–%',
            other.room, other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    -- group
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND ts.group_id = me.group_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_GROUP_BUSY: группа занята: «%», %, %–%',
            other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    RETURN NEW;
END
$$;


--
-- Name: user_activation_card_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_activation_card_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
    v_role text := (SELECT code FROM roles WHERE id = NEW.role_id);
BEGIN
    IF v_role = 'student' AND NOT EXISTS (SELECT 1 FROM students WHERE user_id = NEW.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: активировать студента можно только с привязанной карточкой';
    END IF;
    IF v_role = 'teacher' AND NOT EXISTS (SELECT 1 FROM teachers WHERE user_id = NEW.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: активировать преподавателя можно только с привязанной карточкой';
    END IF;
    RETURN NEW;
END
$$;


--
-- Name: user_blocked_drop_sessions(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_blocked_drop_sessions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    DELETE FROM sessions WHERE user_id = NEW.id;
    RETURN NULL;
END
$$;


--
-- Name: user_role_status_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_role_status_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: user_self_block_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_self_block_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    IF NEW.status <> 'active' AND OLD.id IS NOT DISTINCT FROM fn_current_actor() THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя заблокировать собственную учётную запись';
    END IF;
    RETURN NEW;
END
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


--
-- Name: academic_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_periods (
    id integer NOT NULL,
    year_start integer NOT NULL,
    term text NOT NULL,
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    CONSTRAINT academic_periods_dates_check CHECK ((ends_on > starts_on)),
    CONSTRAINT academic_periods_term_check CHECK ((term = ANY (ARRAY['fall'::text, 'spring'::text])))
);


--
-- Name: academic_periods_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.academic_periods_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: academic_periods_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.academic_periods_id_seq OWNED BY public.academic_periods.id;


--
-- Name: answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.answers (
    id integer NOT NULL,
    question_id integer NOT NULL,
    text text NOT NULL,
    is_correct boolean DEFAULT false NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: answers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.answers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: answers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.answers_id_seq OWNED BY public.answers.id;


--
-- Name: attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance (
    id integer NOT NULL,
    lesson_id integer NOT NULL,
    student_id integer NOT NULL,
    status text NOT NULL,
    comment text,
    CONSTRAINT attendance_status_check CHECK ((status = ANY (ARRAY['present'::text, 'absent'::text, 'late'::text, 'excused'::text])))
);


--
-- Name: attendance_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_id_seq OWNED BY public.attendance.id;


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id integer NOT NULL,
    actor_user_id integer,
    db_user text NOT NULL,
    table_name text NOT NULL,
    operation text NOT NULL,
    record_id integer,
    old_data jsonb,
    new_data jsonb,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT audit_logs_operation_check CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);


--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;


--
-- Name: classrooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.classrooms (
    id integer NOT NULL,
    name text NOT NULL,
    building text NOT NULL,
    capacity integer NOT NULL,
    CONSTRAINT classrooms_capacity_check CHECK ((capacity > 0))
);


--
-- Name: classrooms_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.classrooms_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: classrooms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.classrooms_id_seq OWNED BY public.classrooms.id;


--
-- Name: curricula; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curricula (
    id integer NOT NULL,
    specialty_id integer NOT NULL,
    semester_no integer NOT NULL,
    CONSTRAINT curricula_semester_no_check CHECK (((semester_no >= 1) AND (semester_no <= 8)))
);


--
-- Name: curricula_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.curricula_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: curricula_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.curricula_id_seq OWNED BY public.curricula.id;


--
-- Name: curriculum_subjects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curriculum_subjects (
    id integer NOT NULL,
    curriculum_id integer NOT NULL,
    subject_id integer NOT NULL,
    hours integer NOT NULL,
    credits integer NOT NULL,
    control_form text NOT NULL,
    CONSTRAINT curriculum_subjects_control_form_check CHECK ((control_form = ANY (ARRAY['экзамен'::text, 'зачёт'::text, 'дифференцированный зачёт'::text]))),
    CONSTRAINT curriculum_subjects_credits_check CHECK ((credits > 0)),
    CONSTRAINT curriculum_subjects_hours_check CHECK ((hours > 0))
);


--
-- Name: curriculum_subjects_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.curriculum_subjects_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: curriculum_subjects_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.curriculum_subjects_id_seq OWNED BY public.curriculum_subjects.id;


--
-- Name: enrollments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enrollments (
    id integer NOT NULL,
    student_id integer NOT NULL,
    course_id integer NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    enrolled_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT enrollments_status_check CHECK ((status = ANY (ARRAY['active'::text, 'dropped'::text, 'archived'::text])))
);


--
-- Name: enrollments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.enrollments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: enrollments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.enrollments_id_seq OWNED BY public.enrollments.id;


--
-- Name: exam_result_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exam_result_answers (
    id integer NOT NULL,
    result_id integer NOT NULL,
    question_id integer NOT NULL,
    answer_id integer NOT NULL
);


--
-- Name: exam_result_answers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exam_result_answers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exam_result_answers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exam_result_answers_id_seq OWNED BY public.exam_result_answers.id;


--
-- Name: exam_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exam_results (
    id integer NOT NULL,
    exam_id integer NOT NULL,
    student_id integer NOT NULL,
    attempt_no integer NOT NULL,
    started_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    deadline_at timestamp(6) with time zone NOT NULL,
    finished_at timestamp(6) with time zone,
    status text DEFAULT 'in_progress'::text NOT NULL,
    score_percent numeric(5,2),
    passed boolean,
    CONSTRAINT exam_results_attempt_no_check CHECK ((attempt_no > 0)),
    CONSTRAINT exam_results_score_check CHECK (((score_percent >= (0)::numeric) AND (score_percent <= (100)::numeric))),
    CONSTRAINT exam_results_status_check CHECK ((status = ANY (ARRAY['in_progress'::text, 'finished'::text, 'expired'::text])))
);


--
-- Name: exam_results_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exam_results_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exam_results_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exam_results_id_seq OWNED BY public.exam_results.id;


--
-- Name: exams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exams (
    id integer NOT NULL,
    course_id integer NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    description text,
    opens_at timestamp(6) with time zone,
    closes_at timestamp(6) with time zone,
    duration_min integer NOT NULL,
    max_attempts integer,
    pass_percent integer NOT NULL,
    published_at timestamp(6) with time zone,
    created_by integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT exams_duration_check CHECK ((duration_min > 0)),
    CONSTRAINT exams_exam_strict_check CHECK (((kind = 'test'::text) OR ((opens_at IS NOT NULL) AND (closes_at IS NOT NULL) AND (max_attempts IS NOT NULL)))),
    CONSTRAINT exams_kind_check CHECK ((kind = ANY (ARRAY['test'::text, 'exam'::text]))),
    CONSTRAINT exams_max_attempts_check CHECK ((max_attempts > 0)),
    CONSTRAINT exams_pass_percent_check CHECK (((pass_percent >= 0) AND (pass_percent <= 100))),
    CONSTRAINT exams_window_check CHECK ((closes_at > opens_at))
);


--
-- Name: exams_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exams_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exams_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exams_id_seq OWNED BY public.exams.id;


--
-- Name: faculties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.faculties (
    id integer NOT NULL,
    name text NOT NULL,
    code text NOT NULL
);


--
-- Name: faculties_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.faculties_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: faculties_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.faculties_id_seq OWNED BY public.faculties.id;


--
-- Name: grade_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grade_history (
    id integer NOT NULL,
    grade_id integer NOT NULL,
    student_id integer NOT NULL,
    course_id integer NOT NULL,
    operation text NOT NULL,
    old_value integer,
    new_value integer,
    old_comment text,
    new_comment text,
    changed_by integer,
    changed_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT grade_history_operation_check CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);


--
-- Name: grade_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grade_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grade_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grade_history_id_seq OWNED BY public.grade_history.id;


--
-- Name: grades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grades (
    id integer NOT NULL,
    course_id integer NOT NULL,
    student_id integer NOT NULL,
    lesson_id integer,
    kind text NOT NULL,
    value integer NOT NULL,
    comment text,
    exam_result_id integer,
    created_by integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT grades_kind_check CHECK ((kind = ANY (ARRAY['current'::text, 'control'::text, 'final'::text]))),
    CONSTRAINT grades_value_check CHECK (((value >= 2) AND (value <= 5)))
);


--
-- Name: grades_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grades_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grades_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grades_id_seq OWNED BY public.grades.id;


--
-- Name: groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.groups (
    id integer NOT NULL,
    specialty_id integer NOT NULL,
    name text NOT NULL,
    admission_year integer NOT NULL
);


--
-- Name: groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.groups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.groups_id_seq OWNED BY public.groups.id;


--
-- Name: login_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_history (
    id integer NOT NULL,
    user_id integer,
    email_attempted text NOT NULL,
    success boolean NOT NULL,
    reason text,
    ip text,
    user_agent text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: login_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_history_id_seq OWNED BY public.login_history.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id integer NOT NULL,
    recipient_user_id integer NOT NULL,
    sender_user_id integer,
    kind text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    read_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: password_resets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_resets (
    id integer NOT NULL,
    user_id integer NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    used_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: password_resets_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.password_resets_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: password_resets_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.password_resets_id_seq OWNED BY public.password_resets.id;


--
-- Name: questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.questions (
    id integer NOT NULL,
    exam_id integer NOT NULL,
    text text NOT NULL,
    type text NOT NULL,
    points integer NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT questions_points_check CHECK ((points > 0)),
    CONSTRAINT questions_type_check CHECK ((type = ANY (ARRAY['single'::text, 'multiple'::text])))
);


--
-- Name: questions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.questions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: questions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.questions_id_seq OWNED BY public.questions.id;


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    CONSTRAINT roles_code_check CHECK ((code = ANY (ARRAY['admin'::text, 'teacher'::text, 'student'::text])))
);


--
-- Name: roles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.roles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: roles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.roles_id_seq OWNED BY public.roles.id;


--
-- Name: schedule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule (
    id integer NOT NULL,
    course_id integer NOT NULL,
    classroom_id integer NOT NULL,
    starts_at timestamp(6) with time zone NOT NULL,
    ends_at timestamp(6) with time zone NOT NULL,
    topic text,
    CONSTRAINT schedule_ends_after_start CHECK ((ends_at > starts_at))
);


--
-- Name: schedule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.schedule_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: schedule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.schedule_id_seq OWNED BY public.schedule.id;


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id integer NOT NULL,
    token_hash text NOT NULL,
    user_id integer NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    ip text,
    user_agent text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: sessions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sessions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sessions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sessions_id_seq OWNED BY public.sessions.id;


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    key text NOT NULL,
    value text NOT NULL
);


--
-- Name: specialties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.specialties (
    id integer NOT NULL,
    faculty_id integer NOT NULL,
    name text NOT NULL,
    code text NOT NULL
);


--
-- Name: specialties_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.specialties_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: specialties_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.specialties_id_seq OWNED BY public.specialties.id;


--
-- Name: student_status_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_status_history (
    id integer NOT NULL,
    student_id integer NOT NULL,
    old_status text,
    new_status text NOT NULL,
    changed_by integer,
    changed_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: student_status_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.student_status_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: student_status_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.student_status_history_id_seq OWNED BY public.student_status_history.id;


--
-- Name: students; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.students (
    id integer NOT NULL,
    user_id integer,
    group_id integer NOT NULL,
    last_name text NOT NULL,
    first_name text NOT NULL,
    middle_name text,
    birth_date date NOT NULL,
    phone text NOT NULL,
    email text NOT NULL,
    card_no text NOT NULL,
    admission_year integer NOT NULL,
    status text DEFAULT 'studying'::text NOT NULL,
    archived_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT students_birth_date_check CHECK ((birth_date < CURRENT_DATE)),
    CONSTRAINT students_status_check CHECK ((status = ANY (ARRAY['studying'::text, 'academic_leave'::text, 'expelled'::text, 'graduated'::text])))
);


--
-- Name: students_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.students_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: students_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.students_id_seq OWNED BY public.students.id;


--
-- Name: subjects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subjects (
    id integer NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    credits integer NOT NULL,
    hours integer NOT NULL,
    CONSTRAINT subjects_credits_check CHECK ((credits > 0)),
    CONSTRAINT subjects_hours_check CHECK ((hours > 0))
);


--
-- Name: subjects_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.subjects_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: subjects_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.subjects_id_seq OWNED BY public.subjects.id;


--
-- Name: teacher_subjects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_subjects (
    id integer NOT NULL,
    teacher_id integer NOT NULL,
    subject_id integer NOT NULL,
    group_id integer NOT NULL,
    period_id integer NOT NULL,
    hours integer NOT NULL,
    CONSTRAINT teacher_subjects_hours_check CHECK ((hours > 0))
);


--
-- Name: teacher_subjects_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.teacher_subjects_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: teacher_subjects_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.teacher_subjects_id_seq OWNED BY public.teacher_subjects.id;


--
-- Name: teachers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teachers (
    id integer NOT NULL,
    user_id integer,
    last_name text NOT NULL,
    first_name text NOT NULL,
    middle_name text,
    phone text NOT NULL,
    email text NOT NULL,
    department text NOT NULL,
    "position" text NOT NULL,
    db_login text
);


--
-- Name: teachers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.teachers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: teachers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.teachers_id_seq OWNED BY public.teachers.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    role_id integer NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    display_name text NOT NULL,
    pending_card_no text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT users_email_lowercase_check CHECK ((email = lower(email))),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'blocked'::text])))
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: v_academic_debts; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_academic_debts AS
 WITH base AS (
         SELECT st.id AS student_id,
            (((st.last_name || ' '::text) || st.first_name) || COALESCE((' '::text || st.middle_name), ''::text)) AS full_name,
            g.name AS group_name,
            e.course_id,
            sj.name AS subject_name
           FROM ((((public.enrollments e
             JOIN public.students st ON ((st.id = e.student_id)))
             JOIN public.groups g ON ((g.id = st.group_id)))
             JOIN public.teacher_subjects ts ON ((ts.id = e.course_id)))
             JOIN public.subjects sj ON ((sj.id = ts.subject_id)))
          WHERE ((e.status = 'active'::text) AND (st.archived_at IS NULL) AND (st.status = ANY (ARRAY['studying'::text, 'academic_leave'::text])))
        )
 SELECT b.student_id,
    b.full_name,
    b.group_name,
    b.course_id,
    b.subject_name,
    'low_grade'::text AS reason
   FROM base b
  WHERE (public.fn_course_avg(b.student_id, b.course_id) < 3.0)
UNION ALL
 SELECT b.student_id,
    b.full_name,
    b.group_name,
    b.course_id,
    b.subject_name,
    'low_attendance'::text AS reason
   FROM base b
  WHERE (public.fn_attendance_percent(b.student_id, b.course_id) < (50)::numeric)
UNION ALL
 SELECT b.student_id,
    b.full_name,
    b.group_name,
    b.course_id,
    b.subject_name,
    'exam_failed'::text AS reason
   FROM base b
  WHERE (EXISTS ( SELECT 1
           FROM public.exams x
          WHERE ((x.course_id = b.course_id) AND (x.kind = 'exam'::text) AND (x.closes_at < now()) AND (NOT (EXISTS ( SELECT 1
                   FROM public.exam_results r
                  WHERE ((r.exam_id = x.id) AND (r.student_id = b.student_id) AND (r.status = ANY (ARRAY['finished'::text, 'expired'::text])) AND (r.passed IS TRUE))))))));


--
-- Name: v_attendance_stats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_attendance_stats AS
 SELECT ts.group_id,
    g.name AS group_name,
    ts.id AS course_id,
    sj.name AS subject_name,
    ( SELECT count(*) AS count
           FROM public.schedule s
          WHERE (s.course_id = ts.id)) AS lessons_count,
    ( SELECT (
                CASE
                    WHEN (count(*) FILTER (WHERE (a.status = ANY (ARRAY['present'::text, 'late'::text, 'absent'::text]))) = 0) THEN NULL::numeric
                    ELSE round(((100.0 * (count(*) FILTER (WHERE (a.status = ANY (ARRAY['present'::text, 'late'::text]))))::numeric) / (count(*) FILTER (WHERE (a.status = ANY (ARRAY['present'::text, 'late'::text, 'absent'::text]))))::numeric), 2)
                END)::numeric(5,2) AS round
           FROM ((public.attendance a
             JOIN public.schedule s ON ((s.id = a.lesson_id)))
             JOIN public.students st ON ((st.id = a.student_id)))
          WHERE ((s.course_id = ts.id) AND (st.archived_at IS NULL))) AS attendance_percent
   FROM ((public.teacher_subjects ts
     JOIN public.groups g ON ((g.id = ts.group_id)))
     JOIN public.subjects sj ON ((sj.id = ts.subject_id)));


--
-- Name: v_exam_results_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_exam_results_summary AS
 WITH done AS (
         SELECT r.exam_id,
            r.student_id,
            r.score_percent,
            r.passed
           FROM public.exam_results r
          WHERE (r.status = ANY (ARRAY['finished'::text, 'expired'::text]))
        ), per_student AS (
         SELECT done.exam_id,
            done.student_id,
            COALESCE(bool_or(done.passed), false) AS best_passed
           FROM done
          GROUP BY done.exam_id, done.student_id
        )
 SELECT id AS exam_id,
    title,
    kind,
    course_id,
    ( SELECT count(*) AS count
           FROM per_student p
          WHERE (p.exam_id = x.id)) AS students_count,
    ( SELECT count(*) AS count
           FROM done d
          WHERE (d.exam_id = x.id)) AS attempts_count,
    ( SELECT round(avg(d.score_percent), 2) AS round
           FROM done d
          WHERE (d.exam_id = x.id)) AS avg_score,
    ( SELECT round(((100.0 * (count(*) FILTER (WHERE p.best_passed))::numeric) / (NULLIF(count(*), 0))::numeric), 2) AS round
           FROM per_student p
          WHERE (p.exam_id = x.id)) AS pass_rate
   FROM public.exams x;


--
-- Name: v_schedule_full; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_schedule_full AS
 SELECT s.id AS lesson_id,
    s.starts_at,
    s.ends_at,
    s.course_id,
    ts.group_id,
    g.name AS group_name,
    sj.name AS subject_name,
    ts.teacher_id,
    (((t.last_name || ' '::text) || t.first_name) || COALESCE((' '::text || t.middle_name), ''::text)) AS teacher_name,
    s.classroom_id,
    cr.name AS classroom_name
   FROM (((((public.schedule s
     JOIN public.teacher_subjects ts ON ((ts.id = s.course_id)))
     JOIN public.groups g ON ((g.id = ts.group_id)))
     JOIN public.subjects sj ON ((sj.id = ts.subject_id)))
     JOIN public.teachers t ON ((t.id = ts.teacher_id)))
     JOIN public.classrooms cr ON ((cr.id = s.classroom_id)));


--
-- Name: v_student_card; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_student_card AS
 SELECT st.id AS student_id,
    (((st.last_name || ' '::text) || st.first_name) || COALESCE((' '::text || st.middle_name), ''::text)) AS full_name,
    st.card_no,
    g.id AS group_id,
    g.name AS group_name,
    sp.name AS specialty_name,
    f.id AS faculty_id,
    f.name AS faculty_name,
    st.status,
    st.admission_year,
    (st.archived_at IS NOT NULL) AS is_archived
   FROM (((public.students st
     JOIN public.groups g ON ((g.id = st.group_id)))
     JOIN public.specialties sp ON ((sp.id = g.specialty_id)))
     JOIN public.faculties f ON ((f.id = sp.faculty_id)));


--
-- Name: v_student_performance; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_student_performance AS
 SELECT e.student_id,
    e.course_id,
    sj.name AS subject_name,
    public.fn_course_avg(e.student_id, e.course_id) AS avg_grade,
    public.fn_attendance_percent(e.student_id, e.course_id) AS attendance_percent,
    ( SELECT gr.value
           FROM public.grades gr
          WHERE ((gr.student_id = e.student_id) AND (gr.course_id = e.course_id) AND (gr.kind = 'final'::text))) AS final_grade
   FROM ((public.enrollments e
     JOIN public.teacher_subjects ts ON ((ts.id = e.course_id)))
     JOIN public.subjects sj ON ((sj.id = ts.subject_id)));


--
-- Name: v_student_rating; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_student_rating AS
 SELECT student_id,
    full_name,
    group_name,
    gpa,
    rank() OVER (ORDER BY gpa DESC) AS rank
   FROM ( SELECT st.id AS student_id,
            (((st.last_name || ' '::text) || st.first_name) || COALESCE((' '::text || st.middle_name), ''::text)) AS full_name,
            g.name AS group_name,
            public.fn_student_gpa(st.id) AS gpa
           FROM (public.students st
             JOIN public.groups g ON ((g.id = st.group_id)))
          WHERE ((st.archived_at IS NULL) AND (st.status = 'studying'::text))) t
  WHERE (gpa IS NOT NULL);


--
-- Name: v_teacher_load; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_teacher_load AS
 SELECT t.id AS teacher_id,
    (((t.last_name || ' '::text) || t.first_name) || COALESCE((' '::text || t.middle_name), ''::text)) AS full_name,
    ts.period_id,
    count(*) AS courses_count,
    count(DISTINCT ts.group_id) AS groups_count,
    sum(ts.hours) AS hours_total
   FROM (public.teachers t
     JOIN public.teacher_subjects ts ON ((ts.teacher_id = t.id)))
  GROUP BY t.id, t.last_name, t.first_name, t.middle_name, ts.period_id;


--
-- Name: v_top10_students; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_top10_students AS
 SELECT student_id,
    full_name,
    group_name,
    gpa,
    rank
   FROM public.v_student_rating
  ORDER BY gpa DESC, full_name
 LIMIT 10;


--
-- Name: academic_periods id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_periods ALTER COLUMN id SET DEFAULT nextval('public.academic_periods_id_seq'::regclass);


--
-- Name: answers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers ALTER COLUMN id SET DEFAULT nextval('public.answers_id_seq'::regclass);


--
-- Name: attendance id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance ALTER COLUMN id SET DEFAULT nextval('public.attendance_id_seq'::regclass);


--
-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);


--
-- Name: classrooms id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classrooms ALTER COLUMN id SET DEFAULT nextval('public.classrooms_id_seq'::regclass);


--
-- Name: curricula id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula ALTER COLUMN id SET DEFAULT nextval('public.curricula_id_seq'::regclass);


--
-- Name: curriculum_subjects id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_subjects ALTER COLUMN id SET DEFAULT nextval('public.curriculum_subjects_id_seq'::regclass);


--
-- Name: enrollments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments ALTER COLUMN id SET DEFAULT nextval('public.enrollments_id_seq'::regclass);


--
-- Name: exam_result_answers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_result_answers ALTER COLUMN id SET DEFAULT nextval('public.exam_result_answers_id_seq'::regclass);


--
-- Name: exam_results id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_results ALTER COLUMN id SET DEFAULT nextval('public.exam_results_id_seq'::regclass);


--
-- Name: exams id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams ALTER COLUMN id SET DEFAULT nextval('public.exams_id_seq'::regclass);


--
-- Name: faculties id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faculties ALTER COLUMN id SET DEFAULT nextval('public.faculties_id_seq'::regclass);


--
-- Name: grade_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grade_history ALTER COLUMN id SET DEFAULT nextval('public.grade_history_id_seq'::regclass);


--
-- Name: grades id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades ALTER COLUMN id SET DEFAULT nextval('public.grades_id_seq'::regclass);


--
-- Name: groups id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.groups ALTER COLUMN id SET DEFAULT nextval('public.groups_id_seq'::regclass);


--
-- Name: login_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history ALTER COLUMN id SET DEFAULT nextval('public.login_history_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: password_resets id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets ALTER COLUMN id SET DEFAULT nextval('public.password_resets_id_seq'::regclass);


--
-- Name: questions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questions ALTER COLUMN id SET DEFAULT nextval('public.questions_id_seq'::regclass);


--
-- Name: roles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles ALTER COLUMN id SET DEFAULT nextval('public.roles_id_seq'::regclass);


--
-- Name: schedule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule ALTER COLUMN id SET DEFAULT nextval('public.schedule_id_seq'::regclass);


--
-- Name: sessions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions ALTER COLUMN id SET DEFAULT nextval('public.sessions_id_seq'::regclass);


--
-- Name: specialties id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.specialties ALTER COLUMN id SET DEFAULT nextval('public.specialties_id_seq'::regclass);


--
-- Name: student_status_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_status_history ALTER COLUMN id SET DEFAULT nextval('public.student_status_history_id_seq'::regclass);


--
-- Name: students id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students ALTER COLUMN id SET DEFAULT nextval('public.students_id_seq'::regclass);


--
-- Name: subjects id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects ALTER COLUMN id SET DEFAULT nextval('public.subjects_id_seq'::regclass);


--
-- Name: teacher_subjects id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects ALTER COLUMN id SET DEFAULT nextval('public.teacher_subjects_id_seq'::regclass);


--
-- Name: teachers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teachers ALTER COLUMN id SET DEFAULT nextval('public.teachers_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


--
-- Name: academic_periods academic_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_periods
    ADD CONSTRAINT academic_periods_pkey PRIMARY KEY (id);


--
-- Name: answers answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_pkey PRIMARY KEY (id);


--
-- Name: attendance attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: classrooms classrooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classrooms
    ADD CONSTRAINT classrooms_pkey PRIMARY KEY (id);


--
-- Name: curricula curricula_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_pkey PRIMARY KEY (id);


--
-- Name: curriculum_subjects curriculum_subjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_subjects
    ADD CONSTRAINT curriculum_subjects_pkey PRIMARY KEY (id);


--
-- Name: enrollments enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_pkey PRIMARY KEY (id);


--
-- Name: exam_result_answers exam_result_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_result_answers
    ADD CONSTRAINT exam_result_answers_pkey PRIMARY KEY (id);


--
-- Name: exam_results exam_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_pkey PRIMARY KEY (id);


--
-- Name: exams exams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_pkey PRIMARY KEY (id);


--
-- Name: faculties faculties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faculties
    ADD CONSTRAINT faculties_pkey PRIMARY KEY (id);


--
-- Name: grade_history grade_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grade_history
    ADD CONSTRAINT grade_history_pkey PRIMARY KEY (id);


--
-- Name: grades grades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_pkey PRIMARY KEY (id);


--
-- Name: groups groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.groups
    ADD CONSTRAINT groups_pkey PRIMARY KEY (id);


--
-- Name: login_history login_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history
    ADD CONSTRAINT login_history_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: password_resets password_resets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_pkey PRIMARY KEY (id);


--
-- Name: questions questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_pkey PRIMARY KEY (id);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: schedule schedule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule
    ADD CONSTRAINT schedule_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);


--
-- Name: specialties specialties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.specialties
    ADD CONSTRAINT specialties_pkey PRIMARY KEY (id);


--
-- Name: student_status_history student_status_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_status_history
    ADD CONSTRAINT student_status_history_pkey PRIMARY KEY (id);


--
-- Name: students students_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_pkey PRIMARY KEY (id);


--
-- Name: subjects subjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_pkey PRIMARY KEY (id);


--
-- Name: teacher_subjects teacher_subjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects
    ADD CONSTRAINT teacher_subjects_pkey PRIMARY KEY (id);


--
-- Name: teachers teachers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teachers
    ADD CONSTRAINT teachers_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: academic_periods_year_start_term_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_periods_year_start_term_key ON public.academic_periods USING btree (year_start, term);


--
-- Name: answers_id_question_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX answers_id_question_id_key ON public.answers USING btree (id, question_id);


--
-- Name: answers_question_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX answers_question_id_idx ON public.answers USING btree (question_id);


--
-- Name: attendance_lesson_id_student_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX attendance_lesson_id_student_id_key ON public.attendance USING btree (lesson_id, student_id);


--
-- Name: attendance_student_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_student_id_idx ON public.attendance USING btree (student_id);


--
-- Name: audit_logs_actor_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_actor_user_id_idx ON public.audit_logs USING btree (actor_user_id);


--
-- Name: audit_logs_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_created_at_idx ON public.audit_logs USING btree (created_at);


--
-- Name: classrooms_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX classrooms_name_key ON public.classrooms USING btree (name);


--
-- Name: curricula_specialty_id_semester_no_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX curricula_specialty_id_semester_no_key ON public.curricula USING btree (specialty_id, semester_no);


--
-- Name: curriculum_subjects_curriculum_id_subject_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX curriculum_subjects_curriculum_id_subject_id_key ON public.curriculum_subjects USING btree (curriculum_id, subject_id);


--
-- Name: curriculum_subjects_subject_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX curriculum_subjects_subject_id_idx ON public.curriculum_subjects USING btree (subject_id);


--
-- Name: enrollments_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX enrollments_course_id_idx ON public.enrollments USING btree (course_id);


--
-- Name: enrollments_student_id_course_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX enrollments_student_id_course_id_key ON public.enrollments USING btree (student_id, course_id);


--
-- Name: exam_result_answers_answer_id_question_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exam_result_answers_answer_id_question_id_idx ON public.exam_result_answers USING btree (answer_id, question_id);


--
-- Name: exam_result_answers_question_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exam_result_answers_question_id_idx ON public.exam_result_answers USING btree (question_id);


--
-- Name: exam_result_answers_result_id_answer_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exam_result_answers_result_id_answer_id_key ON public.exam_result_answers USING btree (result_id, answer_id);


--
-- Name: exam_results_exam_id_student_id_attempt_no_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exam_results_exam_id_student_id_attempt_no_key ON public.exam_results USING btree (exam_id, student_id, attempt_no);


--
-- Name: exam_results_student_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exam_results_student_id_idx ON public.exam_results USING btree (student_id);


--
-- Name: exams_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exams_course_id_idx ON public.exams USING btree (course_id);


--
-- Name: exams_created_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exams_created_by_idx ON public.exams USING btree (created_by);


--
-- Name: faculties_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX faculties_code_key ON public.faculties USING btree (code);


--
-- Name: faculties_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX faculties_name_key ON public.faculties USING btree (name);


--
-- Name: grade_history_changed_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grade_history_changed_by_idx ON public.grade_history USING btree (changed_by);


--
-- Name: grade_history_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grade_history_course_id_idx ON public.grade_history USING btree (course_id);


--
-- Name: grade_history_student_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grade_history_student_id_idx ON public.grade_history USING btree (student_id);


--
-- Name: grades_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grades_course_id_idx ON public.grades USING btree (course_id);


--
-- Name: grades_created_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grades_created_by_idx ON public.grades USING btree (created_by);


--
-- Name: grades_exam_result_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grades_exam_result_id_idx ON public.grades USING btree (exam_result_id);


--
-- Name: grades_final_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX grades_final_unique ON public.grades USING btree (student_id, course_id) WHERE (kind = 'final'::text);


--
-- Name: grades_lesson_current_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX grades_lesson_current_unique ON public.grades USING btree (lesson_id, student_id) WHERE ((kind = 'current'::text) AND (lesson_id IS NOT NULL));


--
-- Name: grades_lesson_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grades_lesson_id_idx ON public.grades USING btree (lesson_id);


--
-- Name: grades_student_id_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX grades_student_id_course_id_idx ON public.grades USING btree (student_id, course_id);


--
-- Name: groups_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX groups_name_key ON public.groups USING btree (name);


--
-- Name: groups_specialty_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX groups_specialty_id_idx ON public.groups USING btree (specialty_id);


--
-- Name: login_history_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX login_history_user_id_created_at_idx ON public.login_history USING btree (user_id, created_at);


--
-- Name: notifications_recipient_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_recipient_user_id_idx ON public.notifications USING btree (recipient_user_id);


--
-- Name: notifications_sender_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_sender_user_id_idx ON public.notifications USING btree (sender_user_id);


--
-- Name: password_resets_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX password_resets_token_hash_key ON public.password_resets USING btree (token_hash);


--
-- Name: password_resets_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX password_resets_user_id_idx ON public.password_resets USING btree (user_id);


--
-- Name: questions_exam_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX questions_exam_id_idx ON public.questions USING btree (exam_id);


--
-- Name: roles_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX roles_code_key ON public.roles USING btree (code);


--
-- Name: schedule_classroom_id_starts_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_classroom_id_starts_at_idx ON public.schedule USING btree (classroom_id, starts_at);


--
-- Name: schedule_course_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_course_id_idx ON public.schedule USING btree (course_id);


--
-- Name: schedule_starts_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_starts_at_idx ON public.schedule USING btree (starts_at);


--
-- Name: sessions_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sessions_token_hash_key ON public.sessions USING btree (token_hash);


--
-- Name: sessions_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sessions_user_id_idx ON public.sessions USING btree (user_id);


--
-- Name: specialties_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX specialties_code_key ON public.specialties USING btree (code);


--
-- Name: specialties_faculty_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX specialties_faculty_id_idx ON public.specialties USING btree (faculty_id);


--
-- Name: student_status_history_changed_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_status_history_changed_by_idx ON public.student_status_history USING btree (changed_by);


--
-- Name: student_status_history_student_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_status_history_student_id_idx ON public.student_status_history USING btree (student_id);


--
-- Name: students_card_no_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX students_card_no_key ON public.students USING btree (card_no);


--
-- Name: students_fio_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX students_fio_trgm_idx ON public.students USING gin ((((((last_name || ' '::text) || first_name) || ' '::text) || COALESCE(middle_name, ''::text))) public.gin_trgm_ops);


--
-- Name: students_group_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX students_group_id_idx ON public.students USING btree (group_id);


--
-- Name: students_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX students_user_id_key ON public.students USING btree (user_id);


--
-- Name: subjects_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX subjects_code_key ON public.subjects USING btree (code);


--
-- Name: subjects_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX subjects_name_key ON public.subjects USING btree (name);


--
-- Name: teacher_subjects_group_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX teacher_subjects_group_id_idx ON public.teacher_subjects USING btree (group_id);


--
-- Name: teacher_subjects_period_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX teacher_subjects_period_id_idx ON public.teacher_subjects USING btree (period_id);


--
-- Name: teacher_subjects_subject_id_group_id_period_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teacher_subjects_subject_id_group_id_period_id_key ON public.teacher_subjects USING btree (subject_id, group_id, period_id);


--
-- Name: teacher_subjects_teacher_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX teacher_subjects_teacher_id_idx ON public.teacher_subjects USING btree (teacher_id);


--
-- Name: teachers_db_login_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teachers_db_login_key ON public.teachers USING btree (db_login);


--
-- Name: teachers_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teachers_email_key ON public.teachers USING btree (email);


--
-- Name: teachers_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teachers_user_id_key ON public.teachers USING btree (user_id);


--
-- Name: users_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email);


--
-- Name: users_role_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_role_id_idx ON public.users USING btree (role_id);


--
-- Name: academic_periods trg_admin_only_academic_periods; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_academic_periods BEFORE INSERT OR DELETE OR UPDATE ON public.academic_periods FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: classrooms trg_admin_only_classrooms; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_classrooms BEFORE INSERT OR DELETE OR UPDATE ON public.classrooms FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: curricula trg_admin_only_curricula; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_curricula BEFORE INSERT OR DELETE OR UPDATE ON public.curricula FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: curriculum_subjects trg_admin_only_curriculum_subjects; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_curriculum_subjects BEFORE INSERT OR DELETE OR UPDATE ON public.curriculum_subjects FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: faculties trg_admin_only_faculties; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_faculties BEFORE INSERT OR DELETE OR UPDATE ON public.faculties FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: groups trg_admin_only_groups; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_groups BEFORE INSERT OR DELETE OR UPDATE ON public.groups FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: specialties trg_admin_only_specialties; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_specialties BEFORE INSERT OR DELETE OR UPDATE ON public.specialties FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: students trg_admin_only_students; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_students BEFORE INSERT OR DELETE OR UPDATE ON public.students FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: subjects trg_admin_only_subjects; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_subjects BEFORE INSERT OR DELETE OR UPDATE ON public.subjects FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: teacher_subjects trg_admin_only_teacher_subjects; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_teacher_subjects BEFORE INSERT OR DELETE OR UPDATE ON public.teacher_subjects FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: teachers trg_admin_only_teachers; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_only_teachers BEFORE INSERT OR DELETE OR UPDATE ON public.teachers FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.admin_only_write();


--
-- Name: answers trg_answer_author_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_answer_author_check BEFORE INSERT OR DELETE OR UPDATE ON public.answers FOR EACH ROW EXECUTE FUNCTION public.exam_author_check();


--
-- Name: attendance trg_attendance_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_attendance_check BEFORE INSERT OR UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.attendance_check();


--
-- Name: attendance trg_attendance_delete_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_attendance_delete_check BEFORE DELETE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.attendance_delete_check();


--
-- Name: attendance trg_audit_attendance; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_attendance AFTER INSERT OR DELETE OR UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: enrollments trg_audit_enrollments; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_enrollments AFTER INSERT OR DELETE OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: grades trg_audit_grades; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_grades AFTER INSERT OR DELETE OR UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: schedule trg_audit_schedule; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_schedule AFTER INSERT OR DELETE OR UPDATE ON public.schedule FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: students trg_audit_students; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_students AFTER INSERT OR DELETE OR UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: teacher_subjects trg_audit_teacher_subjects; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_teacher_subjects AFTER INSERT OR DELETE OR UPDATE ON public.teacher_subjects FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: teachers trg_audit_teachers; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_teachers AFTER INSERT OR DELETE OR UPDATE ON public.teachers FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: users trg_audit_users; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_users AFTER INSERT OR DELETE OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.audit_row();


--
-- Name: teacher_subjects trg_course_assignment; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_course_assignment BEFORE UPDATE ON public.teacher_subjects FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.course_assignment_check();


--
-- Name: teacher_subjects trg_course_auto_enroll; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_course_auto_enroll AFTER INSERT ON public.teacher_subjects FOR EACH ROW EXECUTE FUNCTION public.course_auto_enroll();


--
-- Name: exam_result_answers trg_exam_answer_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_exam_answer_guard BEFORE INSERT OR DELETE OR UPDATE ON public.exam_result_answers FOR EACH ROW EXECUTE FUNCTION public.exam_answer_guard();


--
-- Name: exams trg_exam_author_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_exam_author_check BEFORE INSERT OR DELETE OR UPDATE ON public.exams FOR EACH ROW EXECUTE FUNCTION public.exam_author_check();


--
-- Name: grades trg_grade_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_grade_check BEFORE INSERT OR UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION public.grade_check();


--
-- Name: grades trg_grade_delete_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_grade_delete_check BEFORE DELETE ON public.grades FOR EACH ROW EXECUTE FUNCTION public.grade_delete_check();


--
-- Name: grades trg_grade_exam_actor; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_grade_exam_actor BEFORE INSERT OR UPDATE ON public.grades FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND (new.exam_result_id IS NOT NULL))) EXECUTE FUNCTION public.grade_exam_actor_check();


--
-- Name: grades trg_grade_history; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_grade_history AFTER INSERT OR DELETE OR UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION public.grade_history_row();


--
-- Name: grades trg_grades_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_grades_updated_at BEFORE UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: schedule trg_lesson_course_locked; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lesson_course_locked BEFORE UPDATE OF course_id ON public.schedule FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND (old.course_id IS DISTINCT FROM new.course_id))) EXECUTE FUNCTION public.lesson_course_locked();


--
-- Name: grades trg_low_gpa_notify_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_low_gpa_notify_ins AFTER INSERT ON public.grades FOR EACH ROW EXECUTE FUNCTION public.low_gpa_notify();


--
-- Name: grades trg_low_gpa_notify_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_low_gpa_notify_upd AFTER UPDATE OF value ON public.grades FOR EACH ROW WHEN ((old.value IS DISTINCT FROM new.value)) EXECUTE FUNCTION public.low_gpa_notify();


--
-- Name: notifications trg_notification_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_notification_guard BEFORE INSERT OR UPDATE ON public.notifications FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.notification_guard();


--
-- Name: questions trg_question_author_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_question_author_check BEFORE INSERT OR DELETE OR UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION public.exam_author_check();


--
-- Name: schedule trg_schedule_access_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_schedule_access_guard BEFORE INSERT OR DELETE OR UPDATE ON public.schedule FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.schedule_write_guard();


--
-- Name: schedule trg_schedule_conflict; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_schedule_conflict BEFORE INSERT OR UPDATE OF course_id, classroom_id, starts_at, ends_at ON public.schedule FOR EACH ROW EXECUTE FUNCTION public.trg_schedule_conflict_fn();


--
-- Name: students trg_student_auto_enroll; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_auto_enroll AFTER INSERT ON public.students FOR EACH ROW EXECUTE FUNCTION public.student_auto_enroll();


--
-- Name: students trg_student_auto_enroll_group; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_auto_enroll_group AFTER UPDATE OF group_id ON public.students FOR EACH ROW WHEN ((old.group_id IS DISTINCT FROM new.group_id)) EXECUTE FUNCTION public.student_auto_enroll();


--
-- Name: students trg_student_protected_fields; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_protected_fields BEFORE UPDATE OF archived_at, group_id ON public.students FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND ((old.archived_at IS DISTINCT FROM new.archived_at) OR (old.group_id IS DISTINCT FROM new.group_id)))) EXECUTE FUNCTION public.student_protected_fields();


--
-- Name: students trg_student_protected_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_protected_insert BEFORE INSERT ON public.students FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND (new.archived_at IS NOT NULL))) EXECUTE FUNCTION public.student_protected_fields();


--
-- Name: students trg_student_status_enrollment; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_status_enrollment AFTER UPDATE OF status ON public.students FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION public.student_status_enrollment();


--
-- Name: students trg_student_status_history; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_student_status_history AFTER UPDATE OF status ON public.students FOR EACH ROW EXECUTE FUNCTION public.student_status_history_row();


--
-- Name: students trg_students_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_students_updated_at BEFORE UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: users trg_user_activation_card; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_activation_card BEFORE UPDATE OF status ON public.users FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND (old.status = 'pending'::text) AND (new.status = 'active'::text))) EXECUTE FUNCTION public.user_activation_card_guard();


--
-- Name: users trg_user_blocked_drop_sessions; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_blocked_drop_sessions AFTER UPDATE OF status ON public.users FOR EACH ROW WHEN (((new.status = 'blocked'::text) AND (old.status IS DISTINCT FROM new.status))) EXECUTE FUNCTION public.user_blocked_drop_sessions();


--
-- Name: users trg_user_role_status_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_role_status_insert BEFORE INSERT ON public.users FOR EACH ROW WHEN ((CURRENT_USER <> 'su_owner'::name)) EXECUTE FUNCTION public.user_role_status_guard();


--
-- Name: users trg_user_role_status_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_role_status_update BEFORE UPDATE OF role_id, status ON public.users FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND ((old.role_id IS DISTINCT FROM new.role_id) OR (old.status IS DISTINCT FROM new.status)))) EXECUTE FUNCTION public.user_role_status_guard();


--
-- Name: users trg_user_self_block; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_self_block BEFORE UPDATE OF status ON public.users FOR EACH ROW WHEN (((CURRENT_USER <> 'su_owner'::name) AND (old.status IS DISTINCT FROM new.status))) EXECUTE FUNCTION public.user_self_block_guard();


--
-- Name: users trg_users_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: answers answers_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.questions(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: attendance attendance_lesson_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES public.schedule(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: attendance attendance_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: audit_logs audit_logs_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: curricula curricula_specialty_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_specialty_id_fkey FOREIGN KEY (specialty_id) REFERENCES public.specialties(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: curriculum_subjects curriculum_subjects_curriculum_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_subjects
    ADD CONSTRAINT curriculum_subjects_curriculum_id_fkey FOREIGN KEY (curriculum_id) REFERENCES public.curricula(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: curriculum_subjects curriculum_subjects_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_subjects
    ADD CONSTRAINT curriculum_subjects_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: enrollments enrollments_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.teacher_subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: enrollments enrollments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exam_result_answers exam_result_answers_answer_id_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_result_answers
    ADD CONSTRAINT exam_result_answers_answer_id_question_id_fkey FOREIGN KEY (answer_id, question_id) REFERENCES public.answers(id, question_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exam_result_answers exam_result_answers_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_result_answers
    ADD CONSTRAINT exam_result_answers_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.questions(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exam_result_answers exam_result_answers_result_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_result_answers
    ADD CONSTRAINT exam_result_answers_result_id_fkey FOREIGN KEY (result_id) REFERENCES public.exam_results(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: exam_results exam_results_exam_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_exam_id_fkey FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exam_results exam_results_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exams exams_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.teacher_subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: exams exams_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: grade_history grade_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grade_history
    ADD CONSTRAINT grade_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: grade_history grade_history_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grade_history
    ADD CONSTRAINT grade_history_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.teacher_subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: grade_history grade_history_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grade_history
    ADD CONSTRAINT grade_history_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: grades grades_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.teacher_subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: grades grades_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: grades grades_exam_result_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_exam_result_id_fkey FOREIGN KEY (exam_result_id) REFERENCES public.exam_results(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: grades grades_lesson_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES public.schedule(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: grades grades_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: groups groups_specialty_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.groups
    ADD CONSTRAINT groups_specialty_id_fkey FOREIGN KEY (specialty_id) REFERENCES public.specialties(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: login_history login_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_history
    ADD CONSTRAINT login_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: notifications notifications_recipient_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: notifications notifications_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: password_resets password_resets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: questions questions_exam_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_exam_id_fkey FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule schedule_classroom_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule
    ADD CONSTRAINT schedule_classroom_id_fkey FOREIGN KEY (classroom_id) REFERENCES public.classrooms(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: schedule schedule_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule
    ADD CONSTRAINT schedule_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.teacher_subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: specialties specialties_faculty_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.specialties
    ADD CONSTRAINT specialties_faculty_id_fkey FOREIGN KEY (faculty_id) REFERENCES public.faculties(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: student_status_history student_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_status_history
    ADD CONSTRAINT student_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: student_status_history student_status_history_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_status_history
    ADD CONSTRAINT student_status_history_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: students students_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: students students_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: teacher_subjects teacher_subjects_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects
    ADD CONSTRAINT teacher_subjects_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: teacher_subjects teacher_subjects_period_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects
    ADD CONSTRAINT teacher_subjects_period_id_fkey FOREIGN KEY (period_id) REFERENCES public.academic_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: teacher_subjects teacher_subjects_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects
    ADD CONSTRAINT teacher_subjects_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: teacher_subjects teacher_subjects_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_subjects
    ADD CONSTRAINT teacher_subjects_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.teachers(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: teachers teachers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teachers
    ADD CONSTRAINT teachers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: users users_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- PostgreSQL database dump complete
--

\unrestrict ccGxrU1F6AAXY2Bb2nm4JYb1FiNKnN276drmOC6Su47gA70G8Dirw29RUFHB3G5


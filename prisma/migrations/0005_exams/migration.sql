-- Task 7: one engine for tests (kind='test') and exams (kind='exam').
-- A student starts an attempt (timer = LEAST(now() + duration, closes_at)), answers while the
-- attempt is open, finishes it (auto-scoring) — or the attempt is closed lazily after its
-- deadline (no cron). A finished exam writes the final grade; the best attempt wins.

-- An exam is strict: window and attempt limit are mandatory (a test may leave them open).
ALTER TABLE exams ADD CONSTRAINT exams_exam_strict_check
    CHECK (kind = 'test' OR (opens_at IS NOT NULL AND closes_at IS NOT NULL AND max_attempts IS NOT NULL));

-- Advisory lock (7001, exam_id): authoring takes it exclusively, sp_start_exam shared, so the
-- answer key cannot change under an attempt that is being created.

-- ---------------------------------------------------------------- grade mapping
-- Not passed → 2; otherwise ≥85 → 5, ≥70 → 4, else 3.
CREATE FUNCTION fn_exam_grade(p_score numeric, p_pass_percent integer) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p_score IS NULL OR p_score < p_pass_percent THEN 2
                WHEN p_score >= 85 THEN 5
                WHEN p_score >= 70 THEN 4
                ELSE 3
           END
$$;

-- ---------------------------------------------------------------- grades: exam path
-- Replaces the Task 5 version: a grade backed by an exam result must be the final grade of a
-- finished kind='exam' attempt of the same student and course, with exactly the mapped value.
-- exam_result_id may move to another such result (a better retry), never back to NULL.
CREATE OR REPLACE FUNCTION grade_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor integer;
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
        -- The engine only raises a final grade; lowering it stays with the course teacher or admin.
        IF TG_OP = 'UPDATE' AND NEW.value < OLD.value
           AND fn_actor_role() IS DISTINCT FROM 'admin'
           AND NOT COALESCE(fn_teacher_can_grade(fn_current_actor(), NEW.course_id), false) THEN
            RAISE EXCEPTION 'SU_FORBIDDEN: понизить итоговую оценку может только преподаватель курса или администратор';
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

-- ---------------------------------------------------------------- authoring
-- Exams, questions and answers are written by the course teacher or an admin; the author of a
-- new exam is the actor. Publishing needs a well-formed key. Once an exam has attempts, its
-- questions/answers are frozen and its grading parameters cannot change.
CREATE FUNCTION exam_author_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    actor    integer := fn_require_actor();
    is_admin boolean := fn_actor_role() IS NOT DISTINCT FROM 'admin';
    j        jsonb;
    v_exam   integer;
    v_course integer;
    v_tried  boolean := false;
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

CREATE TRIGGER trg_exam_author_check BEFORE INSERT OR UPDATE OR DELETE ON exams
    FOR EACH ROW EXECUTE FUNCTION exam_author_check();
CREATE TRIGGER trg_question_author_check BEFORE INSERT OR UPDATE OR DELETE ON questions
    FOR EACH ROW EXECUTE FUNCTION exam_author_check();
CREATE TRIGGER trg_answer_author_check BEFORE INSERT OR UPDATE OR DELETE ON answers
    FOR EACH ROW EXECUTE FUNCTION exam_author_check();

-- ---------------------------------------------------------------- answering
-- Only the attempt's student, only while it is open, only questions of that exam,
-- at most one selected answer for a 'single' question.
CREATE FUNCTION exam_answer_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.result_id ELSE NEW.result_id END;
    r   exam_results%ROWTYPE;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.result_id IS DISTINCT FROM OLD.result_id THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: ответ нельзя перенести в другую попытку';
    END IF;
    -- Same row lock as fn_finalize_attempt: answers and finishing (and parallel answers) serialise.
    SELECT * INTO r FROM exam_results WHERE id = rid FOR UPDATE;
    IF r.status IS DISTINCT FROM 'in_progress' OR now() > r.deadline_at THEN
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

CREATE TRIGGER trg_exam_answer_guard BEFORE INSERT OR UPDATE OR DELETE ON exam_result_answers
    FOR EACH ROW EXECUTE FUNCTION exam_answer_guard();

-- ---------------------------------------------------------------- finishing (internal)
-- Scores the attempt and closes it: 'finished', or 'expired' when p_now is past the deadline.
-- A question counts iff the selected answer set equals the correct answer set.
-- kind='exam' then writes/raises the final grade (best attempt wins, manual grade included).
-- Idempotent: an already closed attempt just returns its score.
CREATE FUNCTION fn_finalize_attempt(p_result_id integer, p_now timestamptz) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r       exam_results%ROWTYPE;
    e       exams%ROWTYPE;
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
       SET status        = CASE WHEN p_now > r.deadline_at THEN 'expired' ELSE 'finished' END,
           finished_at   = LEAST(p_now, r.deadline_at),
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

REVOKE EXECUTE ON FUNCTION fn_finalize_attempt(integer, timestamptz) FROM PUBLIC;

-- ---------------------------------------------------------------- public API
CREATE FUNCTION sp_start_exam(p_exam_id integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

CREATE FUNCTION sp_finish_attempt(p_result_id integer) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

-- Needs no actor: any read path may call it before showing results.
CREATE FUNCTION fn_close_expired_attempts() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

-- Only the web application runs the engine (02_grants.sql grants su_app); nobody else.
REVOKE EXECUTE ON FUNCTION sp_start_exam(integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION sp_finish_attempt(integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_close_expired_attempts() FROM PUBLIC;

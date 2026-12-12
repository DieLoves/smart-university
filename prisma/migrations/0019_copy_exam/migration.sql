-- Copying a test into other courses (2026-12-12): a teacher who teaches one subject in several groups
-- builds the test once and copies it. Each copy is an independent test of its course: same settings,
-- questions and answers in the same order; the author is the copier. A published source gives
-- published copies (the publish check of exam_author_check runs for each copy). All or nothing: one
-- refused course aborts the whole call.
-- SECURITY INVOKER: the inserts go through exam_author_check like any other authoring, so a course
-- the actor may not teach is refused there (SU_NOT_COURSE_TEACHER); the source is checked here.
CREATE FUNCTION sp_copy_exam(p_exam_id integer, p_course_ids integer[]) RETURNS integer[]
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    actor    integer := fn_require_actor();
    src      exams%ROWTYPE;
    v_course integer;
    v_exam   integer;
    v_qid    integer;
    q        questions%ROWTYPE;
    v_ids    integer[] := '{}';
BEGIN
    SELECT * INTO src FROM exams WHERE id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: тест не найден';
    END IF;
    IF fn_actor_role() IS DISTINCT FROM 'admin' AND NOT fn_teacher_can_grade(actor, src.course_id) THEN
        RAISE EXCEPTION 'SU_NOT_COURSE_TEACHER: копировать тест может только преподаватель его курса или администратор';
    END IF;
    IF COALESCE(cardinality(p_course_ids), 0) = 0 THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: выберите хотя бы один курс';
    END IF;
    IF src.course_id = ANY (p_course_ids) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: тест уже есть в этом курсе';
    END IF;

    FOR v_course IN SELECT DISTINCT c FROM unnest(p_course_ids) AS c ORDER BY c LOOP
        INSERT INTO exams (course_id, kind, title, description, opens_at, closes_at, duration_min,
                           max_attempts, pass_percent, created_by)
        VALUES (v_course, src.kind, src.title, src.description, src.opens_at, src.closes_at,
                src.duration_min, src.max_attempts, src.pass_percent, actor)
        RETURNING id INTO v_exam;

        FOR q IN SELECT * FROM questions WHERE exam_id = src.id ORDER BY position, id LOOP
            INSERT INTO questions (exam_id, text, type, points, position)
            VALUES (v_exam, q.text, q.type, q.points, q.position)
            RETURNING id INTO v_qid;
            INSERT INTO answers (question_id, text, is_correct, position)
            SELECT v_qid, a.text, a.is_correct, a.position
              FROM answers a WHERE a.question_id = q.id ORDER BY a.position, a.id;
        END LOOP;

        IF src.published_at IS NOT NULL THEN
            UPDATE exams SET published_at = now() WHERE id = v_exam;
        END IF;
        v_ids := v_ids || v_exam;
    END LOOP;
    RETURN v_ids;
END
$$;

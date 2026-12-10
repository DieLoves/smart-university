-- A published test's questions and answers are frozen: the answer key is validated when the test is
-- published, so editing it afterwards (deleting every question, leaving a question without a correct
-- answer) would let students take a broken test. The teacher unpublishes, edits and publishes again,
-- which re-validates the key. Unpublishing is possible only while there are no attempts (0014).
-- Same function as 0014 plus v_published: one line in the loop and one branch for questions/answers.
-- A cascade from deleting the test itself still passes: the parent row is already gone (CONTINUE).
CREATE OR REPLACE FUNCTION exam_author_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

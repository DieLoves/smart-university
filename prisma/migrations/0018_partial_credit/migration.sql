-- Partial credit for multiple-choice questions (2026-12-12).
-- A question earns points × max(0, right picks − wrong picks) / number of right answers: a single-answer
-- question is still all or nothing, a multiple-answer one gives a share per right pick and takes one back
-- per wrong pick, never below zero (ticking everything does not pay). One rule for the attempt total and
-- for the per-question breakdown the student sees: both read v_attempt_question_scores.

CREATE VIEW v_attempt_question_scores AS
WITH picks AS (
    SELECT x.result_id, x.question_id,
           count(*) FILTER (WHERE a.is_correct)::int     AS chosen_correct,
           count(*) FILTER (WHERE NOT a.is_correct)::int AS chosen_wrong
      FROM exam_result_answers x JOIN answers a ON a.id = x.answer_id
     GROUP BY x.result_id, x.question_id
), keys AS (
    SELECT question_id, count(*)::int AS correct_total
      FROM answers WHERE is_correct GROUP BY question_id
)
SELECT r.id AS result_id,
       q.id AS question_id,
       q.position,
       q.points,
       COALESCE(k.correct_total, 0)  AS correct_total,
       COALESCE(p.chosen_correct, 0) AS chosen_correct,
       COALESCE(p.chosen_wrong, 0)   AS chosen_wrong,
       p.question_id IS NOT NULL     AS answered,
       CASE WHEN COALESCE(k.correct_total, 0) = 0 THEN 0::numeric
            ELSE q.points * GREATEST(0, COALESCE(p.chosen_correct, 0) - COALESCE(p.chosen_wrong, 0))::numeric
                 / k.correct_total
       END AS earned
  FROM exam_results r
  JOIN questions q ON q.exam_id = r.exam_id
  LEFT JOIN keys k ON k.question_id = q.id
  LEFT JOIN picks p ON p.result_id = r.id AND p.question_id = q.id;

-- Same as 0009; only the sum now comes from the view.
CREATE OR REPLACE FUNCTION fn_finalize_attempt(p_result_id integer, p_now timestamptz) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

    SELECT COALESCE(sum(s.points), 0), COALESCE(sum(s.earned), 0)
      INTO v_total, v_got
      FROM v_attempt_question_scores s
     WHERE s.result_id = r.id;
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

REVOKE EXECUTE ON FUNCTION fn_finalize_attempt(integer, timestamptz) FROM PUBLIC;

-- Completed attempts of tests (kind = 'test') are re-scored by the new rule. Exam attempts keep their
-- score: a final grade was already issued from it and trg_grade_exam_actor checks the grade against it.
WITH rescored AS (
    SELECT r.id, e.pass_percent,
           CASE WHEN COALESCE(sum(s.points), 0) = 0 THEN 0
                ELSE round(sum(s.earned) / sum(s.points) * 100, 2) END AS score
      FROM exam_results r
      JOIN exams e ON e.id = r.exam_id
      LEFT JOIN v_attempt_question_scores s ON s.result_id = r.id
     WHERE e.kind = 'test' AND r.status IN ('finished', 'expired')
     GROUP BY r.id, e.pass_percent
)
UPDATE exam_results r
   SET score_percent = x.score,
       passed        = x.score >= x.pass_percent
  FROM rescored x
 WHERE x.id = r.id
   AND x.score IS DISTINCT FROM r.score_percent;

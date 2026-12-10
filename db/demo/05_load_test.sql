-- Демонстрация 5: нагрузочный замер ключевых запросов на ≥5000 студентов.
-- Каждый запрос выполняется N раз (первый прогон — прогрев, не учитывается); считаются
-- среднее, минимум, максимум и 95-й перцентиль по clock_timestamp(). Ничего не пишется в БД.
-- Запуск: bun run db:demo 05   или   psql -d smartuni -e -f db/demo/05_load_test.sql
\set QUIET on
\pset border 2
SELECT count(*) AS "студентов в базе" FROM students;

CREATE TEMP TABLE load_queries (n serial, name text, repeats int, sql text);
INSERT INTO load_queries (name, repeats, sql) VALUES
 ('Поиск по ФИО (trigram), «иванов ив»', 50,
  $q$SELECT id FROM students WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%иванов ив%'$q$),
 ('Список студентов группы с ФИО', 50,
  $q$SELECT s.id, s.last_name, s.first_name FROM students s WHERE s.group_id = 1 ORDER BY s.last_name$q$),
 ('Карточка студента (v_student_card)', 50,
  $q$SELECT * FROM v_student_card WHERE student_id = 2500$q$),
 ('Оценки студента по курсу', 50,
  $q$SELECT * FROM grades WHERE student_id = 1 AND course_id = 1 ORDER BY created_at$q$),
 ('Журнал курса: все оценки', 50,
  $q$SELECT student_id, kind, value FROM grades WHERE course_id = 1$q$),
 ('Расписание недели (v_schedule_full)', 30,
  $q$SELECT * FROM v_schedule_full WHERE starts_at >= '2026-10-05' AND starts_at < '2026-10-12'$q$),
 ('GPA студента (fn_student_gpa)', 50,
  $q$SELECT fn_student_gpa(2500)$q$),
 ('Топ-10 студентов (v_top10_students)', 10,
  $q$SELECT * FROM v_top10_students$q$),
 ('Рейтинг, 20 лучших (v_student_rating)', 5,
  $q$SELECT * FROM v_student_rating ORDER BY rank LIMIT 20$q$),
 ('Нагрузка преподавателей (v_teacher_load)', 10,
  $q$SELECT * FROM v_teacher_load$q$),
 ('Академические задолженности (v_academic_debts)', 3,
  $q$SELECT count(*) FROM v_academic_debts$q$);

CREATE TEMP TABLE load_result (n int, name text, repeats int, avg_ms numeric, min_ms numeric, p95_ms numeric, max_ms numeric);

DO $$
DECLARE
    q record;
    i int;
    t0 timestamptz;
    times numeric[];
    r record;
BEGIN
    FOR q IN SELECT * FROM load_queries ORDER BY n LOOP
        times := '{}';
        FOR i IN 0..q.repeats LOOP
            t0 := clock_timestamp();
            FOR r IN EXECUTE q.sql LOOP NULL; END LOOP;
            IF i > 0 THEN   -- прогон 0 — прогрев
                times := times || (extract(epoch FROM clock_timestamp() - t0) * 1000)::numeric;
            END IF;
        END LOOP;
        INSERT INTO load_result
        SELECT q.n, q.name, q.repeats, round(avg(x), 2), round(min(x), 2),
               round((percentile_cont(0.95) WITHIN GROUP (ORDER BY x))::numeric, 2), round(max(x), 2)
          FROM unnest(times) AS x;
    END LOOP;
END
$$;

\echo
\echo '=== Результат (миллисекунды на один запрос) ==='
SELECT name AS "Запрос", repeats AS "Повторов", avg_ms AS "среднее", min_ms AS "мин", p95_ms AS "p95", max_ms AS "макс"
  FROM load_result ORDER BY n;

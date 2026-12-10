-- Демонстрация 4: EXPLAIN ANALYZE «до» и «после» индексов на нагрузочных данных (≥5000 студентов).
-- Запуск: bun run db:demo 04   или   psql -d smartuni -e -f db/demo/04_explain.sql
-- «До» имитируется внутри транзакции: SET LOCAL enable_indexscan/enable_bitmapscan = off заставляет
-- планировщик читать таблицы целиком, как будто индекса нет. Индексы не удаляются, данные не меняются.
-- Цифры зависят от машины; важно соотношение «до/после».
\set QUIET on
SELECT count(*) AS "студентов", (SELECT count(*) FROM grades) AS "оценок",
       (SELECT count(*) FROM attendance) AS "отметок посещаемости" FROM students;
ANALYZE students; ANALYZE grades; ANALYZE attendance; ANALYZE schedule;

\echo
\echo '=== 1. Поиск по ФИО: trigram GIN-индекс students_fio_trgm_idx ==='
\echo '--- прогрев кэша (результат не показывается) ---'
\o /dev/null
SELECT count(*) FROM students WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%иванов%';
\o
\echo
\echo '--- ПОСЛЕ (с индексом): подстрока из фамилии и имени ---'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT id FROM students
 WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%иванов ив%';

\echo
\echo '--- ДО (индекс «отключён»): последовательное чтение всей таблицы ---'
BEGIN;
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT id FROM students
 WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%иванов ив%';
ROLLBACK;

\echo
\echo '=== 2. Запрос внутри fn_student_gpa: оценки одного студента (индекс grades_student_id_course_id_idx) ==='
\echo '--- ПОСЛЕ ---'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT round(avg(value), 2) FROM grades WHERE student_id = 2500;
\echo '--- ДО ---'
BEGIN;
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT round(avg(value), 2) FROM grades WHERE student_id = 2500;
ROLLBACK;

\echo
\echo '=== 3. Запрос внутри fn_attendance_percent: посещаемость студента по курсу ==='
\echo '--- ПОСЛЕ ---'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT count(*) FILTER (WHERE a.status IN ('present', 'late')) AS present, count(*) AS total
  FROM attendance a JOIN schedule s ON s.id = a.lesson_id
 WHERE a.student_id = 2500 AND s.course_id = (SELECT min(course_id) FROM enrollments WHERE student_id = 2500);
\echo '--- ДО ---'
BEGIN;
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT count(*) FILTER (WHERE a.status IN ('present', 'late')) AS present, count(*) AS total
  FROM attendance a JOIN schedule s ON s.id = a.lesson_id
 WHERE a.student_id = 2500 AND s.course_id = (SELECT min(course_id) FROM enrollments WHERE student_id = 2500);
ROLLBACK;

\echo
\echo '=== 4. Представления целиком. Функции в них вызываются на каждую строку, поэтому разница накапливается ==='
\echo '--- 4.1 v_student_rating, фрагмент из 100 студентов (функция fn_student_gpa) — ПОСЛЕ ---'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT sum(fn_student_gpa(id)) FROM (SELECT id FROM students ORDER BY id LIMIT 100) t;
\echo '--- 4.1 ДО ---'
BEGIN;
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT sum(fn_student_gpa(id)) FROM (SELECT id FROM students ORDER BY id LIMIT 100) t;
ROLLBACK;

\echo '--- 4.2 v_academic_debts, фрагмент из 100 записей на курс (fn_attendance_percent) — ПОСЛЕ ---'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT sum(fn_attendance_percent(student_id, course_id)) FROM (SELECT student_id, course_id FROM enrollments WHERE status = 'active' ORDER BY id LIMIT 100) t;
\echo '--- 4.2 ДО ---'
BEGIN;
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT sum(fn_attendance_percent(student_id, course_id)) FROM (SELECT student_id, course_id FROM enrollments WHERE status = 'active' ORDER BY id LIMIT 100) t;
ROLLBACK;

\echo
\echo '=== 5. Полные запросы к представлениям на всех данных (с индексами) ==='
\echo 'Без индексов тот же v_student_rating считался ~90 с (замер при подготовке демонстрации), с индексами — ниже.'
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT * FROM v_student_rating ORDER BY rank LIMIT 20;
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT count(*) FROM v_academic_debts;

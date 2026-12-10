-- Демонстрация 2: транзакции — COMMIT, ROLLBACK, SAVEPOINT, откат при нарушении правила.
-- Запуск: bun run db:demo 02   или   psql -d smartuni -e -f db/demo/02_transactions.sql
-- COMMIT показан на временной таблице сессии (после завершения она исчезает); все записи в
-- настоящие таблицы откатываются, так что база после запуска не меняется.
\set QUIET on
\pset border 2

\echo
\echo '=== 1. COMMIT: изменения фиксируются и видны после завершения транзакции ==='
CREATE TEMP TABLE demo_accounts (id int PRIMARY KEY, owner text NOT NULL, balance int NOT NULL CHECK (balance >= 0));
INSERT INTO demo_accounts VALUES (1, 'Анна', 100), (2, 'Борис', 50);

BEGIN;
UPDATE demo_accounts SET balance = balance - 30 WHERE id = 1;
UPDATE demo_accounts SET balance = balance + 30 WHERE id = 2;
SELECT * FROM demo_accounts ORDER BY id;
COMMIT;

\echo '--- после COMMIT значения сохранены ---'
SELECT * FROM demo_accounts ORDER BY id;

\echo
\echo '=== 2. ROLLBACK: изменения отменяются целиком ==='
BEGIN;
UPDATE demo_accounts SET balance = 0 WHERE id = 1;
\echo '--- внутри транзакции ---'
SELECT * FROM demo_accounts ORDER BY id;
ROLLBACK;
\echo '--- после ROLLBACK прежние значения ---'
SELECT * FROM demo_accounts ORDER BY id;

\echo
\echo '=== 3. Атомарность: ошибка во втором шаге отменяет и первый (CHECK balance >= 0) ==='
BEGIN;
UPDATE demo_accounts SET balance = balance + 500 WHERE id = 2;
UPDATE demo_accounts SET balance = balance - 500 WHERE id = 1;
\echo '--- транзакция в состоянии «прервана»: следующие команды игнорируются ---'
SELECT * FROM demo_accounts ORDER BY id;
COMMIT;
\echo '--- COMMIT прерванной транзакции = ROLLBACK; значения прежние ---'
SELECT * FROM demo_accounts ORDER BY id;

\echo
\echo '=== 4. SAVEPOINT: частичный откат внутри транзакции ==='
BEGIN;
UPDATE demo_accounts SET balance = balance + 1 WHERE id = 1;
SAVEPOINT after_first;
UPDATE demo_accounts SET balance = balance + 1000 WHERE id = 1;
ROLLBACK TO after_first;
COMMIT;
\echo '--- сохранён только первый шаг (+1) ---'
SELECT * FROM demo_accounts ORDER BY id;

\echo
\echo '=== 5. Откат при нарушении бизнес-правила на настоящих таблицах ==='
\echo '--- до: оценок студента 1 по курсу 1 ---'
SELECT count(*) AS grades_before FROM grades WHERE student_id = 1 AND course_id = 1 \gset
SELECT :grades_before AS "оценок до";

BEGIN;
SET LOCAL ROLE su_app;
SELECT set_config('app.user_id', '2', true) AS "актор: преподаватель курса 1 (user 2)";
\echo '--- шаг 1: допустимая оценка ставится ---'
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 1, 'control', 4, 2) RETURNING id, value;
\echo '--- шаг 2: оценка по чужому курсу 2 нарушает правило SU_NOT_COURSE_TEACHER ---'
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (2, 1, 'control', 5, 2);
\echo '--- транзакция прервана, шаг 1 тоже не будет сохранён ---'
ROLLBACK;

SELECT count(*) AS grades_after FROM grades WHERE student_id = 1 AND course_id = 1 \gset
SELECT :grades_before AS "оценок до", :grades_after AS "оценок после",
       CASE WHEN :grades_before = :grades_after THEN 'OK: откат полный' ELSE 'FAIL' END AS "итог";

\echo
\echo '=== 6. Откат бизнес-операции: архивирование студента процедурой sp_archive_student ==='
BEGIN;
SET LOCAL ROLE su_app;
SELECT set_config('app.user_id', '1', true) AS "актор: администратор (user 1)";
CALL sp_archive_student(1);
\echo '--- внутри транзакции: студент в архиве, записи на курсы переведены в archived ---'
SELECT s.id, s.archived_at IS NOT NULL AS "в архиве",
       (SELECT count(*) FROM enrollments e WHERE e.student_id = s.id AND e.status = 'archived') AS "записей archived",
       (SELECT count(*) FROM enrollments e WHERE e.student_id = s.id AND e.status = 'active') AS "записей active"
  FROM students s WHERE s.id = 1;
ROLLBACK;
\echo '--- после ROLLBACK: студент снова активен ---'
SELECT s.id, s.archived_at IS NOT NULL AS "в архиве",
       (SELECT count(*) FROM enrollments e WHERE e.student_id = s.id AND e.status = 'archived') AS "записей archived",
       (SELECT count(*) FROM enrollments e WHERE e.student_id = s.id AND e.status = 'active') AS "записей active"
  FROM students s WHERE s.id = 1;

\echo
\echo 'Временная таблица demo_accounts исчезнет при выходе; настоящие данные не изменены.'

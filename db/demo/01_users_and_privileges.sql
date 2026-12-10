-- Демонстрация 1: пользователи и права СУБД.
-- Запуск (владелец su_owner, база smartuni): bun run db:demo 01   или   psql -d smartuni -e -f db/demo/01_users_and_privileges.sql
-- Роли переключаются через SET SESSION AUTHORIZATION (пароли не нужны); всё внутри транзакции с ROLLBACK.
\set QUIET on
\pset border 2
\pset null '(null)'
BEGIN;

\echo
\echo '=== 1. Роли кластера (как \\du) ==='
SELECT rolname AS "Роль", rolcanlogin AS "Вход", rolsuper AS "Суперпользователь",
       rolcreatedb AS "CREATEDB", rolcreaterole AS "CREATEROLE"
  FROM pg_roles
 WHERE rolname ~ '^(su_|t_demo)'
 ORDER BY rolname;

\echo
\echo '=== 2. Членство в ролях: логины преподавателей наследуют права группы su_teacher ==='
SELECT m.rolname AS "Логин", g.rolname AS "Входит в группу", am.inherit_option AS "Наследует права",
       am.admin_option AS "Может передавать"
  FROM pg_auth_members am
  JOIN pg_roles g ON g.oid = am.roleid
  JOIN pg_roles m ON m.oid = am.member
 WHERE g.rolname ~ '^su_' AND m.rolname ~ '^(su_|t_demo)'
 ORDER BY 1, 2;

\echo
\echo '=== 3. Матрица прав на таблицы (S=SELECT, I=INSERT, U=UPDATE, D=DELETE) ==='
SELECT t.tbl AS "Таблица",
       string_agg(r.rolname || ':' ||
           CASE WHEN has_table_privilege(r.rolname, 'public.' || t.tbl, 'SELECT') THEN 'S' ELSE '-' END ||
           CASE WHEN has_table_privilege(r.rolname, 'public.' || t.tbl, 'INSERT') THEN 'I' ELSE '-' END ||
           CASE WHEN has_table_privilege(r.rolname, 'public.' || t.tbl, 'UPDATE') THEN 'U' ELSE '-' END ||
           CASE WHEN has_table_privilege(r.rolname, 'public.' || t.tbl, 'DELETE') THEN 'D' ELSE '-' END,
           '  ' ORDER BY r.rolname) AS "su_admin / su_app / su_reader / su_teacher"
  FROM (VALUES ('students'), ('grades'), ('attendance'), ('schedule'), ('users'),
               ('audit_logs'), ('grade_history'), ('exam_results')) AS t(tbl)
 CROSS JOIN (SELECT rolname FROM pg_roles WHERE rolname IN ('su_admin', 'su_app', 'su_reader', 'su_teacher')) r
 GROUP BY t.tbl
 ORDER BY t.tbl;

\echo
\echo '=== 4. Выданные права на таблицу students (как \\dp students) ==='
\dp students

\echo
\echo '=== 5. su_reader читает только отчётные представления v_* ==='
SELECT string_agg(table_name, ', ' ORDER BY table_name) AS "su_reader: SELECT на"
  FROM information_schema.role_table_grants
 WHERE grantee = 'su_reader' AND privilege_type = 'SELECT';

\echo
\echo '=== 6. Отказы ==='
\echo '--- 6.1 su_teacher (логин t_demo1) пытается удалить студента: нет права DELETE ---'
SET SESSION AUTHORIZATION t_demo1;
SELECT session_user AS "сессия", pg_has_role(session_user, 'su_teacher', 'MEMBER') AS "член su_teacher";
SAVEPOINT s;
DELETE FROM students WHERE id = 1;
ROLLBACK TO s;

\echo '--- 6.2 t_demo1 пытается изменить студента: нет права UPDATE ---'
SAVEPOINT s;
UPDATE students SET phone = '+7 000 000 00 00' WHERE id = 1;
ROLLBACK TO s;

\echo '--- 6.3 t_demo1 читает чужие секреты (users): нет права SELECT ---'
SAVEPOINT s;
SELECT count(*) FROM users;
ROLLBACK TO s;

\echo '--- 6.4 t_demo1 ставит оценку по чужому курсу (курс 2 ведёт t_demo2): правило в БД ---'
SAVEPOINT s;
INSERT INTO grades (course_id, student_id, kind, value, created_by)
VALUES (2, 1, 'control', 5, 2);
ROLLBACK TO s;

\echo '--- 6.5 t_demo1 ставит оценку по своему курсу 1: разрешено (потом ROLLBACK) ---'
SAVEPOINT s;
INSERT INTO grades (course_id, student_id, kind, value, created_by)
VALUES (1, 1, 'control', 5, 2)
RETURNING id, course_id, student_id, kind, value;
ROLLBACK TO s;

\echo '--- 6.6 t_demo1 пытается подделать журнал оценок: нет права INSERT ---'
SAVEPOINT s;
INSERT INTO grade_history (grade_id, student_id, course_id, operation, new_value)
VALUES (1, 1, 1, 'INSERT', 5);
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;

\echo '--- 6.7 su_reader читает представление, но не таблицу ---'
SET SESSION AUTHORIZATION su_reader;
SELECT count(*) AS "строк в v_student_rating" FROM v_student_rating;
SAVEPOINT s;
SELECT count(*) FROM students;
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;

\echo '--- 6.8 su_app (приложение) и su_admin не могут стереть следы в audit_logs ---'
SET SESSION AUTHORIZATION su_app;
SAVEPOINT s;
DELETE FROM audit_logs;
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION su_admin;
SAVEPOINT s;
UPDATE audit_logs SET db_user = 'nobody';
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;

\echo '--- 6.9 su_app не может менять структуру (DDL) ---'
SET SESSION AUTHORIZATION su_app;
SAVEPOINT s;
CREATE TABLE hack (id int);
ROLLBACK TO s;
SAVEPOINT s;
DROP TABLE students;
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;

\echo '--- 6.10 Правило бизнес-логики: su_app без роли admin не может удалить студента ---'
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '2', true) AS "app.user_id (преподаватель)";
SAVEPOINT s;
DELETE FROM students WHERE id = 1;
ROLLBACK TO s;
RESET SESSION AUTHORIZATION;

ROLLBACK;
\echo
\echo 'Транзакция откатена: данные не изменены.'

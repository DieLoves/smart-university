-- Демонстрация 3: ограничения целостности — PK, FK, UNIQUE, CHECK, NOT NULL.
-- Каждое нарушение выполняется под SAVEPOINT и откатывается; вся сессия — одна транзакция с ROLLBACK.
-- Запуск: bun run db:demo 03   или   psql -d smartuni -e -f db/demo/03_integrity.sql
-- Ожидаемая ошибка указана в комментарии «ОЖИДАЕТСЯ» перед каждой командой.
\set QUIET on
\pset border 2
BEGIN;
-- Действующий пользователь для правил журнала оценок: администратор (user 1).
SELECT set_config('app.user_id', '1', true) AS "актор (администратор)";

\echo
\echo '=== Сначала перечень ограничений таблицы students ==='
SELECT conname AS "Ограничение",
       CASE contype WHEN 'p' THEN 'PRIMARY KEY' WHEN 'f' THEN 'FOREIGN KEY' WHEN 'u' THEN 'UNIQUE'
                    WHEN 'c' THEN 'CHECK' END AS "Тип",
       pg_get_constraintdef(oid) AS "Определение"
  FROM pg_constraint WHERE conrelid = 'students'::regclass ORDER BY contype, conname;

\echo
\echo '=== 1. PRIMARY KEY: повторный id ==='
\echo 'ОЖИДАЕТСЯ: duplicate key value violates unique constraint "faculties_pkey"'
SAVEPOINT s;
INSERT INTO faculties (id, name, code) VALUES (1, 'Дубликат id', 'DUP');
ROLLBACK TO s;

\echo
\echo '=== 2. FOREIGN KEY: ссылка на несуществующую группу ==='
\echo 'ОЖИДАЕТСЯ: violates foreign key constraint "students_group_id_fkey"'
SAVEPOINT s;
INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
VALUES (999999, 'Тестов', 'Тест', '2005-01-01', '+7 700 000 00 00', 'fk-test@example.com', 'FK-TEST-1', 2026);
ROLLBACK TO s;

\echo
\echo '--- FOREIGN KEY: нельзя удалить группу, на которую ссылаются студенты (ON DELETE RESTRICT) ---'
\echo 'ОЖИДАЕТСЯ: violates foreign key constraint "students_group_id_fkey" on table "students"'
SAVEPOINT s;
DELETE FROM groups WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '=== 3. UNIQUE: номер студенческого билета и email преподавателя ==='
\echo 'ОЖИДАЕТСЯ: duplicate key value violates unique constraint "students_card_no_key"'
SAVEPOINT s;
INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
SELECT group_id, 'Тестов', 'Тест', '2005-01-01', '+7 700 000 00 00', 'u-test@example.com', card_no, 2026
  FROM students WHERE id = 1;
ROLLBACK TO s;

\echo 'ОЖИДАЕТСЯ: duplicate key value violates unique constraint "teachers_email_key"'
SAVEPOINT s;
UPDATE teachers SET email = (SELECT email FROM teachers WHERE id = 2) WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '--- UNIQUE (составной): запись студента на курс дважды ---'
\echo 'ОЖИДАЕТСЯ: duplicate key value violates unique constraint "enrollments_student_id_course_id_key"'
SAVEPOINT s;
INSERT INTO enrollments (student_id, course_id) VALUES (1, 1);
ROLLBACK TO s;

\echo
\echo '=== 4. CHECK: оценка вне диапазона 2..5 ==='
\echo 'ОЖИДАЕТСЯ: violates check constraint "grades_value_check"'
SAVEPOINT s;
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 1, 'control', 7, 2);
ROLLBACK TO s;

\echo
\echo '--- CHECK: статус студента вне списка ---'
\echo 'ОЖИДАЕТСЯ: violates check constraint "students_status_check"'
SAVEPOINT s;
UPDATE students SET status = 'unknown' WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '--- CHECK: дата рождения в будущем ---'
\echo 'ОЖИДАЕТСЯ: violates check constraint "students_birth_date_check"'
SAVEPOINT s;
UPDATE students SET birth_date = CURRENT_DATE + 1 WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '--- CHECK: занятие заканчивается раньше начала ---'
\echo 'ОЖИДАЕТСЯ: violates check constraint "schedule_ends_after_start"'
SAVEPOINT s;
UPDATE schedule SET ends_at = starts_at - interval '1 hour' WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '--- CHECK: email пользователя только в нижнем регистре ---'
\echo 'ОЖИДАЕТСЯ: violates check constraint "users_email_lowercase_check"'
SAVEPOINT s;
UPDATE users SET email = upper(email) WHERE id = 1;
ROLLBACK TO s;

\echo
\echo '=== 5. NOT NULL: обязательное поле не заполнено ==='
\echo 'ОЖИДАЕТСЯ: null value in column "last_name" of relation "students" violates not-null constraint'
SAVEPOINT s;
INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
VALUES (1, NULL, 'Тест', '2005-01-01', '+7 700 000 00 00', 'nn-test@example.com', 'NN-TEST-1', 2026);
ROLLBACK TO s;

\echo
\echo '=== 6. Частичные уникальные индексы: две итоговые оценки по курсу ==='
\echo 'ОЖИДАЕТСЯ: duplicate key value violates unique constraint "grades_final_unique"'
SAVEPOINT s;
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 1, 'final', 4, 2);
SAVEPOINT s2;
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 1, 'final', 5, 2);
ROLLBACK TO s2;
ROLLBACK TO s;

\echo
\echo '=== Итог: данные не изменены ==='
ROLLBACK;
SELECT count(*) AS "студентов" FROM students;

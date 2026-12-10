-- Демонстрация 6: аудит, история оценок, уведомление о низком балле, конфликты расписания, автозапись.
-- Всё выполняется в одной транзакции и откатывается (ROLLBACK): журналы аудита и истории тоже
-- откатываются, поэтому база после запуска не меняется.
-- Запуск: bun run db:demo 06   или   psql -d smartuni -e -f db/demo/06_audit_and_triggers.sql
\set QUIET on
\pset border 2
\pset null '(null)'
BEGIN;
-- Все строки аудита этой транзакции получают одно время (created_at = начало транзакции).
SELECT transaction_timestamp() AS txn_ts \gset

\echo
\echo '=== 1. Журнал оценок и аудит: INSERT → UPDATE → DELETE оценки ==='
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '2', true) AS "актор: преподаватель курса 1 (user 2)";

INSERT INTO grades (course_id, student_id, kind, value, comment, created_by)
VALUES (1, 1, 'control', 3, 'демо: первая оценка', 2) RETURNING id AS demo_grade_id \gset
UPDATE grades SET value = 4, comment = 'демо: пересдача' WHERE id = :demo_grade_id;
DELETE FROM grades WHERE id = :demo_grade_id;
RESET SESSION AUTHORIZATION;

\echo '--- grade_history (старое и новое значение, кто изменил) ---'
SELECT operation AS "операция", old_value AS "было", new_value AS "стало",
       old_comment AS "комментарий был", new_comment AS "комментарий стал", changed_by AS "кто (user)"
  FROM grade_history WHERE grade_id = :demo_grade_id ORDER BY id;

\echo '--- audit_logs: те же три операции, актор и пользователь СУБД ---'
SELECT operation AS "операция", table_name AS "таблица", actor_user_id AS "актор (user)", db_user AS "пользователь БД",
       old_data ->> 'value' AS "value было", new_data ->> 'value' AS "value стало"
  FROM audit_logs
 WHERE table_name = 'grades' AND record_id = :demo_grade_id AND created_at = :'txn_ts'
 ORDER BY id;

\echo
\echo '=== 2. Аудит работает и для логина преподавателя: актор определяется по teachers.db_login ==='
SET SESSION AUTHORIZATION t_demo1;
SELECT id AS demo_att_id, status AS old_status FROM attendance WHERE lesson_id = 1 AND student_id = 1 \gset
UPDATE attendance SET status = CASE WHEN :'old_status' = 'absent' THEN 'present' ELSE 'absent' END
 WHERE id = :demo_att_id;
RESET SESSION AUTHORIZATION;
SELECT operation AS "операция", table_name AS "таблица", actor_user_id AS "актор (user)", db_user AS "пользователь БД",
       old_data ->> 'status' AS "статус был", new_data ->> 'status' AS "статус стал"
  FROM audit_logs WHERE table_name = 'attendance' AND record_id = :demo_att_id AND created_at = :'txn_ts';

\echo
\echo '=== 3. Уведомление о низком среднем балле (триггер low_gpa_notify, порог — settings.gpa_threshold) ==='
SELECT value AS "порог GPA" FROM settings WHERE key = 'gpa_threshold';
SELECT id AS "студент", fn_student_gpa(id) AS "GPA до", user_id AS "user студента" FROM students WHERE id = 25;
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '2', true) AS "актор: преподаватель курса 1";
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 25, 'control', 2, 2);
RESET SESSION AUTHORIZATION;
SELECT fn_student_gpa(25) AS "GPA после двойки";
SELECT kind AS "тип", title AS "заголовок", body AS "текст", sender_user_id AS "от (user)"
  FROM notifications WHERE recipient_user_id = 38 AND created_at = :'txn_ts';
\echo '--- вторая двойка подряд: повторное уведомление за 24 часа не создаётся ---'
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '2', true) AS "актор";
INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES (1, 25, 'control', 2, 2);
RESET SESSION AUTHORIZATION;
SELECT count(*) AS "уведомлений low_gpa в этой транзакции"
  FROM notifications WHERE recipient_user_id = 38 AND kind = 'low_gpa' AND created_at = :'txn_ts';

\echo
\echo '=== 4. Конфликты расписания (триггер trg_schedule_conflict): занятие 1 — курс 1, аудитория 1, 02.09.2026 12:50–14:20 по Алматы ==='
SET SESSION AUTHORIZATION su_admin;
\echo '--- 4.1 тот же преподаватель в другой аудитории: преподаватель занят ---'
SAVEPOINT s;
INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
VALUES (1, 2, '2026-09-02 08:00+00', '2026-09-02 09:00+00');
ROLLBACK TO s;
\echo '--- 4.2 другой курс и преподаватель, но та же аудитория: аудитория занята ---'
SAVEPOINT s;
INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
VALUES (21, 1, '2026-09-02 08:00+00', '2026-09-02 09:00+00');
ROLLBACK TO s;
\echo '--- 4.3 другой преподаватель и аудитория, но та же группа ИВТ-261: группа занята ---'
SAVEPOINT s;
INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
VALUES (3, 3, '2026-09-02 08:00+00', '2026-09-02 09:00+00');
ROLLBACK TO s;
\echo '--- 4.4 свободное время: занятие создаётся ---'
INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
VALUES (21, 3, '2026-12-30 14:00+00', '2026-12-30 15:30+00') RETURNING id, course_id, classroom_id, starts_at;
RESET SESSION AUTHORIZATION;

\echo
\echo '=== 5. Автозапись на курсы группы (триггеры trg_student_auto_enroll*, процедура sp_transfer_student) ==='
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '1', true) AS "актор: администратор (user 1)";
INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
VALUES (1, 'Демонстрационный', 'Студент', '2006-01-01', '+7 700 111 22 33', 'demo-auto@example.com', 'DEMO-AUTO-1', 2026)
RETURNING id AS demo_student_id \gset
RESET SESSION AUTHORIZATION;

\echo '--- новый студент группы ИВТ-261 сразу записан на все её курсы ---'
SELECT g.name AS "группа курса", count(*) AS "активных записей",
       (SELECT count(*) FROM teacher_subjects ts2 WHERE ts2.group_id = g.id) AS "курсов у группы"
  FROM enrollments e JOIN teacher_subjects ts ON ts.id = e.course_id JOIN groups g ON g.id = ts.group_id
 WHERE e.student_id = :demo_student_id AND e.status = 'active'
 GROUP BY g.id, g.name;

\echo '--- перевод в группу МН-251 (id 4): записи старой группы закрываются, новой — открываются ---'
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '1', true) AS "актор";
CALL sp_transfer_student(:demo_student_id, 4);
RESET SESSION AUTHORIZATION;
SELECT g.name AS "группа курса", e.status AS "статус записи", count(*) AS "записей"
  FROM enrollments e JOIN teacher_subjects ts ON ts.id = e.course_id JOIN groups g ON g.id = ts.group_id
 WHERE e.student_id = :demo_student_id
 GROUP BY g.name, e.status ORDER BY g.name, e.status;

\echo '--- смена статуса студента попадает в student_status_history ---'
SET SESSION AUTHORIZATION su_app;
SELECT set_config('app.user_id', '1', true) AS "актор";
UPDATE students SET status = 'academic_leave' WHERE id = :demo_student_id;
RESET SESSION AUTHORIZATION;
SELECT old_status AS "был", new_status AS "стал", changed_by AS "кто (user)" FROM student_status_history WHERE student_id = :demo_student_id;

ROLLBACK;
\echo
\echo '=== Откат: следов демонстрации не осталось ==='
SELECT (SELECT count(*) FROM students WHERE card_no = 'DEMO-AUTO-1') AS "демо-студентов",
       (SELECT count(*) FROM schedule WHERE starts_at = '2026-12-30 14:00+00') AS "демо-занятий",
       (SELECT topic FROM schedule WHERE id = 1) AS "тема занятия 1";

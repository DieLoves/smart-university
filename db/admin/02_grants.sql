-- Smart University — privileges of the DBMS roles on the current database.
-- Safe to re-run after every migration: it revokes everything it manages and grants again,
-- so new tables, views and functions are covered and removed rights really disappear.
--
-- Run as the owner (su_owner) in each database: bun run db:admin [--test]
--   or: psql -d smartuni -f db/admin/02_grants.sql

BEGIN;

-- Start from a clean slate for the managed roles.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM su_app, su_admin, su_teacher, su_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM su_app, su_admin, su_teacher, su_reader;
REVOKE ALL ON ALL ROUTINES  IN SCHEMA public FROM su_app, su_admin, su_teacher, su_reader;
REVOKE ALL ON SCHEMA public FROM su_app, su_admin, su_teacher, su_reader;

GRANT USAGE ON SCHEMA public TO su_app, su_admin, su_teacher, su_reader;

-- su_app: the web application. DML on everything + EXECUTE, no DDL.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO su_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO su_app;
-- This is also the explicit grant of the exam engine (sp_start_exam, sp_finish_attempt,
-- fn_close_expired_attempts), whose EXECUTE is revoked from PUBLIC in 0005_exams.
GRANT EXECUTE ON ALL ROUTINES IN SCHEMA public TO su_app;
-- Internal routines are called only from other SECURITY DEFINER functions (Task 7).
DO $$
BEGIN
    IF to_regprocedure('public.fn_finalize_attempt(integer, timestamptz)') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION fn_finalize_attempt(integer, timestamptz) FROM su_app;
    END IF;
END
$$;

-- su_admin: administrator working in psql/pgAdmin. DML on everything.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO su_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO su_admin;
-- Student archive/restore/transfer procedures (0006_students): su_app via the ALL ROUTINES
-- grant above, su_admin explicitly. Both still need a trusted actor with the admin role.
GRANT EXECUTE ON PROCEDURE sp_archive_student(integer), sp_restore_student(integer),
    sp_transfer_student(integer, integer) TO su_admin;

-- Exam attempts are written only by the SECURITY DEFINER exam engine (Task 7): a direct write
-- could forge a score (and with it a final grade), extend a deadline or delete an attempt.
REVOKE INSERT, UPDATE, DELETE ON exam_results FROM su_app, su_admin;

-- su_teacher: reads everything except account secrets; writes only the journal and exams.
GRANT SELECT ON ALL TABLES IN SCHEMA public TO su_teacher;
REVOKE SELECT ON users, sessions, password_resets, login_history FROM su_teacher;
GRANT INSERT, UPDATE ON grades, attendance, exams, questions, answers, notifications TO su_teacher;
GRANT DELETE ON questions, answers TO su_teacher;
GRANT USAGE, SELECT ON SEQUENCE
    grades_id_seq, attendance_id_seq, exams_id_seq,
    questions_id_seq, answers_id_seq, notifications_id_seq
    TO su_teacher;

-- Prisma's migration bookkeeping belongs to the owner only.
REVOKE ALL ON _prisma_migrations FROM su_app, su_admin, su_teacher, su_reader;

-- su_reader: only the reporting views v_* that exist right now (they arrive in Task 9).
DO $$
DECLARE
    v record;
BEGIN
    FOR v IN
        SELECT viewname FROM pg_views
         WHERE schemaname = 'public' AND viewname LIKE 'v\_%'
    LOOP
        EXECUTE format('GRANT SELECT ON public.%I TO su_reader', v.viewname);
    END LOOP;
END
$$;

COMMIT;

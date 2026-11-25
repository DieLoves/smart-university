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

-- Routines: nothing in the schema is executable by PUBLIC (this includes the pg_trgm
-- functions, which the app never calls directly; index support functions need no EXECUTE).
-- Every role gets EXECUTE explicitly below. Routines created by later migrations start closed
-- too (default privileges), until this script runs again and grants them.
-- Trigger functions need no EXECUTE at fire time, and everything a SECURITY DEFINER routine
-- calls is checked against the owner, so the write rules work for su_teacher without grants.
REVOKE EXECUTE ON ALL FUNCTIONS  IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE su_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- su_app: the web application. DML on everything + EXECUTE, no DDL.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO su_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO su_app;
-- This is also the explicit grant of the exam engine (sp_start_exam, sp_finish_attempt,
-- fn_close_expired_attempts), whose EXECUTE is revoked from PUBLIC in 0005_exams.
GRANT EXECUTE ON ALL ROUTINES IN SCHEMA public TO su_app;
-- Internal routines are called only from other SECURITY DEFINER functions (Task 7) and triggers:
-- fn_enroll_into_group_courses (0009) would let any su_app actor re-activate a dropped enrollment.
DO $$
BEGIN
    IF to_regprocedure('public.fn_finalize_attempt(integer, timestamptz)') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION fn_finalize_attempt(integer, timestamptz) FROM su_app;
    END IF;
    IF to_regprocedure('public.fn_enroll_into_group_courses(integer)') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION fn_enroll_into_group_courses(integer) FROM su_app;
    END IF;
END
$$;

-- su_admin: administrator working in psql/pgAdmin. DML on everything.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO su_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO su_admin;

-- The audit trail and the histories are written only by SECURITY DEFINER triggers (they run
-- as the owner). A direct write by a login could forge or erase the evidence.
REVOKE INSERT, UPDATE, DELETE ON audit_logs, grade_history, student_status_history
    FROM su_app, su_admin;

-- Exam attempts are written only by the SECURITY DEFINER exam engine (Task 7): a direct write
-- could forge a score (and with it a final grade), extend a deadline or delete an attempt.
REVOKE INSERT, UPDATE, DELETE ON exam_results FROM su_app, su_admin;

-- su_teacher: reads everything except account secrets; writes only the journal and exams.
GRANT SELECT ON ALL TABLES IN SCHEMA public TO su_teacher;
-- audit_logs keeps old/new row images of users, so it is closed to teachers as well.
REVOKE SELECT ON users, sessions, password_resets, login_history, audit_logs FROM su_teacher;
GRANT INSERT, UPDATE ON grades, attendance, exams, questions, answers TO su_teacher;
-- Notifications: INSERT only (checked by notification_guard); a teacher never edits them.
GRANT INSERT ON notifications TO su_teacher;
GRANT DELETE ON questions, answers TO su_teacher;
GRANT USAGE, SELECT ON SEQUENCE
    grades_id_seq, attendance_id_seq, exams_id_seq,
    questions_id_seq, answers_id_seq, notifications_id_seq
    TO su_teacher;

-- Prisma's migration bookkeeping belongs to the owner only.
REVOKE ALL ON _prisma_migrations FROM su_app, su_admin, su_teacher, su_reader;

-- Explicit EXECUTE beyond su_app, guarded so the script also runs before a migration exists.
--   su_admin: the student archive/restore/transfer procedures (0006_students). Like su_app
--             it still needs a trusted actor with the admin role, which su_admin never has
--             (fn_current_actor trusts app.user_id only from su_app/su_owner).
--   su_teacher, su_reader: the helpers called by the reporting views. A function inside a
--             view is checked against the querying role, not the view owner.
DO $$
DECLARE
    g record;
BEGIN
    FOR g IN
        SELECT * FROM (VALUES
            ('PROCEDURE', 'sp_archive_student(integer)',            'su_admin'),
            ('PROCEDURE', 'sp_restore_student(integer)',            'su_admin'),
            ('PROCEDURE', 'sp_transfer_student(integer, integer)',  'su_admin'),
            ('FUNCTION',  'fn_student_gpa(integer)',                'su_teacher, su_reader'),
            ('FUNCTION',  'fn_course_avg(integer, integer)',        'su_teacher, su_reader'),
            ('FUNCTION',  'fn_attendance_percent(integer, integer)', 'su_teacher, su_reader')
        ) AS t(kind, sig, grantees)
    LOOP
        IF to_regprocedure('public.' || g.sig) IS NOT NULL THEN
            EXECUTE format('GRANT EXECUTE ON %s public.%s TO %s', g.kind, g.sig, g.grantees);
        END IF;
    END LOOP;
END
$$;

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

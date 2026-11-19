-- Smart University — DBMS roles (cluster-wide: shared by smartuni and smartuni_test).
-- Idempotent: creates a role when it is missing, then (re)applies attributes and password.
--
-- Run as the owner/superuser (su_owner):
--   bun run db:admin                 (substitutes the variables from .env)
--   psql -v su_app_password=... -v su_admin_password=... -v su_reader_password=... \
--        -f db/admin/01_roles.sql
--
--   su_owner    owns the schema, runs migrations (created by docker, not here)
--   su_app      runtime of the web application, DML only, no DDL
--   su_admin    administrator's login for psql/pgAdmin, DML only
--   su_teacher  group role (NOLOGIN); personal teacher logins t_* are its members (Task 10)
--   su_reader   read-only access to reporting views v_*

DO $$
DECLARE
    r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['su_app', 'su_admin', 'su_teacher', 'su_reader'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I', r);
        END IF;
    END LOOP;
END
$$;

ALTER ROLE su_app     WITH LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'su_app_password';
ALTER ROLE su_admin   WITH LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'su_admin_password';
ALTER ROLE su_teacher WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD NULL;
ALTER ROLE su_reader  WITH LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'su_reader_password';

-- Smart University — personal DBMS logins of teachers (cluster-wide, like 01_roles.sql).
-- Idempotent: creates a login when it is missing, then (re)applies attributes, password and
-- membership in the group role su_teacher, from which every right is inherited.
--
-- Run as the owner/superuser (su_owner) after 01_roles.sql:
--   bun run db:admin                 (substitutes the variables from .env)
--   psql -v su_t_demo1_password=... -v su_t_demo2_password=... -f db/admin/03_teacher_logins.sql
--
-- A login acts as a teacher only through teachers.db_login = <login>: fn_current_actor() maps
-- session_user to that teacher and ignores app.user_id for these logins, so a teacher cannot
-- pretend to be someone else. teachers.db_login is filled by the seed (demo data), not here.

DO $$
DECLARE
    r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['t_demo1', 't_demo2'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I', r);
        END IF;
    END LOOP;
END
$$;

-- Every login has its own password: one shared secret would let t_demo2 connect as t_demo1.
ALTER ROLE t_demo1 WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'su_t_demo1_password';
ALTER ROLE t_demo2 WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'su_t_demo2_password';

-- Rights are inherited, but the login cannot pass the membership on (no ADMIN OPTION).
-- Re-granting an existing membership just refreshes its options.
GRANT su_teacher TO t_demo1 WITH INHERIT TRUE, ADMIN FALSE;
GRANT su_teacher TO t_demo2 WITH INHERIT TRUE, ADMIN FALSE;

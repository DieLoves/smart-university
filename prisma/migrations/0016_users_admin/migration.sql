-- Task A1 (users page): two rules of account administration that the database owns.
-- 0009 already limits who may set a role or a status (administrators only, self-registration only
-- as pending); 0016 adds what it did not cover. 0001-0015 stay untouched.

-- ---------------------------------------------------------------- an administrator cannot block himself
-- Otherwise the last administrator could lock everybody out. The owner (seed, maintenance) is not
-- checked, like in every other guard.
CREATE FUNCTION user_self_block_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.status = 'blocked' AND OLD.id IS NOT DISTINCT FROM fn_current_actor() THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя заблокировать собственную учётную запись';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_user_self_block BEFORE UPDATE OF status ON users
    FOR EACH ROW WHEN (current_user <> 'su_owner' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION user_self_block_guard();

-- ---------------------------------------------------------------- a block ends the sessions at once
-- The web application deletes them too; here it holds for any writer.
CREATE FUNCTION user_blocked_drop_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    DELETE FROM sessions WHERE user_id = NEW.id;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_user_blocked_drop_sessions AFTER UPDATE OF status ON users
    FOR EACH ROW WHEN (NEW.status = 'blocked' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION user_blocked_drop_sessions();

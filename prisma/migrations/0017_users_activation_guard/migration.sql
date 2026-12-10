-- Review fixes for Task A1: the database, not only the web application, owns the activation rule.
-- 0001-0016 stay untouched.

-- ---------------------------------------------------------------- activation needs a linked card
-- A pending student or teacher becomes active only when a card is already linked to the account
-- (activateUser links it first, in the same transaction). Otherwise an "active" account would log in
-- to a cabinet with no data. Only the pending → active transition is checked: an administrator may
-- own a card (F4) and a blocked account is unblocked as is. The owner (seed, maintenance) is not checked.
CREATE FUNCTION user_activation_card_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_role text := (SELECT code FROM roles WHERE id = NEW.role_id);
BEGIN
    IF v_role = 'student' AND NOT EXISTS (SELECT 1 FROM students WHERE user_id = NEW.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: активировать студента можно только с привязанной карточкой';
    END IF;
    IF v_role = 'teacher' AND NOT EXISTS (SELECT 1 FROM teachers WHERE user_id = NEW.id) THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: активировать преподавателя можно только с привязанной карточкой';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_user_activation_card BEFORE UPDATE OF status ON users
    FOR EACH ROW WHEN (current_user <> 'su_owner' AND OLD.status = 'pending' AND NEW.status = 'active')
    EXECUTE FUNCTION user_activation_card_guard();

-- ---------------------------------------------------------------- no self-demotion either
-- 0016 refused only 'blocked'; moving one's own account back to 'pending' locks out just the same.
CREATE OR REPLACE FUNCTION user_self_block_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.status <> 'active' AND OLD.id IS NOT DISTINCT FROM fn_current_actor() THEN
        RAISE EXCEPTION 'SU_FORBIDDEN: нельзя заблокировать собственную учётную запись';
    END IF;
    RETURN NEW;
END
$$;

-- Task 6: a teacher, a classroom or a group cannot be in two lessons at once.
-- Overlap of half-open intervals: a.starts_at < b.ends_at AND b.starts_at < a.ends_at
-- (back-to-back lessons are allowed). Concurrent inserts are not serialised here.

INSERT INTO settings (key, value) VALUES ('timezone', 'Asia/Almaty') ON CONFLICT DO NOTHING;

CREATE FUNCTION trg_schedule_conflict_fn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    tz        text := COALESCE((SELECT value FROM settings WHERE key = 'timezone'), 'Asia/Almaty');
    me        teacher_subjects%ROWTYPE;
    other     record;
BEGIN
    SELECT * INTO me FROM teacher_subjects WHERE id = NEW.course_id;

    -- teacher
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND ts.teacher_id = me.teacher_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_TEACHER_BUSY: преподаватель занят: «%», %, %–%',
            other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    -- classroom
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at,
           (SELECT name FROM classrooms WHERE id = NEW.classroom_id) AS room INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND o.classroom_id = NEW.classroom_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_ROOM_BUSY: аудитория «%» занята: «%», %, %–%',
            other.room, other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    -- group
    SELECT o.id, sub.name AS subject, g.name AS grp, o.starts_at, o.ends_at INTO other
      FROM schedule o
      JOIN teacher_subjects ts ON ts.id = o.course_id
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
     WHERE o.id IS DISTINCT FROM NEW.id
       AND ts.group_id = me.group_id
       AND o.starts_at < NEW.ends_at AND NEW.starts_at < o.ends_at
     ORDER BY o.starts_at, o.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SU_SCHEDULE_GROUP_BUSY: группа занята: «%», %, %–%',
            other.subject, other.grp,
            to_char(other.starts_at AT TIME ZONE tz, 'DD.MM.YYYY HH24:MI'),
            to_char(other.ends_at AT TIME ZONE tz, 'HH24:MI');
    END IF;

    RETURN NEW;
END
$$;

CREATE TRIGGER trg_schedule_conflict
    BEFORE INSERT OR UPDATE OF course_id, classroom_id, starts_at, ends_at ON schedule
    FOR EACH ROW EXECUTE FUNCTION trg_schedule_conflict_fn();

-- Already existing overlaps (for a report), each pair once per kind.
CREATE FUNCTION fn_schedule_conflicts(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (lesson_id integer, other_lesson_id integer, kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH l AS (
        SELECT s.id, s.classroom_id, s.starts_at, s.ends_at, ts.teacher_id, ts.group_id
          FROM schedule s JOIN teacher_subjects ts ON ts.id = s.course_id
         WHERE s.starts_at < p_to AND p_from < s.ends_at
    )
    SELECT a.id, b.id, k.kind
      FROM l a
      JOIN l b ON a.id < b.id AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at
      CROSS JOIN LATERAL (VALUES
          ('teacher', a.teacher_id = b.teacher_id),
          ('room',    a.classroom_id = b.classroom_id),
          ('group',   a.group_id = b.group_id)
      ) AS k(kind, hit)
     WHERE k.hit
     ORDER BY 1, 2, 3
$$;

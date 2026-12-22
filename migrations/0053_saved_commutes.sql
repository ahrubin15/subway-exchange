-- Saved commutes, stored per player. Plan and undo steps: docs/saved-commutes-backend.md
BEGIN;

CREATE TABLE public.saved_commutes (
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    commute_id uuid NOT NULL,
    commute_name text NOT NULL CHECK (
        commute_name = btrim(commute_name) AND length(commute_name) BETWEEN 1 AND 24
    ),
    legs jsonb NOT NULL CHECK (jsonb_typeof(legs) = 'array'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (player_id, commute_id)
);

-- No policies on purpose: browsers use the functions below, never the table.
ALTER TABLE public.saved_commutes ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.saved_commutes
FROM PUBLIC, anon, authenticated;

-- Checks the shape only. Whether the trains connect is checked by commutes.js each time it loads a commute.
-- A train is {"routes": ["6","4"], "from": "635", "to": "631"}. Commutes from before transfers existed
-- are a single train with "dir" ("N" or "S") in place of "to".
CREATE FUNCTION internal.valid_commute_legs(p_legs jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_leg jsonb;
    v_route jsonb;
BEGIN
    IF p_legs IS NULL OR jsonb_typeof(p_legs) <> 'array' THEN
        RETURN false;
    END IF;
    IF jsonb_array_length(p_legs) NOT BETWEEN 1 AND 4 THEN
        RETURN false;
    END IF;

    FOR v_leg IN SELECT value FROM jsonb_array_elements(p_legs) LOOP
        IF jsonb_typeof(v_leg) <> 'object' THEN
            RETURN false;
        END IF;
        IF (v_leg - ARRAY['routes', 'from', 'to', 'dir']) <> '{}'::jsonb
           OR jsonb_typeof(v_leg -> 'routes') IS DISTINCT FROM 'array'
           OR jsonb_typeof(v_leg -> 'from') IS DISTINCT FROM 'string'
           OR (v_leg ->> 'from') !~ '^[A-Z0-9]{2,5}$'
           OR (v_leg ? 'to') = (v_leg ? 'dir') THEN
            RETURN false;
        END IF;
        IF v_leg ? 'to' AND (
            jsonb_typeof(v_leg -> 'to') <> 'string' OR (v_leg ->> 'to') !~ '^[A-Z0-9]{2,5}$'
        ) THEN
            RETURN false;
        END IF;
        IF v_leg ? 'dir' AND (
            jsonb_array_length(p_legs) <> 1 OR (v_leg -> 'dir') NOT IN ('"N"'::jsonb, '"S"'::jsonb)
        ) THEN
            RETURN false;
        END IF;
        IF jsonb_array_length(v_leg -> 'routes') NOT BETWEEN 1 AND 8 THEN
            RETURN false;
        END IF;
        FOR v_route IN SELECT value FROM jsonb_array_elements(v_leg -> 'routes') LOOP
            IF jsonb_typeof(v_route) <> 'string' OR (v_route #>> '{}') !~ '^[A-Z0-9]{1,3}$' THEN
                RETURN false;
            END IF;
        END LOOP;
    END LOOP;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION internal.valid_commute_legs(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_my_commutes()
RETURNS TABLE (
    commute_id uuid,
    commute_name text,
    legs jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT c.commute_id, c.commute_name, c.legs
    FROM public.saved_commutes c
    JOIN public.players p ON p.id = c.player_id
    WHERE p.auth_user_id = auth.uid()
    ORDER BY c.created_at, c.commute_id;
$$;

REVOKE ALL ON FUNCTION public.get_my_commutes()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_my_commutes()
TO authenticated;

CREATE FUNCTION public.save_my_commute(
    p_commute_id uuid,
    p_name text,
    p_legs jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_player uuid;
BEGIN
    SELECT id INTO v_player
    FROM public.players
    WHERE auth_user_id = auth.uid();

    IF v_player IS NULL THEN
        RAISE EXCEPTION 'Authenticated player required';
    END IF;

    IF p_commute_id IS NULL
       OR p_name IS NULL
       OR length(btrim(p_name)) NOT BETWEEN 1 AND 24 THEN
        RAISE EXCEPTION 'Invalid commute name';
    END IF;

    IF NOT internal.valid_commute_legs(p_legs) THEN
        RAISE EXCEPTION 'Invalid commute';
    END IF;

    -- One save at a time per player, so two devices cannot both take the last free place.
    PERFORM pg_advisory_xact_lock(hashtextextended('saved_commutes:' || v_player::text, 0));

    UPDATE public.saved_commutes
    SET commute_name = btrim(p_name), legs = p_legs, updated_at = clock_timestamp()
    WHERE player_id = v_player AND commute_id = p_commute_id;

    IF NOT FOUND THEN
        IF (SELECT count(*) FROM public.saved_commutes WHERE player_id = v_player) >= 6 THEN
            RAISE EXCEPTION 'Commute limit reached';
        END IF;

        INSERT INTO public.saved_commutes (player_id, commute_id, commute_name, legs)
        VALUES (v_player, p_commute_id, btrim(p_name), p_legs);
    END IF;

    RETURN p_commute_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_my_commute(uuid, text, jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_my_commute(uuid, text, jsonb)
TO authenticated;

CREATE FUNCTION public.delete_my_commute(
    p_commute_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_player uuid;
BEGIN
    SELECT id INTO v_player
    FROM public.players
    WHERE auth_user_id = auth.uid();

    IF v_player IS NULL THEN
        RAISE EXCEPTION 'Authenticated player required';
    END IF;

    DELETE FROM public.saved_commutes
    WHERE player_id = v_player AND commute_id = p_commute_id;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_commute(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.delete_my_commute(uuid)
TO authenticated;

-- Lets the API see the new functions straight away.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- How often MTA arrival estimates were within 2 minutes. Shown on saved commutes and in a market page's Line history:
-- nothing here is read by markets, quotes or settlement. Going live and undo steps: docs/accuracy-setup.md
BEGIN;

-- ALL: one station and direction, every measured day. WEEK: the same, last 7 complete days.
-- YESTERDAY: a whole line on the last complete day, so stop_id is empty. MONTH: a whole line in one calendar month,
-- for trains 5-10 minutes away. A line has one MONTH row per month, which is why first_day is in the key.
-- The checks repeat the minimum sample, so a tag with too little data can't be stored.
CREATE TABLE public.accuracy_tags (
    scope text NOT NULL CHECK (scope IN ('ALL', 'WEEK', 'YESTERDAY', 'MONTH')),
    line text NOT NULL CHECK (line ~ '^[1-7A-GJLMNQRSWZ]$'),
    stop_id text NOT NULL,
    minutes_away text NOT NULL CHECK (minutes_away IN ('0-2', '2-5', '5-10', '10-15', '15-20')),
    pct_within_2_min numeric(4, 1) NOT NULL CHECK (pct_within_2_min BETWEEN 0 AND 100),
    matched_trains integer NOT NULL CHECK (matched_trains >= 750),
    days integer NOT NULL,
    first_day date NOT NULL,
    last_day date NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, line, stop_id, minutes_away, first_day),
    CHECK (days <= last_day - first_day + 1),
    CHECK (CASE WHEN scope = 'YESTERDAY' THEN stop_id = '' AND first_day = last_day AND days = 1
                WHEN scope = 'MONTH' THEN stop_id = '' AND minutes_away = '5-10' AND days >= 5
                    AND date_trunc('month', first_day::timestamp) = date_trunc('month', last_day::timestamp)
                ELSE stop_id ~ '^[0-9A-Z][0-9]{2}[NS]$' AND days >= 5 END)
);

-- No policies on purpose: browsers use the two get_ functions, never the table. The server role loses direct
-- access too, so every write goes through replace_accuracy_tags.
ALTER TABLE public.accuracy_tags ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.accuracy_tags
FROM PUBLIC, anon, authenticated, service_role;

-- Tags for the stations asked for, plus the few whole-line rows.
CREATE FUNCTION public.get_accuracy_tags(p_stops text[])
RETURNS TABLE (
    scope text, line text, stop_id text, minutes_away text,
    pct_within_2_min numeric, first_day date, last_day date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT t.scope, t.line, t.stop_id, t.minutes_away, t.pct_within_2_min, t.first_day, t.last_day
    FROM public.accuracy_tags t
    WHERE cardinality(p_stops) BETWEEN 1 AND 10
      AND (t.scope = 'YESTERDAY' OR t.stop_id = ANY(p_stops));
$$;

-- One whole line by month, newest first.
CREATE FUNCTION public.get_line_accuracy(p_line text)
RETURNS TABLE (pct_within_2_min numeric, first_day date, last_day date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT t.pct_within_2_min, t.first_day, t.last_day
    FROM public.accuracy_tags t
    WHERE t.scope = 'MONTH' AND t.line = p_line
    ORDER BY t.first_day DESC
    LIMIT 12;
$$;

-- Swaps in a full new set of tags. If anything is wrong with the upload, the old tags stay.
CREATE FUNCTION public.replace_accuracy_tags(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_count integer;
BEGIN
    IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
        RAISE EXCEPTION 'Expected a list of tags';
    END IF;
    -- Lines 1-7 alone are about 4,300 rows.
    IF jsonb_array_length(p_rows) < 1000 THEN
        RAISE EXCEPTION 'Too few tags: %', jsonb_array_length(p_rows);
    END IF;

    LOCK TABLE public.accuracy_tags IN SHARE ROW EXCLUSIVE MODE; -- one upload at a time; reading still works
    DELETE FROM public.accuracy_tags WHERE true; -- Supabase refuses a DELETE that has no WHERE
    INSERT INTO public.accuracy_tags (
        scope, line, stop_id, minutes_away, pct_within_2_min, matched_trains, days, first_day, last_day
    )
    SELECT r.scope, r.line, r.stop_id, r.minutes_away, r.pct_within_2_min, r.matched_trains, r.days, r.first_day, r.last_day
    FROM jsonb_to_recordset(p_rows) AS r(
        scope text, line text, stop_id text, minutes_away text, pct_within_2_min numeric,
        matched_trains integer, days integer, first_day date, last_day date
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.get_accuracy_tags(text[])
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_line_accuracy(text)
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.replace_accuracy_tags(jsonb)
FROM PUBLIC, anon, authenticated, service_role;

-- Saved commutes need an account, so signed-out visitors don't need the station tags. Guests can open a market page.
GRANT EXECUTE ON FUNCTION public.get_accuracy_tags(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_line_accuracy(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_accuracy_tags(jsonb) TO service_role;

-- Lets the API see the new functions straight away.
NOTIFY pgrst, 'reload schema';

COMMIT;

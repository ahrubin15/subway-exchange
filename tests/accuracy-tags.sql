-- Checks migration 0056 on a LOCAL Postgres that has the roles anon, authenticated and service_role.
-- Never run it on the live database. It stops at the first failure and undoes everything at the end.
BEGIN;

CREATE FUNCTION pg_temp.run_as(p_role text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_result text;
BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql INTO v_result;
    RESET ROLE;
    RETURN coalesce(v_result, '(none)');
EXCEPTION WHEN OTHERS THEN -- also puts the role back
    RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;
CREATE FUNCTION pg_temp.expect(p_what text, p_got text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got !~ p_pattern THEN RAISE EXCEPTION 'FAILED: % (got: %)', p_what, p_got; END IF;
    RAISE NOTICE 'ok: %', p_what;
END;
$$;
-- 1,400 station rows and 35 line rows. p_change is merged into the first row, to break it.
CREATE FUNCTION pg_temp.upload(p_change jsonb DEFAULT '{}', p_percent numeric DEFAULT 70) RETURNS jsonb LANGUAGE sql AS $$
    WITH ranges AS (SELECT unnest(ARRAY['0-2', '2-5', '5-10', '10-15', '15-20']) AS r),
    station AS (
        SELECT jsonb_build_object('scope', s, 'line', '6', 'stop_id', (600 + n)::text || d, 'minutes_away', r,
            'pct_within_2_min', p_percent, 'matched_trains', 750, 'days', 5, 'first_day', '2026-12-20', 'last_day', '2026-12-26') AS x
        FROM ranges, unnest(ARRAY['ALL', 'WEEK']) s, unnest(ARRAY['N', 'S']) d, generate_series(1, 70) n
    ), whole AS (
        SELECT jsonb_build_object('scope', 'YESTERDAY', 'line', n::text, 'stop_id', '', 'minutes_away', r,
            'pct_within_2_min', p_percent, 'matched_trains', 2000, 'days', 1, 'first_day', '2026-12-26', 'last_day', '2026-12-26') AS x
        FROM ranges, generate_series(1, 7) n
    ), ordered AS (SELECT x, row_number() OVER () AS i FROM (SELECT x FROM station UNION ALL SELECT x FROM whole) a)
    SELECT jsonb_agg(CASE WHEN i = 1 THEN x || p_change ELSE x END) FROM ordered;
$$;
CREATE FUNCTION pg_temp.send(p_rows jsonb, p_role text DEFAULT 'service_role') RETURNS text LANGUAGE sql AS $$
    SELECT pg_temp.run_as(p_role, format('SELECT public.replace_accuracy_tags(%L::jsonb)', p_rows));
$$;

DO $$
DECLARE
    v_role text; v_sql text; v_bad jsonb;
    v_read text := 'SELECT count(*) || '' rows, '' || min(pct_within_2_min) FROM public.get_accuracy_tags(ARRAY[''601N'', ''631S''])';
BEGIN
    PERFORM pg_temp.expect('row level security is on', (SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.accuracy_tags'::regclass), '^true$');
    PERFORM pg_temp.expect('the server role can upload', pg_temp.send(pg_temp.upload()), '^1435$');

    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        FOREACH v_sql IN ARRAY ARRAY[
            'SELECT count(*)::text FROM public.accuracy_tags',
            'INSERT INTO public.accuracy_tags SELECT * FROM public.accuracy_tags RETURNING line',
            'INSERT INTO public.accuracy_tags DEFAULT VALUES RETURNING line',
            'UPDATE public.accuracy_tags SET pct_within_2_min = 99 RETURNING line',
            'DELETE FROM public.accuracy_tags RETURNING line',
            'TRUNCATE public.accuracy_tags'
        ] LOOP
            PERFORM pg_temp.expect(v_role || ' cannot touch the table: ' || split_part(v_sql, ' ', 1), pg_temp.run_as(v_role, v_sql), '^42501 ');
        END LOOP;
    END LOOP;
    PERFORM pg_temp.expect('signed-in players cannot upload', pg_temp.send(pg_temp.upload(), 'authenticated'), '^42501 ');
    PERFORM pg_temp.expect('visitors cannot upload', pg_temp.send(pg_temp.upload(), 'anon'), '^42501 ');
    PERFORM pg_temp.expect('visitors cannot read', pg_temp.run_as('anon', v_read), '^42501 ');
    -- 2 stations x 5 ranges x 2 scopes, plus 35 line rows
    PERFORM pg_temp.expect('signed-in players can read', pg_temp.run_as('authenticated', v_read), '^55 rows, 70.0$');
    PERFORM pg_temp.expect('no stations gives nothing', pg_temp.run_as('authenticated', 'SELECT count(*) FROM public.get_accuracy_tags(''{}'')'), '^0$');
    PERFORM pg_temp.expect('null gives nothing', pg_temp.run_as('authenticated', 'SELECT count(*) FROM public.get_accuracy_tags(NULL)'), '^0$');
    PERFORM pg_temp.expect('too many stations gives nothing', pg_temp.run_as('authenticated', 'SELECT count(*) FROM public.get_accuracy_tags(array_fill(''601N''::text, ARRAY[11]))'), '^0$');

    PERFORM pg_temp.expect('a second upload replaces the first', pg_temp.send(pg_temp.upload('{}', 80)), '^1435$');
    PERFORM pg_temp.expect('and leaves no old rows', (SELECT count(*) || ' ' || min(pct_within_2_min) FROM public.accuracy_tags), '^1435 80.0$');

    -- Two months for one line, and one for another.
    PERFORM pg_temp.expect('months are accepted', pg_temp.send(pg_temp.upload('{}', 80) || '[
        {"scope": "MONTH", "line": "4", "stop_id": "", "minutes_away": "5-10", "pct_within_2_min": 85, "matched_trains": 9000, "days": 25, "first_day": "2026-12-02", "last_day": "2026-12-26"},
        {"scope": "MONTH", "line": "4", "stop_id": "", "minutes_away": "5-10", "pct_within_2_min": 88, "matched_trains": 9000, "days": 31, "first_day": "2027-01-01", "last_day": "2027-01-31"},
        {"scope": "MONTH", "line": "A", "stop_id": "", "minutes_away": "5-10", "pct_within_2_min": 83, "matched_trains": 9000, "days": 11, "first_day": "2026-12-15", "last_day": "2026-12-27"}]'), '^1438$');
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        PERFORM pg_temp.expect(v_role || ' can read one line by month, newest first', pg_temp.run_as(v_role,
            'SELECT string_agg(first_day || '' '' || pct_within_2_min, '', '') FROM public.get_line_accuracy(''4'')'), '^2027-01-01 88.0, 2026-12-02 85.0$');
    END LOOP;
    PERFORM pg_temp.expect('an unknown line gives nothing', pg_temp.run_as('anon', 'SELECT count(*) FROM public.get_line_accuracy(''X'')'), '^0$');
    PERFORM pg_temp.expect('months stay out of the station tags', pg_temp.run_as('authenticated', v_read), '^55 rows, 80.0$');

    PERFORM pg_temp.expect('lettered lines are accepted', pg_temp.send(pg_temp.upload('{"line": "A", "stop_id": "A27N"}', 80)), '^1435$');

    PERFORM pg_temp.expect('an empty upload is refused', pg_temp.send('[]'), 'Too few tags: 0');
    PERFORM pg_temp.expect('a small upload is refused', pg_temp.send((SELECT jsonb_agg(x) FROM (SELECT x FROM jsonb_array_elements(pg_temp.upload()) x LIMIT 999) a)), 'Too few tags: 999');
    PERFORM pg_temp.expect('something that is not a list is refused', pg_temp.send('{"a": 1}'), 'Expected a list');
    PERFORM pg_temp.expect('nothing at all is refused', pg_temp.run_as('service_role', 'SELECT public.replace_accuracy_tags(NULL)'), 'Expected a list');
    FOREACH v_bad IN ARRAY ARRAY[
        '{"matched_trains": 749}', '{"days": 4}', '{"days": 8}', '{"line": "H"}', '{"line": "6X"}', '{"stop_id": "601"}', '{"stop_id": "a27N"}', '{"stop_id": ""}', '{"minutes_away": "20-25"}',
        '{"pct_within_2_min": 101}', '{"pct_within_2_min": null}', '{"first_day": null}', '{"scope": "YEAR"}', '{"scope": "MONTH"}', '{"scope": "YESTERDAY"}',
        '{"scope": "MONTH", "stop_id": ""}', '{"scope": "MONTH", "stop_id": "", "minutes_away": "5-10", "days": 4}',
        '{"scope": "MONTH", "stop_id": "", "minutes_away": "5-10", "first_day": "2026-11-20"}'
    ]::jsonb[] LOOP
        PERFORM pg_temp.expect('one bad row refuses the whole upload: ' || v_bad::text, pg_temp.send(pg_temp.upload(v_bad, 10)), '^23(514|502) ');
    END LOOP;
    PERFORM pg_temp.expect('a repeated tag is refused', pg_temp.send(pg_temp.upload('{}', 10) || (pg_temp.upload('{}', 10)->0)), '^23505 ');
    PERFORM pg_temp.expect('refused uploads leave the old tags in place', (SELECT count(*) || ' ' || min(pct_within_2_min) FROM public.accuracy_tags), '^1435 80.0$');
END;
$$;

ROLLBACK;

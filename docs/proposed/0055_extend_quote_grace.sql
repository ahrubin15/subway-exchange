-- PROPOSED, NOT APPLIED. Needs review by the owner of the p5_beta engine.
--
-- Closes the 2 to 3.5 second gap between price updates by extending the existing grace period from 8 to 16 seconds.
-- The 30-second quote lifetime, its table constraint and the publishing functions are not touched.
-- Trade-off: a price can be sold on a train reading up to 46 seconds old, instead of 38.
--
-- Purchases and listings share this rule, so all three functions change together or not at all:
--   internal.p5_live_quote_policy  which quotes may be shown and sold
--   public.get_open_markets        the expiry time sent to the website
--   internal.accept_ticket         the final check when a ticket is bought
BEGIN;

DO $migration$
DECLARE
    v_edit record;
    v_oid oid;
    v_definition text;
BEGIN
    FOR v_edit IN
        SELECT * FROM (VALUES
            (1, 'internal', 'p5_live_quote_policy', 'p_now-p_source<interval ''38 seconds''', 'p_now-p_source<interval ''46 seconds'''),
            (2, 'internal', 'p5_live_quote_policy', 'p_now<p_expires+interval ''8 seconds''', 'p_now<p_expires+interval ''16 seconds'''),
            (3, 'public', 'get_open_markets', 'q.expires_at + interval ''8 seconds''', 'q.expires_at + interval ''16 seconds'''),
            (4, 'internal', 'accept_ticket', '=''p5_beta'')::int * interval ''8 seconds''', '=''p5_beta'')::int * interval ''16 seconds''')
        ) AS e(step, schema_name, function_name, old_text, new_text)
        ORDER BY step
    LOOP
        -- STRICT: stop if the function is missing or has more than one version.
        SELECT p.oid INTO STRICT v_oid
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = v_edit.schema_name AND p.proname = v_edit.function_name;

        v_definition := pg_catalog.pg_get_functiondef(v_oid);

        -- Production can be newer than this repo. Change nothing unless the text is there exactly once.
        IF length(v_definition) - length(replace(v_definition, v_edit.old_text, '')) <> length(v_edit.old_text) THEN
            RAISE EXCEPTION '%.% is not as expected (step %). Nothing was changed.',
                v_edit.schema_name, v_edit.function_name, v_edit.step;
        END IF;

        EXECUTE replace(v_definition, v_edit.old_text, v_edit.new_text);
    END LOOP;
END;
$migration$;

COMMIT;

-- Undo: run the same block with the old_text and new_text columns swapped: AS e(step, schema_name, function_name, new_text, old_text).

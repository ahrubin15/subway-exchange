-- Run in a disposable database after installing the core schema and server.sql.
BEGIN;

DO $test$
DECLARE
    template_id uuid;
    market_id uuid;
    other_market_id uuid;
    test_market_id uuid;
    alice uuid;
    bob uuid;
    tester uuid;
    yes_quote uuid;
    no_quote uuid;
    other_quote uuid;
    snapshot record;
BEGIN
    INSERT INTO public.market_templates (name, version, immutable_rule)
    VALUES ('hybrid-odds-test', 1, '{}') RETURNING id INTO template_id;
    INSERT INTO public.markets (template_id, rule_snapshot, status, lock_at, outcome_deadline)
    VALUES (template_id, '{"environment":"p5_beta"}', 'OPEN', now() + interval '1 hour', now() + interval '2 hours')
    RETURNING id INTO market_id;
    INSERT INTO public.markets (template_id, rule_snapshot, status, lock_at, outcome_deadline)
    VALUES (template_id, '{"environment":"p5_beta"}', 'OPEN', now() + interval '1 hour', now() + interval '2 hours')
    RETURNING id INTO other_market_id;
    INSERT INTO public.markets (template_id, rule_snapshot, status, lock_at, outcome_deadline)
    VALUES (template_id, '{"environment":"test"}', 'OPEN', now() + interval '1 hour', now() + interval '2 hours')
    RETURNING id INTO test_market_id;
    INSERT INTO public.players (username, is_test) VALUES ('hybrid_test_alice', false) RETURNING id INTO alice;
    INSERT INTO public.players (username, is_test) VALUES ('hybrid_test_bob', false) RETURNING id INTO bob;
    INSERT INTO public.players (username, is_test) VALUES ('hybrid_test_device', true) RETURNING id INTO tester;
    INSERT INTO public.quotes (market_id, side, ask_ppm, model_version, expires_at)
    VALUES (market_id, 'YES', 500000, 'test', now() + interval '30 seconds') RETURNING id INTO yes_quote;
    INSERT INTO public.quotes (market_id, side, ask_ppm, model_version, expires_at)
    VALUES (market_id, 'NO', 500000, 'test', now() + interval '30 seconds') RETURNING id INTO no_quote;
    INSERT INTO public.quotes (market_id, side, ask_ppm, model_version, expires_at)
    VALUES (other_market_id, 'YES', 500000, 'test', now() + interval '30 seconds') RETURNING id INTO other_quote;

    SELECT * INTO STRICT snapshot FROM internal.hybrid_market_odds(market_id, 600000);
    IF snapshot.fair_yes_ppm <> 600000 THEN RAISE EXCEPTION 'Empty ledger changed baseline'; END IF;

    INSERT INTO public.tickets (player_id, market_id, quote_id, side, stake_minor, gross_win_minor, status, client_request_key) VALUES
        (alice, market_id, yes_quote, 'YES', 3500, 7000, 'OPEN', 'alice-first'),
        (alice, market_id, yes_quote, 'YES', 3500, 7000, 'OPEN', 'alice-second'),
        (alice, market_id, no_quote, 'NO', 5000, 10000, 'VOIDED', 'alice-voided'),
        (tester, market_id, no_quote, 'NO', 5000, 10000, 'OPEN', 'tester-excluded'),
        (bob, other_market_id, other_quote, 'YES', 5000, 10000, 'OPEN', 'bob-elsewhere');
    SELECT * INTO STRICT snapshot FROM internal.hybrid_market_odds(market_id, 600000);
    IF snapshot.fair_yes_ppm <> 620000 OR snapshot.flow_shift_ppm <> 20000
        OR snapshot.effective_yes_contract_minor <> 10000 OR snapshot.effective_no_contract_minor <> 0
    THEN RAISE EXCEPTION 'Fill weighting, caps, or isolation changed: %', snapshot;
    END IF;

    INSERT INTO public.tickets (player_id, market_id, quote_id, side, stake_minor, gross_win_minor, client_request_key)
    VALUES (bob, market_id, no_quote, 'NO', 5000, 10000, 'bob-offset');
    SELECT * INTO STRICT snapshot FROM internal.hybrid_market_odds(market_id, 480000);
    IF snapshot.fair_yes_ppm <> 480000 OR snapshot.effective_no_contract_minor <> 10000
    THEN RAISE EXCEPTION 'Balanced flow should preserve the refreshed baseline: %', snapshot;
    END IF;

    UPDATE public.markets m SET status = 'LOCKED' WHERE m.id = market_id;
    IF EXISTS (SELECT 1 FROM internal.hybrid_market_odds(market_id, 600000))
        OR EXISTS (SELECT 1 FROM internal.hybrid_market_odds(test_market_id, 600000))
        OR EXISTS (SELECT 1 FROM internal.hybrid_market_odds(other_market_id, 1000000))
    THEN RAISE EXCEPTION 'Ineligible market or baseline returned a price';
    END IF;
    IF has_function_privilege('anon', 'internal.hybrid_market_odds(uuid,integer)', 'EXECUTE')
        OR has_function_privilege('authenticated', 'internal.hybrid_market_odds(uuid,integer)', 'EXECUTE')
    THEN RAISE EXCEPTION 'Client roles have access to the pricing function';
    END IF;
END;
$test$;

ROLLBACK;

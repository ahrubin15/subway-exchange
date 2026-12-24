-- Review candidate. Load explicitly in a staging database with the core ledger.
-- The production quote publisher must opt in by calling this internal function.
BEGIN;

CREATE FUNCTION internal.hybrid_market_odds(
    p_market_id uuid,
    p_baseline_yes_ppm integer
)
RETURNS TABLE (
    fair_yes_ppm integer,
    flow_shift_ppm integer,
    effective_yes_contract_minor numeric,
    effective_no_contract_minor numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
WITH market AS (
    SELECT m.id
    FROM public.markets m
    WHERE m.id = p_market_id
      AND m.rule_snapshot->>'environment' = 'p5_beta'
      AND m.status = 'OPEN'
      AND statement_timestamp() < m.lock_at
      AND p_baseline_yes_ppm BETWEEN 1 AND 999999
), settings AS (
    -- Volume is in hundredths of one contract. The max shift is 8 percentage points.
    SELECT 10000::numeric AS account_cap, 30000::numeric AS depth, 80000::numeric AS max_shift
), per_player AS (
    SELECT t.player_id,
        coalesce(sum(t.gross_win_minor) FILTER (WHERE t.side = 'YES'), 0) AS yes_volume,
        sum(t.gross_win_minor) AS total_volume
    FROM market m
    JOIN public.tickets t ON t.market_id = m.id
    JOIN public.players p ON p.id = t.player_id AND NOT p.is_test
    WHERE t.status = 'OPEN' AND t.accepted_at <= statement_timestamp()
    GROUP BY t.player_id
), capped AS (
    SELECT least(p.total_volume, s.account_cap) AS total_volume,
        CASE WHEN p.total_volume > s.account_cap
             THEN round(p.yes_volume * s.account_cap / p.total_volume)
             ELSE p.yes_volume
        END AS yes_volume
    FROM per_player p CROSS JOIN settings s
), volume AS (
    SELECT coalesce(sum(c.yes_volume), 0) AS y,
        coalesce(sum(c.total_volume - c.yes_volume), 0) AS n
    FROM capped c
), priced AS (
    SELECT greatest(1, least(999999, p_baseline_yes_ppm +
        round(s.max_shift * (v.y - v.n) / (s.depth + v.y + v.n))))::integer AS fair, v.y, v.n
    FROM market CROSS JOIN volume v CROSS JOIN settings s
)
SELECT p.fair, p.fair - p_baseline_yes_ppm, p.y, p.n
FROM priced p;
$$;

REVOKE ALL ON FUNCTION internal.hybrid_market_odds(uuid, integer) FROM PUBLIC, anon, authenticated;

COMMIT;

-- Public settlement results for the non-transferable guest practice wallet.
-- This is independent of Ben's saved-commutes migration and the account ledger.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_guest_market_outcomes(p_market_ids uuid[])
RETURNS TABLE (market_id uuid, decision text, decided_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT m.id, o.decision, o.decided_at
    FROM public.markets m
    JOIN public.market_outcomes o ON o.market_id = m.id
    WHERE cardinality(p_market_ids) BETWEEN 1 AND 2
      AND m.id = ANY(p_market_ids)
      AND m.rule_snapshot->>'environment' IN ('p5_beta', 'lt_beta')
      AND EXISTS (SELECT 1 FROM public.quotes q WHERE q.market_id = m.id AND q.issued_at <= m.lock_at)
      AND m.lock_at <= now()
      AND ((m.status = 'SETTLED_YES' AND o.decision = 'YES')
        OR (m.status = 'SETTLED_NO' AND o.decision = 'NO')
        OR (m.status = 'VOIDED' AND o.decision = 'VOID'));
$$;

REVOKE ALL ON FUNCTION public.get_guest_market_outcomes(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_market_outcomes(uuid[]) TO anon, authenticated;

COMMIT;

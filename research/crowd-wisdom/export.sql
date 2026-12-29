-- Read-only export of every bet whose market has a result. One SELECT; it changes nothing.
--
-- Returns a single text cell: a header line, a CSV with one row per bet, then "# end".
-- The header carries a row count and checksum so bets.py can prove the copy is complete.
--
-- Privacy: no names, emails or user IDs. Players get a random number, reshuffled on every export.
-- Engine estimate: both live engines sell YES at (estimate + 2 points) and NO at (102 points - estimate).
with settings as (
  select 0 as cutoff_seconds_before_lock   -- must match settings.json; run.py stops if it doesn't
),
player_numbers as materialized (
  select player_id, row_number() over (order by random()) as player
  from (select distinct player_id from public.tickets) p
),
bets as (
  select n.player,
         exists (select 1 from public.players p join internal.founder_accounts f on f.auth_user_id = p.auth_user_id
                 where p.id = t.player_id) as founder,
         m.rule_snapshot->>'environment' as environment,
         m.id as market,
         m.rule_snapshot->>'route_id' as line,
         m.rule_snapshot->>'stop_id' as stop,
         t.side,
         t.stake_minor / 100.0 as stake,
         t.accepted_at as bet_at,
         -- The price this player was actually sold.
         case when t.side = 'YES' then sold.ask_ppm - 20000 else 1020000 - sold.ask_ppm end / 1000000.0 as engine_yes_at_bet,
         m.lock_at,
         m.lock_at - s.cutoff_seconds_before_lock * interval '1 second' as cutoff_at,
         -- The last price published at or before the cutoff. Never anything later.
         latest.issued_at as cutoff_estimate_at,
         (latest.ask_ppm - 20000) / 1000000.0 as engine_yes_at_cutoff,
         o.decision as result,
         o.decided_at as settled_at
  from public.tickets t
  cross join settings s
  join player_numbers n on n.player_id = t.player_id
  join public.markets m on m.id = t.market_id
  join public.market_outcomes o on o.market_id = m.id
  left join public.quotes sold on sold.id = t.quote_id
  left join lateral (
    select q.issued_at, q.ask_ppm from public.quotes q
    where q.market_id = m.id and q.side = 'YES'
      and q.issued_at <= m.lock_at - s.cutoff_seconds_before_lock * interval '1 second'
    order by q.issued_at desc, q.id desc limit 1
  ) latest on true
),
lines as (
  select row_number() over (order by bet_at, market, player) as i,
         concat_ws(',',
           player, founder::text, coalesce(environment, ''), market, coalesce(line, ''), coalesce(stop, ''), side, round(stake, 2),
           to_char(bet_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           coalesce(round(engine_yes_at_bet, 6)::text, ''),
           to_char(lock_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           to_char(cutoff_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           coalesce(to_char(cutoff_estimate_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
           coalesce(round(engine_yes_at_cutoff, 6)::text, ''),
           result,
           to_char(settled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) as line
  from bets
),
body as (
  select count(*) as n, coalesce(string_agg(line, E'\n' order by i), '') as text from lines
)
select concat_ws(E'\n',
  '# crowd-wisdom export v1; rows=' || n
    || '; md5=' || md5(text)
    || '; exported_at=' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    || '; cutoff_seconds_before_lock=' || (select cutoff_seconds_before_lock from settings)
    || '; unsettled_bets=' || (select count(*) from public.tickets t
                               where not exists (select 1 from public.market_outcomes o where o.market_id = t.market_id)),
  'player,founder,environment,market,line,stop,side,stake,bet_at,engine_yes_at_bet,lock_at,cutoff_at,cutoff_estimate_at,engine_yes_at_cutoff,result,settled_at',
  text,
  '# end') as export
from body;

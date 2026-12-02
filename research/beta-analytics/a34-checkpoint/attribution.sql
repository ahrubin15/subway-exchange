-- Receipt migration. Keep collection disabled until integration validation.
-- Service-only RPCs; no direct guest table access. Proofs are opaque and single use.
-- Capture ONLY at account creation; later changes to raw_user_meta_data are ignored.
-- No auth.users trigger is installed by this migration. Install separately only after the launch gate.
set local lock_timeout='1s';
create table analytics.registration_bindings (
  attempt_id uuid primary key,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  bound_at timestamptz not null default now()
);
create index analytics_registration_bindings_bound_idx on analytics.registration_bindings(bound_at);
alter table analytics.registration_bindings enable row level security;
revoke all on analytics.registration_bindings from public,anon,authenticated;
grant select on analytics.registration_bindings to service_role;
create function analytics.capture_registration_binding_v2() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare marker text;
begin
  if tg_table_schema<>'auth' or tg_table_name<>'users' or tg_op<>'INSERT' then return new; end if;
  if not coalesce((select enabled from analytics.control where singleton),false) then return new; end if;
  marker:=new.raw_user_meta_data->>'sx_analytics_attempt';
  if new.is_anonymous or marker is null or length(marker)<>36 or marker !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return new; end if;
  insert into analytics.registration_bindings(attempt_id,auth_user_id) values(marker::uuid,new.id) on conflict do nothing;
  return new;
exception when others then
  -- Fail open; never make optional analytics a condition of signup.
  return new;
end $$;
revoke all on function analytics.capture_registration_binding_v2() from public,anon,authenticated,service_role;

create table analytics.registration_receipts (
  attempt_event_id uuid primary key references analytics.events(event_id) on delete cascade,
  attempt_id uuid not null unique,
  visitor_id uuid not null,
  session_id uuid not null,
  environment text not null check(environment in ('development','beta')),
  proof_hash bytea not null unique,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '48 hours',
  claimed_at timestamptz,
  player_id uuid references public.players(id) on delete cascade,
  check ((claimed_at is null)=(player_id is null)),
  unique(visitor_id,session_id,environment)
);
create index analytics_registration_receipts_expiry_idx on analytics.registration_receipts(expires_at);
alter table analytics.registration_receipts enable row level security;
revoke all on analytics.registration_receipts from public,anon,authenticated;
grant select,insert,update on analytics.registration_receipts to service_role;
-- Atomically ingest and issue proof only for a newly accepted registration event.
-- Never issue a new receipt for a duplicate event or an authenticated batch.
create function public.ingest_analytics_with_receipt_v1(p_events jsonb,p_environment text,p_auth_user_id uuid default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare r jsonb; e record; proof uuid; inserted_count integer; candidate uuid; existed boolean;
begin
 if current_user not in ('service_role','postgres') then raise exception 'Service only' using errcode='42501'; end if;
 if jsonb_typeof(p_events) is distinct from 'array' or octet_length(p_events::text)>32768 then return jsonb_build_object('status','invalid_batch'); end if;
 if jsonb_array_length(p_events)>20 then return jsonb_build_object('status','invalid_batch'); end if;
 if p_auth_user_id is null then
   -- At most one registration submission receipt per request. Invalid UUID is handled by base ingest.
   select case when (x->>'event_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then (x->>'event_id')::uuid end into candidate
   from jsonb_array_elements(p_events) x where x->>'event_name'='registration_submitted' limit 1;
   if candidate is not null then
     perform pg_advisory_xact_lock(hashtextextended(candidate::text,0));
     select exists(select 1 from analytics.events where event_id=candidate) into existed;
   end if;
 end if;
 r:=public.ingest_beta_analytics_v1(p_events,p_environment,p_auth_user_id);
 if r->>'status'<>'ok' or candidate is null or coalesce(existed,true) then return r; end if;
 select event_id,visitor_id,session_id,environment,properties->>'attempt_id' as attempt_id into e from analytics.events
 where event_id=candidate and event_name='registration_submitted' and player_id is null and environment=p_environment and received_at=now();
 if not found or e.attempt_id is null or e.attempt_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return r; end if;
 proof:=gen_random_uuid();
 insert into analytics.registration_receipts(attempt_event_id,attempt_id,visitor_id,session_id,environment,proof_hash)
 values(e.event_id,e.attempt_id::uuid,e.visitor_id,e.session_id,e.environment,sha256(convert_to(proof::text,'UTF8')))
 on conflict do nothing;
 get diagnostics inserted_count=row_count;
 if inserted_count=1 then return r||jsonb_build_object('registration_receipt',proof,'attempt_event_id',e.event_id); end if;
 return r;
end $$;
revoke all on function public.ingest_analytics_with_receipt_v1(jsonb,text,uuid) from public,anon,authenticated;
grant execute on function public.ingest_analytics_with_receipt_v1(jsonb,text,uuid) to service_role;
-- Narrow private lookup: verified, non-test, newly created account only.
create function analytics.new_verified_player_for_receipt(p_user uuid,p_attempt uuid,p_issued timestamptz,p_expires timestamptz)
returns uuid language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select p.id from public.players p join auth.users u on u.id=p.auth_user_id
 join analytics.registration_bindings b on b.auth_user_id=u.id and b.attempt_id=p_attempt
 where u.id=p_user and not p.is_test and not u.is_anonymous and u.email_confirmed_at is not null
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
 and b.bound_at between p_issued-interval '5 minutes' and p_issued+interval '5 minutes'
 and u.created_at between p_issued-interval '5 minutes' and p_issued+interval '5 minutes'
 and p_expires>now()
 limit 1
$$;
revoke all on function analytics.new_verified_player_for_receipt(uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function analytics.new_verified_player_for_receipt(uuid,uuid,timestamptz,timestamptz) to service_role;
create function public.claim_analytics_receipt_v1(p_proof uuid,p_environment text,p_auth_user_id uuid)
returns text language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare r analytics.registration_receipts%rowtype; pid uuid;
begin
 if current_user not in ('service_role','postgres') then raise exception 'Service only' using errcode='42501'; end if;
 if not coalesce((select enabled from analytics.control where singleton),false) then return 'disabled'; end if;
 if p_proof is null or p_auth_user_id is null then return 'not_linked'; end if;
 select * into r from analytics.registration_receipts where proof_hash=sha256(convert_to(p_proof::text,'UTF8')) and environment=p_environment for update;
 if not found or r.expires_at<=now() or r.claimed_at is not null then return 'not_linked'; end if;
 pid:=analytics.new_verified_player_for_receipt(p_auth_user_id,r.attempt_id,r.issued_at,r.expires_at);
 if pid is null then return 'not_linked'; end if;
 update analytics.registration_receipts set player_id=pid,claimed_at=now() where attempt_event_id=r.attempt_event_id;
 return 'linked';
end $$;
revoke all on function public.claim_analytics_receipt_v1(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_analytics_receipt_v1(uuid,text,uuid) to service_role;
-- Reporting: join only same visitor/session/environment and events at or before the receipt event.
-- Do not rewrite raw event.player_id. Receipt + immutable account binding + verified session
-- establish attribution to a registration attempt, not proof of physical identity.

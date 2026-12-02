-- REPRODUCIBLE ROLLBACK-ONLY SQL CHECKS, after the private migration.
-- Uses synthetic Auth rows, not live Auth HTTP. Requires approved test environment.
-- Do not run with autocommit split or without ROLLBACK; temporarily locks auth.users.
begin;
set local lock_timeout='1s';
set local statement_timeout='15s';
create trigger sx_capture_registration_binding_v2 after insert on auth.users for each row when (new.raw_user_meta_data ? 'sx_analytics_attempt') execute function analytics.capture_registration_binding_v2();
do $fixtures$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
begin
  perform set_config('sx.test_a',a::text,true);perform set_config('sx.test_b',b::text,true);perform set_config('sx.test_u',u::text,true);perform set_config('sx.test_t',t::text,true);perform set_config('sx.test_x',x::text,true);perform set_config('sx.test_e',e::text,true);perform set_config('sx.test_m',m::text,true);perform set_config('sx.test_o',o::text,true);perform set_config('sx.test_v',v::text,true);perform set_config('sx.test_w',w::text,true);perform set_config('sx.test_d',d::text,true);
  insert into auth.users(id,email,created_at,email_confirmed_at,raw_user_meta_data) values(d,d::text||'@example.invalid',now(),now(),jsonb_build_object('sx_analytics_attempt',gen_random_uuid()));
  if exists(select 1 from analytics.registration_bindings where auth_user_id=d) then raise exception 'disabled capture failed'; end if;
  update analytics.control set enabled=true where singleton;
  insert into auth.users(id,email,created_at,email_confirmed_at,raw_user_meta_data) values
    (a,a::text||'@example.invalid',now(),now(),jsonb_build_object('sx_analytics_attempt',m)),
    (b,b::text||'@example.invalid',now(),now(),jsonb_build_object('sx_analytics_attempt',m)),
    (u,u::text||'@example.invalid',now(),null,jsonb_build_object('sx_analytics_attempt',v)),
    (t,t::text||'@example.invalid',now(),now(),jsonb_build_object('sx_analytics_attempt',w)),
    (x,x::text||'@example.invalid',now()-interval '1 day',now(),jsonb_build_object('sx_analytics_attempt',o)),
    (e,e::text||'@example.invalid',now(),now(),'{}');
  update auth.users set raw_user_meta_data=jsonb_build_object('sx_analytics_attempt',m) where id=e;
  if (select count(*) from analytics.registration_bindings where attempt_id=m and auth_user_id=a)<>1 then raise exception 'binding capture failed';end if;
  if exists(select 1 from analytics.registration_bindings where auth_user_id in(b,e,d)) then raise exception 'duplicate, metadata update, or disabled capture failed';end if;
  insert into public.players(auth_user_id,username,is_test) values
    (a,'qa_'||a::text,false),(b,'qa_'||b::text,false),(u,'qa_'||u::text,false),(t,'qa_'||t::text,true),(x,'qa_'||x::text,false),(e,'qa_'||e::text,false);
end $fixtures$;
set local role service_role;
do $tests$
declare
 a uuid:=current_setting('sx.test_a')::uuid; b uuid:=current_setting('sx.test_b')::uuid; u uuid:=current_setting('sx.test_u')::uuid; t uuid:=current_setting('sx.test_t')::uuid; x uuid:=current_setting('sx.test_x')::uuid; e uuid:=current_setting('sx.test_e')::uuid; m uuid:=current_setting('sx.test_m')::uuid; o uuid:=current_setting('sx.test_o')::uuid; v uuid:=current_setting('sx.test_v')::uuid; w uuid:=current_setting('sx.test_w')::uuid; base jsonb; r jsonb; proof uuid; pu uuid; pt uuid; px uuid; pe uuid;
begin
 base:=jsonb_build_object('event_id',gen_random_uuid(),'visitor_id',gen_random_uuid(),'session_id',gen_random_uuid(),'occurred_at',now(),'event_name','registration_submitted','properties',jsonb_build_object('attempt_id',m));
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base),'development',null);
 proof:=(r->>'registration_receipt')::uuid;
 if proof is null or r->>'inserted'<>'1' then raise exception 'issuance failed'; end if;
 if (select count(*) from analytics.registration_receipts where proof_hash=sha256(convert_to(proof::text,'UTF8')) and attempt_id=m)<>1 then raise exception 'hash persistence failed';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base),'development',null);
 if r ? 'registration_receipt' or r->>'duplicates'<>'1' then raise exception 'duplicate event proof failed';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base||jsonb_build_object('event_id',gen_random_uuid(),'session_id',gen_random_uuid())),'development',null);
 if r ? 'registration_receipt' then raise exception 'duplicate attempt proof failed';end if;
 if public.claim_analytics_receipt_v1(proof,'development',b)<>'not_linked' then raise exception 'wrong account accepted';end if;
 if public.claim_analytics_receipt_v1(proof,'development',e)<>'not_linked' then raise exception 'mutable metadata accepted';end if;
 if public.claim_analytics_receipt_v1(proof,'beta',a)<>'not_linked' then raise exception 'wrong environment accepted';end if;
 if public.claim_analytics_receipt_v1(gen_random_uuid(),'development',a)<>'not_linked' then raise exception 'forged receipt accepted';end if;
 if public.claim_analytics_receipt_v1(proof,'development',null)<>'not_linked' then raise exception 'anonymous claim accepted';end if;
 if public.claim_analytics_receipt_v1(proof,'development',a)<>'linked' then raise exception 'correct account rejected';end if;
 if (select count(*) from analytics.registration_receipts r where r.attempt_id=m and r.player_id=(select id from public.players where auth_user_id=a) and r.claimed_at is not null)<>1 then raise exception 'wrong stored link';end if;
 if public.claim_analytics_receipt_v1(proof,'development',a)<>'not_linked' then raise exception 'replay accepted';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base||jsonb_build_object('event_id',gen_random_uuid(),'session_id',gen_random_uuid(),'properties',jsonb_build_object('attempt_id',v))),'development',null);pu:=(r->>'registration_receipt')::uuid;
 if pu is null or public.claim_analytics_receipt_v1(pu,'development',u)<>'not_linked' then raise exception 'unverified test failed';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base||jsonb_build_object('event_id',gen_random_uuid(),'session_id',gen_random_uuid(),'properties',jsonb_build_object('attempt_id',w))),'development',null);pt:=(r->>'registration_receipt')::uuid;
 if pt is null or public.claim_analytics_receipt_v1(pt,'development',t)<>'not_linked' then raise exception 'test account exclusion failed';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base||jsonb_build_object('event_id',gen_random_uuid(),'session_id',gen_random_uuid(),'properties',jsonb_build_object('attempt_id',o))),'development',null);px:=(r->>'registration_receipt')::uuid;
 if px is null or public.claim_analytics_receipt_v1(px,'development',x)<>'not_linked' then raise exception 'old account exclusion failed';end if;
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(base||jsonb_build_object('event_id',gen_random_uuid(),'session_id',gen_random_uuid(),'properties',jsonb_build_object('attempt_id',gen_random_uuid()))),'development',a);
 if r ? 'registration_receipt' then raise exception 'authenticated issuance failed';end if;
 update analytics.registration_receipts set expires_at=now()-interval '1 second' where attempt_id=v;
 if public.claim_analytics_receipt_v1(pu,'development',u)<>'not_linked' then raise exception 'expiry test failed';end if;
 if public.ingest_analytics_with_receipt_v1('{}','development',null)->>'status'<>'invalid_batch' then raise exception 'malformed batch failed';end if;
end $tests$;
rollback;
begin;
set local lock_timeout='1s';
set local statement_timeout='10s';
create trigger sx_capture_registration_binding_v2 after insert on auth.users for each row when (new.raw_user_meta_data ? 'sx_analytics_attempt') execute function analytics.capture_registration_binding_v2();
update analytics.control set enabled=true where singleton;
do $$
declare aid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid(); e jsonb; r jsonb; proof uuid;
begin
 e:=jsonb_build_object('event_id',gen_random_uuid(),'visitor_id',gen_random_uuid(),'session_id',gen_random_uuid(),'occurred_at',now(),'event_name','registration_submitted','properties',jsonb_build_object('attempt_id',aid));
 r:=public.ingest_analytics_with_receipt_v1(jsonb_build_array(e),'development',null);
 proof:=(r->>'registration_receipt')::uuid;
 if proof is null then raise exception 'pre-signup receipt issuance failed';end if;
 if public.claim_analytics_receipt_v1(proof,'development',uid)<>'not_linked' then raise exception 'nonexistent user linked';end if;
 insert into auth.users(id,email,created_at,email_confirmed_at,raw_user_meta_data) values(uid,uid::text||'@example.invalid',now(),now(),jsonb_build_object('sx_analytics_attempt',aid));
 insert into public.players(auth_user_id,username,is_test) values(uid,'qa_'||uid::text,false);
 update analytics.registration_receipts set expires_at=now()-interval '1 second' where attempt_id=aid;
 if public.claim_analytics_receipt_v1(proof,'development',uid)<>'not_linked' then raise exception 'expired eligible account linked';end if;
 update analytics.registration_receipts set expires_at=now()+interval '48 hours' where attempt_id=aid;
 if public.claim_analytics_receipt_v1(proof,'development',uid)<>'linked' then raise exception 'receipt before signup not linked';end if;
end $$;
rollback;

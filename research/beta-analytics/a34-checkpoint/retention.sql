-- Already applied to Subway Exchange as beta_analytics_bounded_attribution_cleanup. Do not reapply blindly.
create function analytics.cleanup_attribution_v1(p_limit integer default 1000)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare n integer; b integer; cap integer:=least(1000,greatest(1,coalesce(p_limit,1000)));
begin
 if current_user not in ('postgres','service_role') then raise exception 'Service only' using errcode='42501';end if;
 with candidates as (
 select attempt_event_id from analytics.registration_receipts
 where (claimed_at is null and expires_at<=now()) or (claimed_at is not null and issued_at<now()-interval '90 days')
 order by expires_at,attempt_event_id limit cap for update skip locked
 ) delete from analytics.registration_receipts r using candidates c where r.attempt_event_id=c.attempt_event_id;
 get diagnostics n=row_count;
 with candidates as (
 select attempt_id from analytics.registration_bindings b
 where bound_at<now()-interval '49 hours'
 and not exists(select 1 from analytics.registration_receipts r where r.attempt_id=b.attempt_id and r.claimed_at is null and r.expires_at>now())
 order by bound_at,attempt_id limit cap for update skip locked
 ) delete from analytics.registration_bindings b using candidates c where b.attempt_id=c.attempt_id;
 get diagnostics b=row_count;
 return jsonb_build_object('receipts_deleted',n,'bindings_deleted',b,'limit_per_table',cap);
end $$;
revoke all on function analytics.cleanup_attribution_v1(integer) from public,anon,authenticated;
grant execute on function analytics.cleanup_attribution_v1(integer) to service_role;
grant delete on analytics.registration_receipts,analytics.registration_bindings to service_role;

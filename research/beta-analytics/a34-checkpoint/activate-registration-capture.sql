-- NOT PART OF INITIAL MIGRATION. Install only after live-signup risk review and regression gate.
-- The capture function additionally checks the independent analytics.control.enabled flag.
set local lock_timeout='1s';
create trigger sx_capture_registration_binding_v2 after insert on auth.users
for each row when (new.raw_user_meta_data ? 'sx_analytics_attempt')
execute function analytics.capture_registration_binding_v2();

-- Security review 2026-12-12 (Supabase Security Advisor: extension_in_public).
-- pg_net was enabled from the dashboard into schema `public`. The app does not use it
-- (pg_cron is not configured in production, ADR-015 note), so it is re-created in the
-- `extensions` schema, as Supabase recommends. pg_net cannot be moved with
-- ALTER EXTENSION ... SET SCHEMA, hence drop + create. Only queued, not yet sent HTTP
-- requests would be lost, and nothing queues any.
-- No-op where pg_net is absent or already outside `public` (local/test databases).
do $$
begin
  if exists (
    select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pg_net' and n.nspname = 'public'
  ) then
    create schema if not exists extensions;
    drop extension pg_net;
    create extension pg_net schema extensions;
  end if;
end $$;

-- D-209 (Alex 2026-12-17): the Майстерня must not stop on every unusual situation.
-- A supervisor route (/api/studio/supervise) restarts stopped lessons and presentations and wakes
-- forgotten steps. Vercel Hobby only allows daily crons, so pg_cron calls it every five minutes.
-- The token never leaves the database: pg_cron sends it, the route asks this database to compare.
create schema if not exists app_private;
create table if not exists app_private.studio_supervisor (
  id int primary key default 1 check (id = 1),
  token text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
revoke all on app_private.studio_supervisor from public, anon, authenticated;
insert into app_private.studio_supervisor (id) values (1) on conflict (id) do nothing;

create or replace function public.studio_supervisor_token_ok(candidate text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app_private.studio_supervisor where id = 1 and token = candidate);
$$;
revoke all on function public.studio_supervisor_token_ok(text) from public, anon, authenticated;
grant execute on function public.studio_supervisor_token_ok(text) to service_role;

-- No-op where pg_cron / pg_net are absent (local and test databases).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'studio-supervisor';
    perform cron.schedule('studio-supervisor', '*/5 * * * *', $job$
      select net.http_post(
        url := 'https://aitutorua.com/api/studio/supervise',
        headers := jsonb_build_object('content-type', 'application/json', 'x-supervisor-token', (select token from app_private.studio_supervisor where id = 1)),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      );
    $job$);
  end if;
end $$;

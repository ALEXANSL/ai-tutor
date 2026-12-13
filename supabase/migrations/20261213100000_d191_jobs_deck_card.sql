-- D-191 (2026-12-13): Supabase warned that the database is running out of its Disk IO budget.
-- A presentation lives in one `jobs` row (type presentation.deck) with the whole deck in `payload`
-- (100–230 KB). Every list of presentations (Огляд, Презентації, YouTube, Каталог, the child's
-- subject page) read 5–12 fields with `payload->>…`, and each such field unpacks the whole payload
-- again: the catalog list took 3.7 s and spilled 4.5 MB to disk on every open.
--
-- `deck_card` is a small summary kept by Postgres itself: it is recomputed on every write of the
-- row, so it can never disagree with the payload, and lists read it instead of the payload.
-- Values keep their JSON types, so `deck_card->>'x'` reads exactly like `payload->>'x'` did.
-- Safe to run more than once.

-- jsonb_build_object() is marked STABLE, so Postgres refuses it in a generated column directly; it
-- only depends on its arguments, so a wrapper declared IMMUTABLE is safe.
create or replace function app_private.deck_card(p_type text, p_payload jsonb) returns jsonb
language sql immutable parallel safe set search_path = '' as $fn$
  select case when p_type = 'presentation.deck' then jsonb_build_object(
    'title', p_payload->'title',
    'state', p_payload->'state',
    'error', p_payload->'error',
    'published', p_payload->'published',
    'subjectId', p_payload->'subjectId',
    'topicId', p_payload->'topicId',
    -- `.is("payload->digest", null)` meant "no digest key": the same test, as a boolean.
    'digest', p_payload->'digest' is not null,
    'digestTitle', p_payload->'digest'->'title',
    'video', jsonb_build_object('state', p_payload->'video'->'state', 'rendered', p_payload->'video'->'rendered', 'at', p_payload->'video'->'at'),
    'youtube', jsonb_build_object(
      'state', p_payload->'youtube'->'state', 'videoId', p_payload->'youtube'->'videoId', 'videoAt', p_payload->'youtube'->'videoAt',
      'error', p_payload->'youtube'->'error', 'verdict', p_payload->'youtube'->'quality'->'verdict'),
    'slides', case when jsonb_typeof(p_payload->'generated'->'plan'->'slides') = 'array' then jsonb_array_length(p_payload->'generated'->'plan'->'slides') end,
    -- Cover picture: the first real picture (a scene or photo before a map), as deckCoverPath() picks it.
    'cover', coalesce(
      jsonb_path_query_first(p_payload, 'lax $.generated.plan.slides[*].visual ? (@.path.type() == "string" && @.path != "" && (!exists(@.kind) || (@.kind != "none" && @.kind != "map"))).path'),
      jsonb_path_query_first(p_payload, 'lax $.generated.plan.slides[*].visual ? (@.path.type() == "string" && @.path != "" && (!exists(@.kind) || @.kind != "none")).path')),
    -- The child's lesson cards look at the first four slides only (publishedDeckCovers).
    'cover4', coalesce(
      jsonb_path_query_first(p_payload, 'lax $.generated.plan.slides[0 to 3].visual ? (@.path.type() == "string" && @.path != "" && (!exists(@.kind) || (@.kind != "none" && @.kind != "map"))).path'),
      jsonb_path_query_first(p_payload, 'lax $.generated.plan.slides[0 to 3].visual ? (@.path.type() == "string" && @.path != "" && (!exists(@.kind) || @.kind != "none")).path'))
  ) end
$fn$;

alter table public.jobs add column if not exists deck_card jsonb
  generated always as (app_private.deck_card(type, payload)) stored;

-- D-174 index (was never applied in production): lists filter one family's jobs by type and date.
create index if not exists jobs_family_type_created_idx on public.jobs (family_id, type, created_at desc);

-- pg_cron called /api/jobs/tick every minute with the placeholder secret from the setup guide, so
-- every call since September answered 401 and only wrote 4 log rows a minute (110 000 rows, 37 MB).
-- The app runs its queue without it (after() + Vercel cron), so the broken schedule is removed.
do $$
declare broken bigint;
begin
  if to_regclass('cron.job') is null then return; end if;
  for broken in select jobid from cron.job where command like '%/api/jobs/tick%' and command like '%ВАШ_CRON_SECRET%' loop
    delete from cron.job_run_details where jobid = broken;
    perform cron.unschedule(broken);
  end loop;
end $$;

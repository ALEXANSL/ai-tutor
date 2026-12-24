-- =============================================================================
-- YTGC T4: storage of the YouTube growth center (docs/youtube-growth, D-255).
-- Six new tables; no existing row is changed.
--
--  * Server only: RLS is on with NO policy, so no browser can read or write here.
--  * Composite foreign keys make the database itself refuse a row that joins
--    another family, or the other channel of the same family.
--  * Numbers live in a batch. A batch is staged first and becomes visible in one
--    step (`growth_commit_batch`); a failure leaves the previous one in place.
--  * Numbers read from Google hang on the row that holds the analytics key.
--    Deleting the key ("switch analytics off") deletes them in the same step.
--  * What the parent decides (links, actions, variants) is versioned, and every
--    change writes its own journal entry in the same transaction.
--
-- Rollback: switch the flags off. Nothing else uses these tables, so they can stay.
-- Safe to re-run in the Supabase SQL Editor. Requires S0, S1 and Child Hub T5.
-- =============================================================================

create unique index if not exists app_users_id_family_idx on public.app_users (id, family_id);
create unique index if not exists jobs_id_family_idx on public.jobs (id, family_id);

-- ---------------------------------------------------------------- numbers ----

create table if not exists public.growth_batches (
  id                 uuid primary key default gen_random_uuid(),
  family_id          uuid not null references public.families (id) on delete cascade,
  kind               text not null check (kind in ('kids', 'adult')),
  channel_id         text not null check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  source             text not null check (source in ('analytics', 'reporting', 'studio')),
  -- The `jobs` row with the analytics key, and which connection it was then.
  connection_id      uuid,
  connection_version uuid,
  period_from        date not null,
  period_to          date not null check (period_to >= period_from),
  checksum           text not null check (checksum ~ '^[a-f0-9]{64}$'),
  -- Report headers: profile, coverage, columns, warnings. The rows are in growth_facts.
  reports            jsonb not null check (jsonb_typeof(reports) = 'array' and jsonb_array_length(reports) between 1 and 20),
  status             text not null default 'staged' check (status in ('staged', 'committed', 'superseded')),
  revision           integer check (revision > 0),
  -- A preview belongs to one parent and one session.
  created_by         uuid,
  session_ref        text check (session_ref ~ '^[a-f0-9]{64}$'),
  staged_until       timestamptz not null default now() + interval '1 hour',
  retrieved_at       timestamptz not null,
  expires_at         timestamptz,
  committed_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, family_id),
  check ((status = 'staged') = (revision is null) and (status = 'staged') = (committed_at is null)),
  check (staged_until <= created_at + interval '24 hours'),
  check ((source = 'studio') = (connection_id is null) and (source = 'studio') = (connection_version is null)),
  -- Google's own data has to be read again or deleted within 30 days.
  check (source = 'studio' or (expires_at is not null and expires_at > retrieved_at and expires_at <= retrieved_at + interval '30 days')),
  foreign key (connection_id, family_id) references public.jobs (id, family_id) on delete cascade,
  foreign key (created_by, family_id) references public.app_users (id, family_id) on delete set null (created_by)
);
-- One visible version of one period.
create unique index if not exists growth_batches_active_idx on public.growth_batches (family_id, kind, channel_id, source, period_from, period_to) where status = 'committed';
create unique index if not exists growth_batches_revision_idx on public.growth_batches (family_id, kind, channel_id, source, period_from, period_to, revision);
create index if not exists growth_batches_checksum_idx on public.growth_batches (family_id, checksum);
create index if not exists growth_batches_connection_idx on public.growth_batches (connection_id) where connection_id is not null;
create index if not exists growth_batches_expiry_idx on public.growth_batches (expires_at) where expires_at is not null;
drop trigger if exists growth_batches_touch on public.growth_batches;
create trigger growth_batches_touch before update on public.growth_batches
  for each row execute function app_private.touch_updated_at();

create table if not exists public.growth_facts (
  batch_id  uuid not null,
  family_id uuid not null references public.families (id) on delete cascade,
  profile   text not null check (profile in ('summary', 'day', 'video', 'traffic', 'playlist', 'retention', 'reach', 'studio_total', 'studio_videos', 'studio_chart', 'studio_days')),
  -- Order inside the report.
  row_no    integer not null check (row_no >= 0),
  day       date,
  video_id  text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  -- Traffic source, playlist, or position on a retention curve.
  key       text check (length(key) between 1 and 100),
  -- One cell per column of the report, in the same order. A gap is a cell too, never a zero.
  cells     jsonb not null check (jsonb_typeof(cells) = 'array'),
  -- What Studio says about the video itself: title, publish date, duration.
  details   jsonb check (jsonb_typeof(details) = 'object'),
  primary key (batch_id, profile, row_no),
  foreign key (batch_id, family_id) references public.growth_batches (id, family_id) on delete cascade,
  -- The grain is part of the row, so a channel day can't pass for a video day.
  check ((profile in ('day', 'reach', 'studio_chart', 'studio_days')) = (day is not null)),
  check ((profile in ('video', 'retention', 'reach', 'studio_videos', 'studio_chart')) = (video_id is not null)),
  check ((profile in ('traffic', 'playlist', 'retention')) = (key is not null))
);
create unique index if not exists growth_facts_grain_idx on public.growth_facts (batch_id, profile, video_id, day, key) nulls not distinct;
create index if not exists growth_facts_family_idx on public.growth_facts (family_id);

-- Rows can only join a batch that is still being prepared.
create or replace function app_private.growth_facts_staged_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.growth_batches b where b.id in (select batch_id from added) and b.status = 'staged' for share;
  if exists (select 1 from added a join public.growth_batches b on b.id = a.batch_id where b.status <> 'staged') then
    raise exception 'the batch is already closed' using errcode = '55000';
  end if;
  return null;
end $$;
drop trigger if exists growth_facts_staged_only on public.growth_facts;
create trigger growth_facts_staged_only after insert on public.growth_facts
  referencing new table as added for each statement execute function app_private.growth_facts_staged_only();

-- -------------------------------------------------------- the parent's work ----

-- A video the parent has linked or is working on. Only our own facts, no Google numbers or titles.
create table if not exists public.growth_videos (
  family_id       uuid not null references public.families (id) on delete cascade,
  kind            text not null check (kind in ('kids', 'adult')),
  channel_id      text not null check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  video_id        text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  item_type       text check (item_type in ('lesson', 'course_module', 'news', 'short', 'other')),
  -- The narrated lesson or course module it was made from. Several Shorts may share one.
  job_id          uuid,
  render_revision text check (length(render_revision) between 1 and 200),
  parent_video_id text,
  language        text check (language in ('uk', 'en')),
  link_method     text not null default 'none' check (link_method in ('none', 'auto', 'parent')),
  version         integer not null default 1 check (version > 0),
  changed_by      uuid,
  request_id      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A video is on one channel, so it can't be in both roles of a family.
  primary key (family_id, video_id),
  unique (family_id, kind, channel_id, video_id),
  check (parent_video_id is null or (item_type = 'short' and parent_video_id <> video_id)),
  foreign key (job_id, family_id) references public.jobs (id, family_id) on delete set null (job_id),
  foreign key (family_id, kind, channel_id, parent_video_id) references public.growth_videos (family_id, kind, channel_id, video_id) on delete set null (parent_video_id),
  foreign key (changed_by, family_id) references public.app_users (id, family_id) on delete set null (changed_by)
);
create index if not exists growth_videos_job_idx on public.growth_videos (job_id) where job_id is not null;
create index if not exists growth_videos_parent_idx on public.growth_videos (family_id, kind, channel_id, parent_video_id) where parent_video_id is not null;

create table if not exists public.growth_actions (
  id                uuid primary key default gen_random_uuid(),
  family_id         uuid not null references public.families (id) on delete cascade,
  kind              text not null check (kind in ('kids', 'adult')),
  channel_id        text not null,
  video_id          text not null,
  trigger           text not null default 'manual' check (trigger in ('manual', 'g1')),
  status            text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'observed', 'evaluated', 'closed', 'rejected', 'deferred')),
  -- What to check and why, the one thing that changes, and how the result is judged.
  plan              jsonb not null default '{}' check (jsonb_typeof(plan) = 'object'),
  reason            text check (length(reason) between 1 and 1000),
  due_at            date,
  chosen_variant_id uuid,
  -- Where and when the parent has seen the change on YouTube itself.
  evidence          jsonb check (jsonb_typeof(evidence) = 'object'),
  result            jsonb check (jsonb_typeof(result) = 'object'),
  version           integer not null default 1 check (version > 0),
  changed_by        uuid,
  -- The same request twice makes one action.
  create_key        uuid not null,
  request_id        uuid not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, family_id),
  unique (family_id, create_key),
  check (status not in ('rejected', 'deferred') or reason is not null),
  check (status <> 'deferred' or due_at is not null),
  check (status not in ('approved', 'observed', 'evaluated', 'closed') or chosen_variant_id is not null),
  check (status not in ('observed', 'evaluated', 'closed') or evidence is not null),
  check (status not in ('evaluated', 'closed') or result is not null),
  foreign key (family_id, kind, channel_id, video_id) references public.growth_videos (family_id, kind, channel_id, video_id) on delete cascade,
  foreign key (changed_by, family_id) references public.app_users (id, family_id) on delete set null (changed_by)
);
create unique index if not exists growth_actions_open_idx on public.growth_actions (family_id, video_id, trigger) where status not in ('closed', 'rejected');
create index if not exists growth_actions_list_idx on public.growth_actions (family_id, kind, channel_id, status, updated_at desc);

-- Never rewritten: an edit, or going back to an older draft, is the next version of its slot.
create table if not exists public.growth_variants (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references public.families (id) on delete cascade,
  action_id  uuid not null,
  slot       smallint not null check (slot between 1 and 3),
  version    integer not null check (version > 0),
  field      text not null check (field in ('title', 'thumbnail')),
  content    jsonb not null check (jsonb_typeof(content) = 'object'),
  changed_by uuid,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (action_id, slot, version),
  unique (family_id, request_id),
  unique (id, action_id),
  foreign key (action_id, family_id) references public.growth_actions (id, family_id) on delete cascade,
  foreign key (changed_by, family_id) references public.app_users (id, family_id) on delete set null (changed_by)
);
create index if not exists growth_variants_family_idx on public.growth_variants (family_id);

-- The chosen variant belongs to this very action. Checked at commit, because deleting an action deletes both.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'growth_actions_chosen_variant_fkey') then
    alter table public.growth_actions add constraint growth_actions_chosen_variant_fkey
      foreign key (chosen_variant_id, id) references public.growth_variants (id, action_id) deferrable initially deferred;
  end if;
end $$;

create table if not exists public.growth_events (
  id          bigint generated always as identity primary key,
  family_id   uuid not null references public.families (id) on delete cascade,
  kind        text not null check (kind in ('kids', 'adult')),
  channel_id  text not null,
  video_id    text,
  actor       uuid,
  event       text not null check (event in ('video.linked', 'action.created', 'action.changed', 'variant.added', 'batch.committed')),
  target_id   text not null,
  before      jsonb,
  after       jsonb,
  request_id  uuid not null,
  occurred_at timestamptz not null default now(),
  foreign key (actor, family_id) references public.app_users (id, family_id) on delete set null (actor)
);
create index if not exists growth_events_list_idx on public.growth_events (family_id, kind, channel_id, id desc);
create index if not exists growth_events_video_idx on public.growth_events (family_id, video_id, id desc) where video_id is not null;

-- The database counts versions itself, so a writer can't skip or repeat one.
create or replace function app_private.growth_next_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists growth_videos_version on public.growth_videos;
create trigger growth_videos_version before update on public.growth_videos for each row
  when (new.request_id is distinct from old.request_id) execute function app_private.growth_next_version();
drop trigger if exists growth_actions_version on public.growth_actions;
create trigger growth_actions_version before update on public.growth_actions for each row
  when (new.request_id is distinct from old.request_id) execute function app_private.growth_next_version();

create or replace function app_private.growth_journal() returns trigger
language plpgsql set search_path = '' as $$
declare
  noise constant text[] := array['family_id', 'kind', 'channel_id', 'changed_by', 'request_id', 'create_key', 'created_at', 'updated_at'];
  was jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - noise end;
  owner public.growth_actions;
begin
  if tg_table_name = 'growth_variants' then
    select * into owner from public.growth_actions where id = new.action_id;
    insert into public.growth_events (family_id, kind, channel_id, video_id, actor, event, target_id, before, after, request_id)
    values (new.family_id, owner.kind, owner.channel_id, owner.video_id, new.changed_by, 'variant.added', new.id::text, null, to_jsonb(new) - noise, new.request_id);
  elsif tg_table_name = 'growth_actions' then
    insert into public.growth_events (family_id, kind, channel_id, video_id, actor, event, target_id, before, after, request_id)
    values (new.family_id, new.kind, new.channel_id, new.video_id, new.changed_by, case tg_op when 'INSERT' then 'action.created' else 'action.changed' end, new.id::text, was, to_jsonb(new) - noise, new.request_id);
  else
    insert into public.growth_events (family_id, kind, channel_id, video_id, actor, event, target_id, before, after, request_id)
    values (new.family_id, new.kind, new.channel_id, new.video_id, new.changed_by, 'video.linked', new.video_id, was, to_jsonb(new) - noise, new.request_id);
  end if;
  return null;
end $$;
-- `on delete set null` changes a row without a new request, and that is not the parent's decision.
drop trigger if exists growth_videos_added on public.growth_videos;
create trigger growth_videos_added after insert on public.growth_videos for each row
  when (new.link_method <> 'none') execute function app_private.growth_journal();
drop trigger if exists growth_videos_changed on public.growth_videos;
create trigger growth_videos_changed after update on public.growth_videos for each row
  when (new.request_id is distinct from old.request_id) execute function app_private.growth_journal();
drop trigger if exists growth_actions_added on public.growth_actions;
create trigger growth_actions_added after insert on public.growth_actions for each row execute function app_private.growth_journal();
drop trigger if exists growth_actions_changed on public.growth_actions;
create trigger growth_actions_changed after update on public.growth_actions for each row
  when (new.request_id is distinct from old.request_id) execute function app_private.growth_journal();
drop trigger if exists growth_variants_added on public.growth_variants;
create trigger growth_variants_added after insert on public.growth_variants for each row execute function app_private.growth_journal();

-- ------------------------------------------------------------------- steps ----

-- Makes a staged batch the visible one, or says why not. All or nothing.
-- p_expected is the revision the parent was shown as the current one (0 for none).
create or replace function public.growth_commit_batch(p_family uuid, p_batch uuid, p_expected integer, p_session text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  b public.growth_batches;
  live public.growth_batches;
  next_revision integer;
begin
  -- One commit per family at a time: the two roles have to see each other's files.
  perform pg_advisory_xact_lock(hashtextextended('growth:' || p_family::text, 0));
  select * into b from public.growth_batches where id = p_batch and family_id = p_family for update;
  if not found or b.session_ref is distinct from p_session then return jsonb_build_object('result', 'not_found'); end if;
  -- The answer to the first request got lost: the same answer again.
  if b.status = 'committed' then return jsonb_build_object('result', 'committed', 'batchId', b.id, 'revision', b.revision); end if;
  if b.status <> 'staged' or b.staged_until <= now() then return jsonb_build_object('result', 'not_found'); end if;
  if not exists (select 1 from public.growth_facts where batch_id = b.id) then return jsonb_build_object('result', 'empty'); end if;

  if b.source <> 'studio' then
    -- The key may have been removed, replaced or moved to another channel while Google was answering.
    perform 1 from public.jobs j
     where j.id = b.connection_id and j.family_id = b.family_id and j.type = 'youtube.growth.' || b.kind
       and j.payload ->> 'version' = b.connection_version::text and j.payload ->> 'channelId' = b.channel_id
     for share;
    if not found then
      delete from public.growth_batches where id = b.id;
      return jsonb_build_object('result', 'connection_changed');
    end if;
  elsif exists (select 1 from public.growth_batches o where o.family_id = b.family_id and o.checksum = b.checksum
                  and o.source = 'studio' and o.status <> 'staged' and (o.kind, o.channel_id) <> (b.kind, b.channel_id)) then
    return jsonb_build_object('result', 'other_channel');
  end if;

  select * into live from public.growth_batches o
   where o.family_id = b.family_id and o.kind = b.kind and o.channel_id = b.channel_id and o.source = b.source
     and o.period_from = b.period_from and o.period_to = b.period_to and o.status = 'committed' for update;
  -- The same Studio files again change nothing. Google's numbers are replaced even when equal: their 30 days start anew.
  if live.checksum = b.checksum and b.source = 'studio' then
    delete from public.growth_batches where id = b.id;
    return jsonb_build_object('result', 'unchanged', 'batchId', live.id, 'revision', live.revision);
  end if;
  if coalesce(live.revision, 0) <> p_expected then
    return jsonb_build_object('result', 'version_conflict', 'revision', coalesce(live.revision, 0));
  end if;

  select coalesce(max(o.revision), 0) + 1 into next_revision from public.growth_batches o
   where o.family_id = b.family_id and o.kind = b.kind and o.channel_id = b.channel_id and o.source = b.source
     and o.period_from = b.period_from and o.period_to = b.period_to;
  update public.growth_batches set status = 'superseded' where id = live.id;
  update public.growth_batches set status = 'committed', revision = next_revision, committed_at = now() where id = b.id;
  insert into public.growth_events (family_id, kind, channel_id, actor, event, target_id, before, after, request_id)
  values (b.family_id, b.kind, b.channel_id, b.created_by, 'batch.committed', b.id::text,
          case when live.id is not null then jsonb_build_object('batchId', live.id, 'revision', live.revision) end,
          jsonb_build_object('batchId', b.id, 'revision', next_revision, 'source', b.source, 'from', b.period_from, 'to', b.period_to), b.id);
  return jsonb_build_object('result', 'committed', 'batchId', b.id, 'revision', next_revision);
end $$;

-- Deletes what must not be kept: old previews, Google data past its date or of a former key,
-- and versions replaced more than 30 days ago. Works with every feature switched off.
create or replace function public.growth_purge(p_limit integer default 200)
returns integer language plpgsql set search_path = '' as $$
declare gone integer;
begin
  delete from public.growth_batches where id in (
    select b.id from public.growth_batches b
     where (b.status = 'staged' and b.staged_until <= now())
        or b.expires_at <= now()
        or (b.status = 'superseded' and b.updated_at <= now() - interval '30 days')
        or (b.connection_id is not null and not exists (
              select 1 from public.jobs j where j.id = b.connection_id and j.type = 'youtube.growth.' || b.kind
                 and j.payload ->> 'version' = b.connection_version::text and j.payload ->> 'channelId' = b.channel_id))
     order by b.created_at limit greatest(p_limit, 1) for update skip locked);
  get diagnostics gone = row_count;
  return gone;
end $$;

-- ------------------------------------------------------------------ access ----

do $$
declare t text;
begin
  foreach t in array array['growth_batches', 'growth_facts', 'growth_videos', 'growth_actions', 'growth_variants', 'growth_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('grant select, insert, delete on public.%I to service_role', t);
  end loop;
end $$;
-- Rows, variants and the journal are never rewritten.
grant update on public.growth_batches, public.growth_videos, public.growth_actions to service_role;
revoke all on function public.growth_commit_batch(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.growth_purge(integer) from public, anon, authenticated;
grant execute on function public.growth_commit_batch(uuid, uuid, integer, text) to service_role;
grant execute on function public.growth_purge(integer) to service_role;

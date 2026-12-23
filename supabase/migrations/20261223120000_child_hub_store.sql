-- =============================================================================
-- Child Hub T5 (D-251, Issue #417): what a viewer has listened to and practised
-- in one narrated lesson. Two new tables; no existing row is changed.
--
--  * "Viewer" is the signed-in app user, so a parent trying a lesson never
--    touches the child's progress.
--  * Server only: RLS is on with NO policy, so neither the child's nor the
--    parent's browser can read or write here (same as course_v2_question_keys).
--  * The composite foreign keys make the database itself refuse a row that joins
--    a user or a lesson of another family.
--  * No points here: that is a separate decision by Alex.
--
-- Safe to re-run in the Supabase SQL Editor. Requires S0 and S1 (`jobs`).
-- =============================================================================

create unique index if not exists app_users_id_family_idx on public.app_users (id, family_id);
create unique index if not exists jobs_id_family_idx on public.jobs (id, family_id);

-- One row per published version: a re-made lesson gets a new row, the old one stays.
create table if not exists public.lesson_hub_progress (
  family_id       uuid not null references public.families (id) on delete cascade,
  app_user_id     uuid not null,
  deck_id         uuid not null,
  content_version text not null check (content_version ~ '^[a-f0-9]{64}$'),
  state           jsonb not null check (jsonb_typeof(state) = 'object'),
  -- Compare-and-swap: a writer must name the revision it has read.
  revision        integer not null default 1 check (revision > 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (app_user_id, deck_id, content_version),
  foreign key (app_user_id, family_id) references public.app_users (id, family_id) on delete cascade,
  foreign key (deck_id, family_id) references public.jobs (id, family_id) on delete cascade
);
create index if not exists lesson_hub_progress_family_idx on public.lesson_hub_progress (family_id);
create index if not exists lesson_hub_progress_deck_idx on public.lesson_hub_progress (deck_id);
drop trigger if exists lesson_hub_progress_touch on public.lesson_hub_progress;
create trigger lesson_hub_progress_touch before update on public.lesson_hub_progress
  for each row execute function app_private.touch_updated_at();

-- Append-only log of a practice round. `state` is the slot after this step, so the
-- newest row of a slot is its current state and a repeated request returns its own row.
create table if not exists public.lesson_hub_attempts (
  family_id     uuid not null references public.families (id) on delete cascade,
  app_user_id   uuid not null,
  deck_id       uuid not null,
  quiz_revision text not null check (quiz_revision ~ '^[a-f0-9]{64}$'),
  -- Order inside the round. Two simultaneous steps get the same number and one is refused.
  seq           integer not null check (seq > 0),
  request_id    uuid not null,
  slot_id       text not null check (length(slot_id) between 1 and 200),
  question_id   text not null check (length(question_id) between 1 and 200),
  action        text not null check (action in ('answer', 'skip', 'reveal', 'spare')),
  option_id     text check (length(option_id) between 1 and 200),
  correct       boolean,
  state         jsonb not null check (jsonb_typeof(state) = 'object'),
  created_at    timestamptz not null default now(),
  primary key (app_user_id, deck_id, quiz_revision, seq),
  unique (app_user_id, request_id),
  check ((action = 'answer') = (option_id is not null) and (action = 'answer') = (correct is not null)),
  foreign key (app_user_id, family_id) references public.app_users (id, family_id) on delete cascade,
  foreign key (deck_id, family_id) references public.jobs (id, family_id) on delete cascade
);
create index if not exists lesson_hub_attempts_family_idx on public.lesson_hub_attempts (family_id);
create index if not exists lesson_hub_attempts_deck_idx on public.lesson_hub_attempts (deck_id);

alter table public.lesson_hub_progress enable row level security;
alter table public.lesson_hub_attempts enable row level security;
revoke all on public.lesson_hub_progress from anon, authenticated;
revoke all on public.lesson_hub_attempts from anon, authenticated;
grant select, insert, update, delete on public.lesson_hub_progress to service_role;
-- No update: an accepted step is never rewritten.
revoke update on public.lesson_hub_attempts from service_role;
grant select, insert, delete on public.lesson_hub_attempts to service_role;

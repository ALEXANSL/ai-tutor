-- =============================================================================
-- Child Hub (D-251, Issue #417): a conversation about a narrated lesson that has
-- no textbook topic. Until now a lesson chat could only belong to a topic.
--
--  * No existing row is changed; topic, friend and material chats work as before.
--  * `deck_id` has no foreign key on purpose: when a presentation is deleted, the
--    parent still sees the whole conversation (US-8.5). `title` keeps its name.
--  * Until this runs, the app does not offer the dialogue in such lessons.
--
-- Safe to re-run in the Supabase SQL Editor.
-- =============================================================================

alter table public.chats add column if not exists deck_id uuid;

alter table public.chats drop constraint if exists chats_kind_check;
alter table public.chats
  add constraint chats_kind_check check (kind in ('subject_topic', 'friend', 'private', 'material', 'deck'));

alter table public.chats drop constraint if exists chats_deck_id_check;
alter table public.chats
  add constraint chats_deck_id_check check ((kind = 'deck') = (deck_id is not null));

-- One chat per child per lesson (mirrors chats_one_per_topic_idx).
create unique index if not exists chats_one_per_deck_idx
  on public.chats (child_profile_id, deck_id) where kind = 'deck';

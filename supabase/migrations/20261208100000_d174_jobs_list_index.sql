-- D-174 (2026-12-08): lists of presentations, videos, studio projects and scenario series filter
-- `jobs` by family and type and sort by date. With only (family_id) indexed, every list read the whole
-- table of one family, including each lesson's large payload. Safe to run more than once.
create index if not exists jobs_family_type_created_idx on public.jobs (family_id, type, created_at desc);

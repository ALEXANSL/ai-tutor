/**
 * Switches of the YouTube growth center (docs/adr/youtube-growth.md, section 8). On since M1 was
 * ready (2026-12-24). They stop connecting and reading. Switching off and erasing always work.
 * `imports` (T9), `links` (T8) and `editorial` (T12, T13) write to the tables of the migration
 * 20261224190000_growth_store.sql, which is on production since 2026-12-24.
 */
export const GROWTH_FLAGS: Readonly<Record<"ui" | "read" | "imports" | "links" | "editorial", boolean>> = { ui: true, read: true, imports: true, links: true, editorial: true };

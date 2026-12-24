/**
 * Switches of the YouTube growth center (docs/adr/youtube-growth.md, section 8). On since M1 was
 * ready (2026-12-24). They stop connecting and reading. Switching off and erasing always work.
 * `imports` waits for its screen (T9) and for the migration 20261224190000_growth_store.sql.
 * `links` lets the parent link a video by hand (T8) and waits for the same migration.
 */
export const GROWTH_FLAGS: Readonly<Record<"ui" | "read" | "imports" | "links", boolean>> = { ui: true, read: true, imports: false, links: false };

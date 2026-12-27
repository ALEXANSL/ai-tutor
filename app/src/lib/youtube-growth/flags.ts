/**
 * Switches of the YouTube growth center (docs/adr/youtube-growth.md, section 8). On since M1 was
 * ready (2026-12-24). They stop connecting and reading. Switching off and erasing always work.
 * `imports` (T9), `links` (T8) and `editorial` (T12, T13) write to the tables of the migration
 * 20261224190000_growth_store.sql, which is on production since 2026-12-24.
 * `timeline` (T19, T20) puts the lesson's slides under the retention curve; it stores nothing.
 * `reports` (T22, T23) shows costs and keeps weekly reports of our own work, without Google's numbers.
 * `team` (D-262) is the marketing team: paid, started only by the button that names the price.
 */
export const GROWTH_FLAGS: Readonly<Record<"ui" | "read" | "imports" | "links" | "editorial" | "timeline" | "reports" | "team", boolean>> = { ui: true, read: true, imports: true, links: true, editorial: true, timeline: true, reports: true, team: true };

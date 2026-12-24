/**
 * Switches of the YouTube growth center (docs/adr/youtube-growth.md, section 8). On since M1 was
 * ready (2026-12-24). They stop connecting and reading. Switching off and erasing always work.
 */
export const GROWTH_FLAGS: Readonly<Record<"ui" | "read", boolean>> = { ui: true, read: true };

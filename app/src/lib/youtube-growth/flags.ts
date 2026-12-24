/**
 * Switches of the YouTube growth center (docs/adr/youtube-growth.md, section 8). All off until M1 is
 * ready. They stop connecting and reading. Switching off and erasing always work.
 */
export const GROWTH_FLAGS: Readonly<Record<"ui" | "read", boolean>> = { ui: false, read: false };

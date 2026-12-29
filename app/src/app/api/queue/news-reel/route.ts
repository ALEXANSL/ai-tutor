import { handleCallback } from "@vercel/queue";
import { z } from "zod";
import { kickReelRender, renderNextReel } from "@/server/news/reel";

/**
 * D-250: renders the weekly news videos (ffmpeg + canvas live only in this function and the deck one).
 * 2026-12-29: a 5-news reel took longer than 300 s (last week's 4-news one already took ~270 s), so
 * every try was killed and never finished. Pro plan allows up to 800 s.
 */
export const maxDuration = 800;
const message = z.object({ familyId: z.string().uuid(), id: z.string().uuid() });
const consume = handleCallback(async raw => {
  const { familyId, id } = message.parse(raw);
  const more = await renderNextReel(familyId, id);
  // The next language in a fresh invocation, so each video has the whole time limit.
  if (more) await kickReelRender(familyId, id, `next-${Date.now()}`);
}, {
  visibilityTimeoutSeconds: 800,
  retry: () => ({ afterSeconds: 60 }),
});

export function POST(request: Request) {
  return consume(request);
}

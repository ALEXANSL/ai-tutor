import { handleCallback } from "@vercel/queue";
import { z } from "zod";
import { kickReelRender, renderNextReel } from "@/server/news/reel";

/** D-250: renders the weekly news videos (ffmpeg + canvas live only in this function and the deck one). */
export const maxDuration = 300;
const message = z.object({ familyId: z.string().uuid(), id: z.string().uuid() });
const consume = handleCallback(async raw => {
  const { familyId, id } = message.parse(raw);
  const more = await renderNextReel(familyId, id);
  // The next language in a fresh invocation, so each video has the whole time limit.
  if (more) await kickReelRender(familyId, id, `next-${Date.now()}`);
}, {
  visibilityTimeoutSeconds: 300,
  retry: () => ({ afterSeconds: 60 }),
});

export function POST(request: Request) {
  return consume(request);
}

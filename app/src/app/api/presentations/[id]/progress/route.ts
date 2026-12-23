import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { playbackInput, type PlaybackReply } from "@/lib/lesson-hub/contracts";
import { accessibleDeck } from "@/server/decks/access";
import { narrationSeconds } from "@/server/decks/narration-length";
import { openPlayback, recordPlayback } from "@/server/lesson-hub/playback";
import { deckContent } from "@/server/lesson-hub/versions";
import { sameOrigin } from "@/server/voice/http";

export const maxDuration = 60;
const MAX_BODY = 20_000;
const empty = (status: number) => new Response(null, { status });

/** Child Hub T7: where the viewer stopped and what was really played. The viewer comes from the
 * session, the lesson from `accessibleDeck`; the browser names only its own listening session. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const now = Date.now();
  if (!sameOrigin(request)) return empty(403);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return empty(404);
  const body = await request.text();
  if (body.length > MAX_BODY) return empty(413);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return empty(400); }
  const input = playbackInput.safeParse(raw);
  if (!input.success) return empty(400);
  try {
    // A message every few seconds must not re-read the whole lesson; opening a session does.
    const found = await accessibleDeck(id, false, { cached: input.data.kind === "played" });
    if (!found) return empty(404);
    const owner = { familyId: found.familyId, appUserId: found.appUserId, deckId: id };
    const reply = (value: PlaybackReply) => NextResponse.json(value, { headers: { "Cache-Control": "no-store" } });
    if (input.data.kind === "open") {
      const { contentVersion, segmentIds } = deckContent(found.deck.slides);
      // Published again while this page was open: its slide numbers may mean other slides.
      if (contentVersion !== input.data.contentVersion || !segmentIds.length) return empty(409);
      return reply({ status: "open", ...await openPlayback(owner, contentVersion, segmentIds, () => narrationSeconds(found.familyId, id, found.deck.slides), now) });
    }
    return reply(await recordPlayback(owner, input.data.contentVersion, input.data.sessionId, input.data.stretches, now));
  } catch (error) {
    unstable_rethrow(error);
    console.error("lesson hub progress not saved", error instanceof Error ? error.message : "unknown");
    return empty(503);
  }
}

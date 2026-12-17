import { PPTX_BUCKET } from "@/server/decks/pptx-storage";
import { downloadName } from "@/lib/download-name";
import { NextResponse } from "next/server";
import { z } from "zod";
import { accessibleDeck } from "@/server/decks/access";
import { pdfPath, pptxPath } from "@/server/decks/store";
import { createServiceClient } from "@/server/supabase/clients";
import { signedAudioUrl } from "@/server/audiobooks/storage";
import { audioHash } from "@/server/audiobooks/text";
import { signedVideoUrl } from "@/server/decks/video";
import { signedShortUrl } from "@/server/youtube/short-store";

export async function GET(req: Request, { params }: { params: Promise<{ id: string; asset: string }> }) {
  const { id, asset } = await params;
  if (!z.string().uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const query = new URL(req.url).searchParams;
  const result = await accessibleDeck(id, query.get("preview") === "1", { cached: true });
  if (!result) return new Response(null, { status: 404 });
  const { deck, familyId } = result;
  let url: string;
  if (asset === "lesson.mp4") {
    if (deck.video?.state !== "ready") return new Response(null, { status: 404 });
    url = await signedVideoUrl(familyId, id, deck.title, query.get("play") !== "1").catch(() => "");
    if (!url) return new Response(null, { status: 503 });
  } else if (asset === "short.mp4") {
    // D-211: the Short is watched by the parent before it goes to YouTube (never by the child).
    if (query.get("preview") !== "1" || deck.short?.state !== "ready") return new Response(null, { status: 404 });
    url = await signedShortUrl(familyId, id).catch(() => "");
    if (!url) return new Response(null, { status: 503 });
  } else if (asset === "slides.pdf" || (asset === "lesson.pptx" && deck.generated?.pptxReady)) {
    const bucket = asset === "lesson.pptx" && deck.generated?.pptxBucket === PPTX_BUCKET ? PPTX_BUCKET : "course_assets";
    const signed = await createServiceClient().storage.from(bucket).createSignedUrl(asset === "lesson.pptx" ? pptxPath(familyId, id) : pdfPath(familyId, id), 120, asset === "lesson.pptx" ? { download: downloadName(deck.title, "pptx") } : undefined);
    if (!signed.data) return new Response(null, { status: 503 });
    url = signed.data.signedUrl;
  } else {
    const n = /^([1-9]\d*)\.mp3$/.exec(asset);
    const slide = n ? deck.slides[Number(n[1]) - 1] : undefined;
    if (!slide?.ready) return new Response(null, { status: 404 });
    // 1 hour: the browser keeps reading byte ranges from this link while the slide plays or sits paused.
    url = await signedAudioUrl(familyId, id, audioHash(slide.narration), 3600);
  }
  return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "private, no-store" } });
}

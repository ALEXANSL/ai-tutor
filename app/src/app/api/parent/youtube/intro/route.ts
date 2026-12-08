import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccess } from "@/server/auth/guards";
import { createServiceClient } from "@/server/supabase/clients";
import { getYouTubeSettings, updateYouTubeSettings } from "@/server/youtube/settings";
import { VIDEO_BUCKET } from "@/server/decks/video";
import { INTRO_MAX_BYTES, introPathPrefix } from "@/lib/deck-opening";

/**
 * D-176 (Alex 2026-12-08): the channel's brand intro (2–3 s, made by hand in Pictory) is uploaded
 * once in «Майстерня YouTube» and opens every new lesson video. Same two-step signed upload as
 * the video lessons: the file goes straight to private storage, this route only opens the upload
 * (`init`), remembers the finished file (`save`) or forgets it (`remove`).
 */
export const dynamic = "force-dynamic";

const ALLOWED = new Map([["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/webm", "webm"]]);

export async function POST(request: NextRequest) {
  const { familyId, via } = await requireParentAccess();
  if (via !== "account") return NextResponse.json({ error: "account_only" }, { status: 403 });
  const settings = await getYouTubeSettings(familyId);
  if (!settings) return NextResponse.json({ error: "not_connected" }, { status: 409 });
  const body = (await request.json().catch(() => null)) as { action?: unknown; mimeType?: unknown; size?: unknown; path?: unknown; name?: unknown } | null;
  const storage = createServiceClient().storage.from(VIDEO_BUCKET);

  if (body?.action === "init") {
    const extension = typeof body.mimeType === "string" ? ALLOWED.get(body.mimeType) : undefined;
    if (!extension) return NextResponse.json({ error: "unsupported_type" }, { status: 415 });
    if (typeof body.size !== "number" || !Number.isSafeInteger(body.size) || body.size <= 0) return NextResponse.json({ error: "invalid_size" }, { status: 400 });
    if (body.size > INTRO_MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
    const { data, error } = await storage.createSignedUploadUrl(`${introPathPrefix(familyId)}${randomUUID()}.${extension}`, { upsert: true });
    if (error || !data) return NextResponse.json({ error: "failed" }, { status: 500 });
    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body?.action === "save") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(introPathPrefix(familyId)) || path.includes("..")) return NextResponse.json({ error: "failed" }, { status: 400 });
    const name = typeof body.name === "string" ? body.name.slice(0, 120) : undefined;
    const previous = settings.intro?.path;
    await updateYouTubeSettings(familyId, { intro: { path, at: new Date().toISOString(), ...(name ? { name } : {}) } });
    if (previous && previous !== path) await storage.remove([previous]).catch(() => undefined);
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "remove") {
    const previous = settings.intro?.path;
    await updateYouTubeSettings(familyId, { intro: undefined });
    if (previous) await storage.remove([previous]).catch(() => undefined);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "failed" }, { status: 400 });
}

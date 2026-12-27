import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccess } from "@/server/auth/guards";
import { createServiceClient } from "@/server/supabase/clients";
import { VIDEO_BUCKET } from "@/server/decks/video";
import { readSeries, setEpisodeFile } from "@/server/scenarios/service";
import { MAX_VIDEO_LESSON_BYTES } from "@/lib/upload-limits";

/**
 * Alex 2026-12-09 («залиш поле лінк опціональним, додай кнопку завантажити відео… так буде надійніше»):
 * the finished episode MP4 is uploaded from the parent's computer. Two-step signed upload like the
 * channel intro: the file goes straight to private storage (never through this function's body);
 * this route only opens the upload (`init`), remembers the finished file (`save`) or forgets it (`remove`).
 * Nothing goes to YouTube until the parent presses «Викласти цю серію на YouTube».
 */
export const dynamic = "force-dynamic";

const ALLOWED = new Map([["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/webm", "webm"]]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const prefix = (familyId: string, seriesId: string) => `scenario-episodes/${familyId}/${seriesId}/`;

/** Watch (or, with `download=1`, save) the stored episode before it goes to YouTube: a short-lived private link. */
export async function GET(request: NextRequest) {
  const { familyId } = await requireParentAccess();
  const params = request.nextUrl.searchParams;
  const seriesId = params.get("seriesId") ?? "";
  const index = /^\d{1,2}$/.test(params.get("index") ?? "") ? Number(params.get("index")) : null;
  if (!UUID.test(seriesId) || index === null) return NextResponse.json({ error: "failed" }, { status: 400 });
  const file = (await readSeries(familyId, seriesId))?.episodes[index]?.file;
  if (!file || !file.path.startsWith(prefix(familyId, seriesId)) || file.path.includes("..")) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const extension = file.path.split(".").pop() ?? "mp4";
  const { data, error } = await createServiceClient().storage.from(VIDEO_BUCKET)
    .createSignedUrl(file.path, 3600, params.get("download") === "1" ? { download: `episode-${index + 1}.${extension}` } : undefined);
  if (error || !data) return NextResponse.json({ error: "failed" }, { status: 502 });
  return NextResponse.redirect(data.signedUrl, { status: 307, headers: { "cache-control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const { familyId } = await requireParentAccess();
  const body = (await request.json().catch(() => null)) as { action?: unknown; seriesId?: unknown; index?: unknown; mimeType?: unknown; size?: unknown; path?: unknown; name?: unknown } | null;
  const seriesId = typeof body?.seriesId === "string" && UUID.test(body.seriesId) ? body.seriesId : null;
  const index = typeof body?.index === "number" && Number.isInteger(body.index) && body.index >= 0 && body.index < 100 ? body.index : null;
  if (!seriesId || index === null) return NextResponse.json({ error: "failed" }, { status: 400 });
  const storage = createServiceClient().storage.from(VIDEO_BUCKET);

  if (body?.action === "init") {
    const extension = typeof body.mimeType === "string" ? ALLOWED.get(body.mimeType) : undefined;
    if (!extension) return NextResponse.json({ error: "unsupported_type" }, { status: 415 });
    if (typeof body.size !== "number" || !Number.isSafeInteger(body.size) || body.size <= 0) return NextResponse.json({ error: "invalid_size" }, { status: 400 });
    if (body.size > MAX_VIDEO_LESSON_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
    const { data, error } = await storage.createSignedUploadUrl(`${prefix(familyId, seriesId)}${index + 1}-${randomUUID()}.${extension}`, { upsert: true });
    if (error || !data) return NextResponse.json({ error: "failed" }, { status: 500 });
    return NextResponse.json({ path: data.path, token: data.token });
  }

  try {
    if (body?.action === "save") {
      const path = typeof body.path === "string" ? body.path : "";
      if (!path.startsWith(prefix(familyId, seriesId)) || path.includes("..")) return NextResponse.json({ error: "failed" }, { status: 400 });
      const name = typeof body.name === "string" ? body.name.slice(0, 120) : undefined;
      const size = typeof body.size === "number" && Number.isSafeInteger(body.size) ? body.size : undefined;
      const previous = await setEpisodeFile(familyId, seriesId, index, { path, at: new Date().toISOString(), ...(name ? { name } : {}), ...(size ? { size } : {}) });
      if (previous) await storage.remove([previous]).catch(() => undefined);
    } else if (body?.action === "remove") {
      const previous = await setEpisodeFile(familyId, seriesId, index, null);
      if (previous) await storage.remove([previous]).catch(() => undefined);
    } else return NextResponse.json({ error: "failed" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 404 });
  }
  revalidatePath(`/parent/scenario-studio/${seriesId}`);
  return NextResponse.json({ ok: true });
}

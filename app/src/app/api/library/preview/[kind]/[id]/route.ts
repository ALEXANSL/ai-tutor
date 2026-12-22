import { z } from "zod";
import { requireLessonAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { accessibleDeck } from "@/server/decks/access";
import { pdfPath } from "@/server/decks/store";
import { isAdultDeck, isNewsDeck } from "@/lib/narrated-deck";
import { createServiceClient } from "@/server/supabase/clients";
import { getDriveToken } from "@/server/drive/service";
import { DRIVE_API, downloadFileRange, isValidDriveId } from "@/server/drive/google";
import { ttlCache } from "@/server/cache/ttl";
import { epubImage, firstPage, raster } from "@/server/audiobooks/preview-image";

export const maxDuration = 45;
const cache = ttlCache<Buffer>(15 * 60_000, 100);
const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
const image = (bytes: Buffer) => new Response(new Uint8Array(bytes), { headers: {
  "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
} });

async function slide(familyId: string, id: string) {
  const { data } = await createServiceClient().storage.from("course_assets").createSignedUrl(pdfPath(familyId, id), 60);
  if (!data?.signedUrl) throw new Error("missing slides");
  return firstPage(async (start, end) => {
    const response = await fetch(data.signedUrl, { headers: { Range: "bytes=" + start + "-" + end }, cache: "no-store", signal: AbortSignal.timeout(12000) });
    const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    if (response.status === 206 && range) return { start: Number(range[1]), total: Number(range[2]), bytes: new Uint8Array(await response.arrayBuffer()) };
    const size = Number(response.headers.get("content-length"));
    if (response.status !== 200 || start !== 0 || !size || size > 16 * 1024 * 1024) throw new Error("no range");
    return { start: null, total: null, bytes: new Uint8Array(await response.arrayBuffer()) };
  });
}

async function book(file: string, format: string) {
  const token = await (await getDriveToken())();
  if (format === "pdf") {
    try { return await firstPage((start, end) => downloadFileRange(file, token, { start, end })); }
    catch { /* Drive may still have a preview for a large or unusual PDF. */ }
  }
  if (format === "epub") {
    try {
      const { bytes, total } = await downloadFileRange(file, token, { start: 0, end: 16 * 1024 * 1024 - 1 });
      if ((total ?? 0) <= bytes.length && bytes.length <= 16 * 1024 * 1024) return await raster(epubImage(bytes));
    } catch { /* Some publishers omit the cover declaration. */ }
  }
  // Native uploads (including PPTX) and large EPUBs use Drive's own thumbnail.
  const options = { headers: { Authorization: "Bearer " + token }, redirect: "error" as const, cache: "no-store" as const, signal: AbortSignal.timeout(10000) };
  const meta = await fetch(DRIVE_API + "/files/" + file + "?fields=thumbnailLink&supportsAllDrives=true", options);
  if (!meta.ok) throw new Error("missing metadata");
  const url = new URL((await meta.json()).thumbnailLink);
  if (url.protocol !== "https:" || !/^lh\d+\.googleusercontent\.com$/.test(url.hostname) || url.port) throw new Error("invalid thumbnail");
  const thumb = await fetch(url, options);
  if (!thumb.ok || !thumb.headers.get("content-type")?.startsWith("image/")) throw new Error("no thumbnail");
  return raster(new Uint8Array(await thumb.arrayBuffer()));
}

export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!z.uuid().safeParse(id).success || !["deck", "book"].includes(kind)) return missing();
  if (kind === "deck") {
    const access = await accessibleDeck(id, false);
    if (!access || isAdultDeck(access.deck) || isNewsDeck(access.deck)) return missing();
    const key = [kind, access.familyId, id, access.deck.revision].join(":");
    return cache.get(key, () => slide(access.familyId, id)).then(image, missing);
  }
  const { familyId } = await requireLessonAccess();
  const { data } = await forFamily(familyId).select("materials", "drive_file_id,format,updated_at")
    .eq("id", id).is("removed_at", null).neq("status", "removed").maybeSingle<{ drive_file_id: string; format: string; updated_at: string }>();
  if (!data || !isValidDriveId(data.drive_file_id)) return missing();
  return cache.get([kind, familyId, id, data.drive_file_id, data.format, data.updated_at].join(":"), () => book(data.drive_file_id, data.format)).then(image, missing);
}

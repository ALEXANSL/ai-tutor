import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccess } from "@/server/auth/guards";
import { createServiceClient } from "@/server/supabase/clients";
import { STAGING_BUCKET, stagingPath, sweepStaging } from "@/server/brainstorm/materials";
import { MAX_ATTACH_BYTES, attachFormat } from "@/lib/brainstorm-materials";

/**
 * D-177: step 1 of a brainstorm file upload. Only a signed upload URL (no file bytes, so the 4.5 MB
 * function limit never applies); the browser sends the file straight to the private staging bucket,
 * then the page passes the path to a server action, which reads the text and deletes the file.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { familyId } = await requireParentAccess();
  const body = (await request.json().catch(() => null)) as { fileName?: unknown; size?: unknown } | null;
  const name = typeof body?.fileName === "string" ? body.fileName : "";
  const size = typeof body?.size === "number" && Number.isFinite(body.size) ? body.size : 0;
  if (!attachFormat(name)) return NextResponse.json({ error: "unsupported_type" }, { status: 415 });
  if (size > MAX_ATTACH_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  await sweepStaging(familyId).catch(() => undefined);
  const path = stagingPath(familyId, name);
  const { data, error } = await createServiceClient().storage.from(STAGING_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) {
    console.error(`brainstorm upload init failed: ${error?.message}`);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ token: data.token, path: data.path });
}

import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccess } from "@/server/auth/guards";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_IMAGE_BUCKET } from "@/server/decks/visuals";
import { COURSE_MEDIA_MAX_BYTES, courseMediaExtension, courseMediaPrefix } from "@/lib/course-media";

/**
 * D-203: step 1 of adding the author's screenshot to a course. Only a signed upload address (no file
 * bytes pass through the function); the browser sends the picture straight to the private bucket
 * the deck pictures live in, and the form keeps its path with the author's caption.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { familyId } = await requireParentAccess();
  const body = (await request.json().catch(() => null)) as { fileName?: unknown; size?: unknown } | null;
  const name = typeof body?.fileName === "string" ? body.fileName : "";
  const size = typeof body?.size === "number" && Number.isFinite(body.size) ? body.size : 0;
  const ext = courseMediaExtension(name);
  if (!ext) return NextResponse.json({ error: "unsupported_type" }, { status: 415 });
  if (size <= 0 || size > COURSE_MEDIA_MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const path = `${courseMediaPrefix(familyId)}${randomUUID()}.${ext}`;
  const { data, error } = await createServiceClient().storage.from(DECK_IMAGE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error(`course media upload init failed: ${error?.message}`);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ token: data.token, path: data.path });
}

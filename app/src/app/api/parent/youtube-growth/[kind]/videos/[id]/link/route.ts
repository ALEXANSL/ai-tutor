import type { NextRequest } from "next/server";
import { linkInput, videoIdSchema } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { readLink, saveLink } from "@/server/youtube-growth/catalog/links";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ kind: string; id: string }> };
async function target({ params }: Context) {
  const { kind, id } = await params, videoId = videoIdSchema.safeParse(id);
  if (!videoId.success) throw new GrowthAuthError("not_found");
  return { kind: parseKind(kind), videoId: videoId.data };
}

export async function GET(_request: NextRequest, context: Context) {
  try {
    const { familyId } = await growthManager(), { kind, videoId } = await target(context);
    return growthJson({ data: await readLink(familyId, kind, videoId) });
  } catch (e) { return growthFailure(e); }
}

export async function PUT(request: NextRequest, context: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager(), { kind, videoId } = await target(context), input = linkInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await saveLink(actor, kind, videoId, input.data) });
  } catch (e) { return growthFailure(e); }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import { changeTopicInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { changeTopic } from "@/server/youtube-growth/research/topics";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(), { kind, id } = await params, input = changeTopicInput.safeParse(await request.json().catch(() => null));
    if (!z.uuid().safeParse(id).success) throw new GrowthAuthError("not_found");
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await changeTopic({ familyId, userId }, parseKind(kind), id, input.data) });
  } catch (e) { return growthFailure(e); }
}

import type { NextRequest } from "next/server";
import { createTopicInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { createTopic, listTopics } from "@/server/youtube-growth/research/topics";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ kind: string }> };

/** Dad mode may write here too: an idea changes neither a key nor anything on YouTube. */
export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const { familyId } = await growthParent();
    return growthJson({ data: await listTopics(familyId, parseKind((await params).kind)) });
  } catch (e) { return growthFailure(e); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(), kind = parseKind((await params).kind), input = createTopicInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await createTopic({ familyId, userId }, kind, input.data) });
  } catch (e) { return growthFailure(e); }
}

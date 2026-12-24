import type { NextRequest } from "next/server";
import { connectionView } from "@/server/youtube-growth/auth/connection";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";

export const dynamic = "force-dynamic";

/** The state of one channel's analytics key. Asks our own database only, never Google. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { familyId, canManage } = await growthParent();
    return growthJson({ data: await connectionView(familyId, parseKind((await params).kind), canManage) });
  } catch (e) { return growthFailure(e); }
}

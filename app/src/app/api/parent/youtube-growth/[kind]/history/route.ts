import type { NextRequest } from "next/server";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readHistory } from "@/server/youtube-growth/editorial/history";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { familyId } = await growthParent();
    return growthJson({ data: await readHistory(familyId, parseKind((await params).kind), request.nextUrl.searchParams) });
  } catch (e) { return growthFailure(e); }
}

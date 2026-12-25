import type { NextRequest } from "next/server";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { parseLatest, parsePeriod, readOverview } from "@/server/youtube-growth/read/overview";

export const maxDuration = 60;

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { familyId } = await growthParent();
    const kind = parseKind((await params).kind), query = request.nextUrl.searchParams, period = parsePeriod(query);
    return growthJson(await readOverview(familyId, kind, period, fetch, parseLatest(query, period)));
  } catch (error) { return growthFailure(error); }
}

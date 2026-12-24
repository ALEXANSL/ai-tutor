import type { NextRequest } from "next/server";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { parsePeriod } from "@/server/youtube-growth/read/overview";
import { readVideoRetention } from "@/server/youtube-growth/read/retention";

export const maxDuration = 60;

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  try {
    const { familyId } = await growthParent(), { kind, id } = await params;
    return growthJson(await readVideoRetention(familyId, parseKind(kind), id, parsePeriod(request.nextUrl.searchParams)));
  } catch (error) { return growthFailure(error); }
}

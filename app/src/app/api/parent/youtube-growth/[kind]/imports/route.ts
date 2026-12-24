import type { NextRequest } from "next/server";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { listImports } from "@/server/youtube-growth/imports/service";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { familyId } = await growthParent();
    return growthJson({ data: await listImports(familyId, parseKind((await params).kind)) });
  } catch (e) { return growthFailure(e); }
}

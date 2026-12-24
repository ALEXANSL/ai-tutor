import type { NextRequest } from "next/server";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readImport } from "@/server/youtube-growth/imports/service";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  try {
    const { familyId } = await growthParent(), { kind, id } = await params;
    return growthJson({ data: await readImport(familyId, parseKind(kind), id) });
  } catch (e) { return growthFailure(e); }
}

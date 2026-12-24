import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { MAX_IMPORT_BYTES, MAX_IMPORT_FILES, periodSchema } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { IMPORT_COOKIE, IMPORT_COOKIE_OPTIONS, importSession } from "@/server/youtube-growth/imports/session";
import { previewImport } from "@/server/youtube-growth/imports/service";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** The form around the files: names and boundaries. */
const FORM_BYTES = 64 * 1024;

export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager(), kind = parseKind((await params).kind);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_IMPORT_BYTES + FORM_BYTES) throw new GrowthAuthError("too_large");
    const form = await request.formData().catch(() => null), files = form?.getAll("file").filter(f => f instanceof File) ?? [];
    if (!form || !files.length) throw new GrowthAuthError("invalid_data");
    if (files.length > MAX_IMPORT_FILES || files.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES) throw new GrowthAuthError("too_large");
    const from = form.get("from"), to = form.get("to");
    const period = from || to ? periodSchema.safeParse({ from, to }) : null;
    if (period && !period.success) throw new GrowthAuthError("invalid_period");
    const uploads = await Promise.all(files.map(async f => ({ name: f.name.slice(0, 200), bytes: new Uint8Array(await f.arrayBuffer()) })));

    const session = importSession(request) ?? randomBytes(32).toString("base64url");
    const response = growthJson({ data: await previewImport(actor, kind, uploads, { period: period?.data ?? null, manualMatch: form.get("manualMatch") === "1" }, session) });
    response.cookies.set(IMPORT_COOKIE, session, IMPORT_COOKIE_OPTIONS);
    return response;
  } catch (e) { return growthFailure(e); }
}

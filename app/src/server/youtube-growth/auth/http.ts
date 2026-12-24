import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { growthError, httpStatus, kindSchema, type GrowthErrorCode, type Kind } from "@/lib/youtube-growth/contracts";
import { getSessionContext } from "@/server/auth/session";
import { GrowthAuthError } from "./google";
import type { Actor } from "./flow";

const NO_STORE = { "Cache-Control": "private, no-store" };
export const growthJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export function growthFailure(error: unknown) {
  const code: GrowthErrorCode = error instanceof GrowthAuthError ? error.code : "source_unavailable";
  const requestId = randomUUID();
  // The code and the kind of error only: a message could quote a key or somebody's channel.
  console.error("youtube growth", { requestId, code, errorType: error instanceof Error ? error.name : "unknown" });
  return growthJson({ error: growthError(code, requestId, error instanceof GrowthAuthError ? error.retryAfterSeconds : undefined) }, httpStatus(code));
}

export function parseKind(kind: string): Kind {
  const parsed = kindSchema.safeParse(kind);
  if (!parsed.success) throw new GrowthAuthError("not_found");
  return parsed.data;
}

/** For routes: an error to answer with, where the page guards would redirect. */
export async function growthParent(): Promise<Actor & { canManage: boolean }> {
  const ctx = await getSessionContext();
  if (ctx.kind === "anonymous") throw new GrowthAuthError("signed_out");
  if (ctx.kind !== "user") throw new GrowthAuthError("forbidden");
  const own = ctx.role === "parent";
  if (!own && ctx.parentMode !== "active") throw new GrowthAuthError("forbidden");
  return { familyId: ctx.familyId, userId: ctx.appUserId, canManage: own };
}
/** Dad mode on the tablet may look, but not handle the key. */
export async function growthManager(): Promise<Actor> {
  const { canManage, ...actor } = await growthParent();
  if (!canManage) throw new GrowthAuthError("forbidden");
  return actor;
}

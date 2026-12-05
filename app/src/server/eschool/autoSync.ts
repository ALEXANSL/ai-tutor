import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { schoolId } from "./store";

/** D-157: the Chrome helper syncs the diary by itself once a day. It holds a random
 * device token (never the diary password); the server keeps only the token's hash. */
export const SCHOOL_DEVICE = "eschool.device";
export interface SchoolDevice {
  version: 1; childId: string; tokenHash: string; pairedAt: string;
  lastSyncAt: string | null; lastCount: number | null; lastError: string | null; lastErrorAt: string | null;
}
export type SchoolDeviceView = Pick<SchoolDevice, "pairedAt" | "lastSyncAt" | "lastCount" | "lastError" | "lastErrorAt">;

export function tokenHash(token: string) { return createHash("sha256").update(`eschool-device:${token}`).digest("hex"); }
export function deviceId(familyId: string, childId: string) { return schoolId(SCHOOL_DEVICE, familyId, childId); }

/** A new token for the child's helper; pairing again replaces the old token. */
export async function pairSchoolDevice(familyId: string, childId: string) {
  const token = randomBytes(32).toString("base64url");
  const payload: SchoolDevice = { version: 1, childId, tokenHash: tokenHash(token), pairedAt: new Date().toISOString(), lastSyncAt: null, lastCount: null, lastError: null, lastErrorAt: null };
  const scope = forFamily(familyId), id = deviceId(familyId, childId);
  const inserted = await scope.insert("jobs", { id, type: SCHOOL_DEVICE, status: "done", payload });
  if (inserted.error?.code === "23505") {
    const updated = await scope.update("jobs", { payload }).eq("id", id).eq("type", SCHOOL_DEVICE);
    if (updated.error) throw new Error("Не вдалося увімкнути автосинхронізацію.");
  } else if (inserted.error) throw new Error("Не вдалося увімкнути автосинхронізацію.");
  return token;
}

export async function readSchoolDevice(familyId: string, childId: string): Promise<SchoolDeviceView | null> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("id", deviceId(familyId, childId)).eq("type", SCHOOL_DEVICE).maybeSingle<{ payload: SchoolDevice }>();
  const device = data?.payload;
  if (device?.version !== 1 || device.childId !== childId) return null;
  return { pairedAt: device.pairedAt, lastSyncAt: device.lastSyncAt, lastCount: device.lastCount, lastError: device.lastError, lastErrorAt: device.lastErrorAt };
}

export async function unpairSchoolDevice(familyId: string, childId: string) {
  const { error } = await forFamily(familyId).delete("jobs").eq("id", deviceId(familyId, childId)).eq("type", SCHOOL_DEVICE);
  if (error) throw new Error("Не вдалося вимкнути автосинхронізацію.");
}

/** The family and child a helper token belongs to, or null for an unknown/revoked token. */
export async function schoolDeviceByToken(token: string): Promise<{ familyId: string; childId: string; id: string; device: SchoolDevice } | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const { data, error } = await createServiceClient().from("jobs").select("id,family_id,payload").eq("type", SCHOOL_DEVICE).eq("payload->>tokenHash", tokenHash(token)).limit(1).maybeSingle<{ id: string; family_id: string; payload: SchoolDevice }>();
  if (error || !data || data.payload?.version !== 1) return null;
  return { familyId: data.family_id, childId: data.payload.childId, id: data.id, device: data.payload };
}

export async function recordSchoolDeviceSync(familyId: string, id: string, device: SchoolDevice, result: { count: number } | { error: string }) {
  const now = new Date().toISOString();
  const payload: SchoolDevice = "error" in result
    ? { ...device, lastError: result.error.slice(0, 300), lastErrorAt: now }
    : { ...device, lastSyncAt: now, lastCount: result.count, lastError: null, lastErrorAt: null };
  await forFamily(familyId).update("jobs", { payload }).eq("id", id).eq("type", SCHOOL_DEVICE).eq("payload->>tokenHash", device.tokenHash);
}

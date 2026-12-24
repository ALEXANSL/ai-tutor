import "server-only";
import { createHash } from "node:crypto";
import type { FamilyScope } from "@/server/db/family-scope";

/** One server-side receipt per child and logical turn across both transports.
 * No question, transcript, provider secret or audio in jobs. Never retry an
 * ambiguous provider call. A duplicate must refresh the authorized history. */
export async function claimTutorTurn(scope: FamilyScope, childId: string, turnId: string) {
  const type = "lesson_hub.tutor_turn";
  const hex = createHash("sha256").update(JSON.stringify([type, scope.familyId, childId, turnId.toLowerCase()])).digest("hex");
  // Custom, deterministic UUIDv8. jobs.id uniqueness arbitrates races between devices.
  const id = [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
  const { error } = await scope.insert("jobs", { id, type, status: "done", payload: { reserved: true } });
  if (error?.code === "23505") return false;
  if (error) throw new Error("tutor_claim_unavailable");
  return true;
}

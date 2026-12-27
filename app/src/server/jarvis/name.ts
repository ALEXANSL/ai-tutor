import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { displayName } from "@/lib/jarvis-name";

// Same family-scoped, completed settings record convention as quality.settings.
const TYPE = "jarvis.display_name";
function rowId(familyId: string) {
  const h = createHash("sha256").update(`${familyId}:${TYPE}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// undefined means unavailable, null means the default name.
export async function readName(familyId: string) {
  try {
    const { data, error } = await forFamily(familyId).select("jobs", "payload")
      .eq("type", TYPE).eq("id", rowId(familyId)).maybeSingle<{ payload: { name?: unknown } | null }>();
    return error ? undefined : displayName(data?.payload?.name);
  } catch {
    return undefined;
  }
}

export async function writeName(familyId: string, name: string | null) {
  const { error } = await forFamily(familyId).upsert("jobs", [
    { id: rowId(familyId), type: TYPE, status: "done", payload: { name } },
  ], "id");
  if (error) throw new Error("Не вдалося зберегти ім’я.");
}

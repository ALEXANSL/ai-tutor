import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { promptSection } from "@/server/prompt-sections";
import { DEFAULT_QUALITY_SETTINGS, OWNER_RULES_MAX, RULE_SECTIONS, type QualityKind, type QualitySettings } from "@/lib/quality";

/**
 * D-175: the one store of Alex's rules that every agent reads. The base rules live in
 * prompts/owner_rules.md (versioned, the same for everybody); Alex's own additions and the quality
 * switches are one key-value row in `jobs` (like the voice settings), so no SQL migration is needed.
 */
export const QUALITY_SETTINGS_TYPE = "quality.settings";

function rowId(familyId: string) {
  const h = createHash("sha256").update(`${familyId}:${QUALITY_SETTINGS_TYPE}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function qualitySettings(familyId: string): Promise<QualitySettings> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("type", QUALITY_SETTINGS_TYPE).eq("id", rowId(familyId)).maybeSingle<{ payload: Partial<QualitySettings> | null }>();
  const saved = data?.payload ?? {};
  return {
    research: typeof saved.research === "boolean" ? saved.research : DEFAULT_QUALITY_SETTINGS.research,
    recheck: typeof saved.recheck === "boolean" ? saved.recheck : DEFAULT_QUALITY_SETTINGS.recheck,
    rules: typeof saved.rules === "string" ? saved.rules.slice(0, OWNER_RULES_MAX) : "",
  };
}

export async function saveQualitySettings(familyId: string, next: QualitySettings) {
  const payload = { research: !!next.research, recheck: !!next.recheck, rules: next.rules.trim().slice(0, OWNER_RULES_MAX), savedAt: new Date().toISOString() };
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: rowId(familyId), type: QUALITY_SETTINGS_TYPE, status: "done", payload }], "id");
  if (error) throw new Error("Не вдалося зберегти правила. Спробуй ще раз.");
}

/** The base rules from prompts/owner_rules.md for this kind of work (common first). */
export function baseOwnerRules(kinds: QualityKind[]) {
  const names = ["common", ...new Set(kinds.flatMap(kind => RULE_SECTIONS[kind]))];
  return names.map(name => promptSection("owner_rules.md", name)).join("\n\n");
}

/** Everything an agent must follow: the base rules, then Alex's own (they win where they differ). */
export async function ownerRules(familyId: string, kinds: QualityKind[], settings?: QualitySettings) {
  const own = (settings ?? await qualitySettings(familyId).catch(() => DEFAULT_QUALITY_SETTINGS)).rules.trim();
  return `Правила Алекса (власника проєкту) — обов’язкові для тебе:\n\n${baseOwnerRules(kinds)}${own ? `\n\nДодаткові правила, які Алекс написав сам (мають перевагу):\n${own}` : ""}`;
}

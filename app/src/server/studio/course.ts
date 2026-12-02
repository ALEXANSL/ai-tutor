import "server-only";
import { forFamily } from "@/server/db/family-scope";

/** Prepare a private course for a Studio project without an assigned subject. */
export async function ensureStudioCourse(familyId: string, projectId: string, title: string) {
  const scope = forFamily(familyId);
  const code = `studio_${projectId.replaceAll("-", "")}`;
  const created = await scope.client.from("subjects").upsert({
    owner_family_id: familyId, code, name_uk: title, kind: "course", active: false, is_stub: false, sort_order: 1000,
  }, { onConflict: "owner_family_id,code", ignoreDuplicates: true });
  if (created.error) throw new Error("Не вдалося створити курс.");
  const found = await scope.select("subjects", "id").eq("code", code).maybeSingle<{ id: string }>();
  if (found.error || !found.data) throw new Error("Не вдалося знайти курс.");
  return found.data.id;
}

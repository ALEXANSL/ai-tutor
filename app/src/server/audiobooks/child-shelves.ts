import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { visibleExtensionSubjects } from "@/server/studio/links";

type Subject = { id: string; name_uk: string; kind: string; group_id: string | null };
export async function childShelves(family: string) {
  const scope = forFamily(family);
  const [subjects, groups, extended] = await Promise.all([
    scope.select("subjects","id,name_uk,kind,group_id").eq("active",true).eq("is_stub",false).order("sort_order").returns<Subject[]>(),
    scope.select("course_groups","id").eq("active",true).returns<{id:string}[]>(),
    visibleExtensionSubjects(family).catch(()=>new Set<string>()),
  ]);
  if(subjects.error || groups.error) throw new Error("Не вдалося прочитати видимі предмети");
  const active = new Set(groups.data?.map(g=>g.id));
  return (subjects.data ?? []).filter(s=>s.kind === "school_subject" || (s.kind === "course" && (!s.group_id || active.has(s.group_id))))
    .map(s=>({id:s.id, name:s.name_uk, kind:s.kind, extended:extended.has(s.id)}));
}

import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { subjectBrand } from "@/lib/subject-brand";

/** The family's maths or Ukrainian language school subject, when it is open to the child. */
export async function findSchoolSubject(familyId: string, icon: "math" | "ukrLang"): Promise<{ id: string; name: string } | null> {
  const { data } = await forFamily(familyId).select("subjects", "id, name_uk").eq("kind", "school_subject").eq("active", true).order("sort_order").returns<{ id: string; name_uk: string }[]>();
  const found = (data ?? []).find(subject => subjectBrand(subject.name_uk).icon === icon);
  return found ? { id: found.id, name: found.name_uk } : null;
}

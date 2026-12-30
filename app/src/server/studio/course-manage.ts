import "server-only";
import { z } from "zod";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_TYPE, WORK_TYPE, pdfPath, pptxPath } from "@/server/decks/store";
import { PPTX_BUCKET } from "@/server/decks/pptx-storage";
import { removeDeckBackup } from "@/server/decks/backup";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { countModules, moduleStateKey, type ModuleCounts, type ModuleStateKey } from "@/lib/course-status";
import { studioActive, type StudioProject } from "@/lib/studio";
import { readStudioProject, saveStudioProject, STUDIO_PROJECT, STUDIO_STEP } from "./store";
import { STUDIO_FORM_DRAFT } from "./drafts";
import { PLAN_NOTE } from "./plan-notes";

/**
 * D-227 (Alex 2026-12-18): a course that stays a draft or was stopped must show that it is a draft and
 * be editable, archivable or deletable; each module shows its own state on the course page and can be
 * remade with remarks. A course the child sees, or a module on YouTube, is never deleted.
 */
export interface ModuleCard { index: number; id: string; title: string; key: ModuleStateKey; youtube: boolean }
type CardRow = { id: string; title: string | null; state: string; error: string | null; published: string | boolean | null; youtube: string | null };

async function readCards(family: string, ids: string[]) {
  const rows = new Map<string, CardRow>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await forFamily(family).select("jobs", "id,title:deck_card->>title,state:deck_card->>state,error:deck_card->>error,published:deck_card->>published,youtube:deck_card->youtube->>videoId")
      .eq("type", DECK_TYPE).in("id", ids.slice(offset, offset + 100)).returns<CardRow[]>();
    if (error) throw new Error("Не вдалося прочитати модулі курсу.");
    for (const row of data ?? []) rows.set(row.id, row);
  }
  return rows;
}

const moduleCount = (project: Pick<StudioProject, "request" | "plan">) => project.request.output === "presentation" ? project.plan?.lessons.length ?? 0 : 0;

/** Every module of a presentation course in plan order, with its state (no deck yet = not started). */
export async function courseModuleCards(family: string, projectId: string, project: Pick<StudioProject, "request" | "plan">): Promise<ModuleCard[]> {
  const count = moduleCount(project);
  if (!count) return [];
  const ids = Array.from({ length: count }, (_, index) => studioDeckId(family, projectId, index));
  const rows = await readCards(family, ids);
  return ids.map((id, index) => {
    const row = rows.get(id);
    return { index, id, title: row?.title || project.plan!.lessons[index]!.title, key: moduleStateKey(row), youtube: !!row?.youtube };
  });
}

/** Module counts of many courses in a few queries (the course list). */
export async function coursesModuleCounts(family: string, courses: { id: string; modules: boolean; planned: number }[]): Promise<Map<string, ModuleCounts>> {
  const wanted = courses.filter(course => course.modules && course.planned > 0)
    .map(course => ({ id: course.id, ids: Array.from({ length: course.planned }, (_, index) => studioDeckId(family, course.id, index)) }));
  const rows = await readCards(family, wanted.flatMap(course => course.ids));
  return new Map(wanted.map(course => [course.id, {
    ...countModules(course.ids.map(id => moduleStateKey(rows.get(id)))),
    youtubeUploads: course.ids.filter(id => rows.get(id)?.youtube).length,
  }]));
}

export type ManageResult = { status: "ok"; message: string } | { status: "error"; message: string };
const ok = (message: string): ManageResult => ({ status: "ok", message });
const fail = (message: string): ManageResult => ({ status: "error", message });

/** Archive hides a course from the main list (nothing is deleted, nothing more is prepared). */
export async function archiveStudioCourse(family: string, id: string, archived: boolean): Promise<ManageResult> {
  const project = await readStudioProject(family, z.uuid().parse(id));
  if (!project || project.request.mode !== "course") return fail("Курс не знайдено. Онови сторінку.");
  if (archived && studioActive(project.state)) return fail("Курс зараз готується. Спершу зупини його, потім відправ в архів.");
  if (archived && (await courseModuleCards(family, id, project)).some(card => card.key === "working")) return fail("Модулі курсу ще готуються. Спершу натисни «Зупинити модулі курсу» на сторінці курсу.");
  await saveStudioProject(family, id, project, { archived: archived || undefined });
  return ok(archived ? "Курс відправлено в архів. Його можна повернути будь-коли." : "Курс повернуто з архіву.");
}

/**
 * Deletes a course with its modules. Refused while anything is being prepared, when the child sees it,
 * or when a module is on YouTube. An English version is unlinked from its Ukrainian course, so
 * «Зробити англійську версію» can be pressed again later.
 */
export async function deleteStudioCourse(family: string, id: string): Promise<ManageResult> {
  const project = await readStudioProject(family, z.uuid().parse(id));
  if (!project) return ok("Курс уже видалено.");
  if (project.request.mode !== "course") return fail("Тут можна видалити лише курс.");
  if (studioActive(project.state)) return fail("Курс зараз готується. Спершу зупини його, потім видали.");
  if (project.publication) return fail("Цей курс бачить дитина, тому його не видаляємо. Можна вимкнути доступ або відправити курс в архів.");
  if (project.languageVersions?.en && await readStudioProject(family, project.languageVersions.en)) return fail("У курсу є англійська версія. Спершу видали її, потім цей курс.");
  const cards = await courseModuleCards(family, id, project);
  if (cards.some(card => card.key === "working")) return fail("Модулі курсу ще готуються. Спершу натисни «Зупинити модулі курсу» на сторінці курсу.");
  if (cards.some(card => card.youtube || card.key === "published")) return fail("Частина модулів уже на YouTube або опублікована, тому курс не видаляємо. Відправ його в архів.");
  const scope = forFamily(family);
  const decks = cards.filter(card => card.key !== "not_started").map(card => card.id);
  if (decks.length) {
    const work = await scope.delete("jobs").eq("type", WORK_TYPE).in("dedupe_key", decks.map(deck => `${WORK_TYPE}:${deck}`));
    const rows = await scope.delete("jobs").eq("type", DECK_TYPE).in("id", decks);
    if (work.error || rows.error) throw new Error("Не вдалося видалити модулі курсу. Спробуй ще раз.");
    await createServiceClient().storage.from(PPTX_BUCKET).remove(decks.flatMap(deck => [pptxPath(family, deck), pdfPath(family, deck)])).catch(() => undefined);
    await Promise.all(decks.map(deck => removeDeckBackup(family, deck)));
  }
  const steps = await scope.delete("jobs").eq("type", STUDIO_STEP).eq("payload->>projectId", id).neq("status", "running");
  const units = await scope.delete("jobs").eq("type", "studio.unit").eq("payload->>projectId", id);
  const media = await scope.delete("jobs").eq("type", "studio.course_media").eq("payload->>projectId", id);
  await scope.delete("jobs").eq("type", PLAN_NOTE).eq("payload->>projectId", id);
  const row = await scope.delete("jobs").eq("type", STUDIO_PROJECT).eq("id", id);
  if (steps.error || units.error || media.error || row.error) throw new Error("Не вдалося видалити курс. Спробуй ще раз.");
  if (project.request.versionOf) await unlinkEnglish(family, project.request.versionOf, id);
  return ok(project.request.versionOf ? "Англійську версію видалено. Її можна зробити знову кнопкою «Зробити англійську версію»." : "Курс видалено.");
}

/** Only the link to the English version changes; the Ukrainian course keeps everything else. */
async function unlinkEnglish(family: string, parentId: string, englishId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await forFamily(family).select("jobs", "payload").eq("id", parentId).eq("type", STUDIO_PROJECT).maybeSingle<{ payload: StudioProject }>();
    const stored = data?.payload;
    if (!stored || stored.languageVersions?.en !== englishId) return;
    const languageVersions = { ...stored.languageVersions };
    delete languageVersions.en;
    // The stored row is updated as stored (large courses keep their lessons in separate rows).
    const next = { ...stored, languageVersions: Object.keys(languageVersions).length ? languageVersions : undefined, request: { ...stored.request, alsoEnglish: undefined }, revision: stored.revision + 1 };
    const saved = await forFamily(family).update("jobs", { payload: next }).eq("id", parentId).eq("type", STUDIO_PROJECT)
      .eq("payload->>revision", String(stored.revision)).select("id").maybeSingle<{ id: string }>();
    if (saved.data) return;
  }
  console.warn(`english version ${englishId} deleted but ${parentId} still links it`);
}

/** A saved but never launched course draft: archive (hide) or delete. */
export async function manageCourseFormDraft(family: string, id: string, action: "archive" | "restore" | "delete"): Promise<ManageResult> {
  z.uuid().parse(id);
  const scope = forFamily(family);
  const { data, error } = await scope.select("jobs", "payload").eq("id", id).eq("type", STUDIO_FORM_DRAFT).maybeSingle<{ payload: { projectId?: string | null } & Record<string, unknown> }>();
  if (error) throw new Error("Не вдалося прочитати чернетку.");
  if (!data) return ok("Чернетку вже видалено.");
  if (data.payload.projectId) return fail("Цю чернетку вже запущено. Керуй нею як курсом.");
  if (action === "delete") {
    const removed = await scope.delete("jobs").eq("id", id).eq("type", STUDIO_FORM_DRAFT).is("payload->>projectId", null).is("locked_until", null);
    if (removed.error) throw new Error("Не вдалося видалити чернетку. Спробуй ще раз.");
    return ok("Чернетку видалено.");
  }
  const payload = { ...data.payload, archived: action === "archive" || undefined, updatedAt: new Date().toISOString() };
  const saved = await scope.update("jobs", { payload }).eq("id", id).eq("type", STUDIO_FORM_DRAFT).is("payload->>projectId", null).select("id").maybeSingle<{ id: string }>();
  if (saved.error || !saved.data) throw new Error("Чернетку вже змінено. Онови сторінку.");
  return ok(action === "archive" ? "Чернетку відправлено в архів." : "Чернетку повернуто з архіву.");
}

import "server-only";
import { createHash } from "node:crypto";
import { isAdultStudio, isEnglishStudio, studioRequestSchema, type StudioProject, type StudioRequest } from "@/lib/studio";
import { readStudioProject, saveStudioProject } from "./store";

/** The same English version id for a course every time (a repeated click or step never makes a second one). */
export function englishVersionId(projectId: string) {
  const hex = createHash("sha256").update(`studio.language-version:v1:en:${projectId.toLowerCase()}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Whether a Ukrainian adult course can get its English version now (its plan is complete). */
export function canMakeEnglishVersion(project: Pick<StudioProject, "request" | "plan" | "languageVersions">) {
  return isAdultStudio(project.request) && !isEnglishStudio(project.request) && !project.request.versionOf
    && !project.languageVersions?.en && project.plan?.lessons.length === project.request.lessonCount;
}

/**
 * D-234 (Alex 2026-12-19): «поїздка до Львова» means nothing to an English-speaking viewer. The English
 * version keeps the same lessons and lesson structure, but every local example is replaced with one this
 * audience knows. The same rules sit in studio_adult.md and deck_course.md (section english).
 */
export const ENGLISH_LOCALIZATION = [
  "Localization for an English-speaking audience (replace, never translate literally):",
  "- Ukrainian cities and places (Lviv, Kyiv, the Carpathians…) → famous places this audience knows: a weekend in Rome, Paris or London, a hike in the Swiss Alps or the Lake District.",
  "- Hryvnias (грн) → US dollars with realistic amounts (not converted numbers).",
  "- Ukrainian services, institutions and documents (Diia, the housing office ЖЕК, the Ukrainian Foreign Ministry, РНОКПП tax number, a UA… IBAN) → their general equivalents: a government app, the landlord or building management, your government's official travel advice, a passport and tax ID number, a made-up example IBAN.",
  "- Emergency and utility numbers → «your local emergency number» or the gas or power company, never a Ukrainian number.",
  "- «Answer in Ukrainian», «explain in simple Ukrainian», phrases written in Ukrainian letters → in English; a foreign language to practise is Spanish, French or Italian.",
  "- Names in examples → common English names; family details stay fictional.",
].join("\n");

/**
 * D-200: the English version of an adult course is its own course, produced separately in English
 * (screen text, pictures and voice), not a translation track. It follows the approved Ukrainian plan,
 * which goes in as a provided source, and uses the same book and budget limit.
 */
export function englishVersionRequest(projectId: string, project: Pick<StudioProject, "request" | "plan">): StudioRequest {
  const plan = project.plan!;
  const outline = [
    "Approved plan of the Ukrainian version of this course. Keep the same lessons in the same order, with the same goals and depth; write everything natively in English for an international audience.",
    ENGLISH_LOCALIZATION,
    `Course: ${plan.title}`, plan.overview, `Objectives:\n${plan.objectives.map(item => `- ${item}`).join("\n")}`,
    ...plan.lessons.map((lesson, index) => `${index + 1}. ${lesson.title}\n${lesson.goal}${lesson.topics?.length ? `\nTopics: ${lesson.topics.join("; ")}` : ""}`),
  ].join("\n\n");
  const own = project.request.sourceText.trim();
  const sourceText = (own ? `${outline}\n\n---\nAuthor's own materials (Ukrainian):\n${own}` : outline).slice(0, 40000);
  const rest: Partial<StudioRequest> = { ...project.request };
  delete rest.alsoEnglish;
  // D-234: the Ukrainian screenshots and the Ukrainian voice stay with the Ukrainian course; the English
  // version gets its own screenshots (taken later) and an English voice.
  delete rest.media; delete rest.voiceId;
  return studioRequestSchema.parse({ ...rest, language: "en", versionOf: projectId, sourceText });
}

/** Start (once) the English version and remember it on the Ukrainian course. Returns its project id. */
export async function startEnglishVersion(familyId: string, projectId: string, project: StudioProject): Promise<string> {
  if (!canMakeEnglishVersion(project)) {
    if (project.languageVersions?.en) return project.languageVersions.en;
    throw new Error("Англійську версію можна зробити для курсу для дорослих, коли його план готовий.");
  }
  const { startStudio } = await import("./workflow");
  const id = await startStudio(familyId, englishVersionRequest(projectId, project), englishVersionId(projectId));
  // The course may have moved on while the version was created: save on its newest state.
  for (let attempt = 0; attempt < 3; attempt++) {
    const fresh = await readStudioProject(familyId, projectId);
    if (!fresh || fresh.languageVersions?.en === id) break;
    try { await saveStudioProject(familyId, projectId, fresh, { languageVersions: { ...fresh.languageVersions, en: id } }); break; }
    catch (error) { if (attempt === 2) throw error; }
  }
  return id;
}

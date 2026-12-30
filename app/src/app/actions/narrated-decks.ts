"use server";
import { gateVerdict, gateView, newGate, remarkKey, resumeGate } from "@/lib/release-gate";
import { AUDIT_TYPE, startRepair } from "@/server/decks/audit";
import { enqueueJob } from "@/server/jobs/runner";
import { kickJobs } from "@/server/jobs/kick";
import { deckOutline, remarkedDeckPatch } from "@/server/decks/remark";
import { isAdultDeck } from "@/lib/narrated-deck";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { queueLessonDeck, scheduleDeck } from "@/server/decks/lesson-deck";
import { forFamily } from "@/server/db/family-scope";
import { deckLessonOptions } from "@/server/decks/placement";
import { WORK_TYPE, getDeck, listDecks, updateDeck } from "@/server/decks/store";
import { universalDeckPatch } from "@/lib/universal-lesson";
import { deleteAudioBytes } from "@/server/audiobooks/storage";
import { audioHash } from "@/server/audiobooks/text";
import { getYouTubeSettings } from "@/server/youtube/settings";
import { MATH_DECK_FORMATS, isMathSubject, parseProblemNumbers } from "@/lib/math-deck";
import { mathLessonProblemNumbers, mathProblemsSource, mathSummarySource } from "@/server/decks/math/source";
import { youtubePending, youtubeUploadWanted } from "@/server/youtube/publish";
import { startOwnDeck } from "@/server/decks/own-deck";
import { shortPossible, shortRequest } from "@/server/youtube/short-store";
import { loadDeckBackup, removeDeckBackup, saveDeckBackup, stoppedDeckPatch } from "@/server/decks/backup";

const schedule = scheduleDeck;

export async function deckLessonsAction(subjectId: string) {
  const { familyId } = await requireParentAccess();
  return deckLessonOptions(familyId, z.string().uuid().parse(subjectId));
}

/** Old-lesson conversion: queue a narrated presentation for one ready lesson of
 * the subject. The key is the family, topic and resolved lesson link, so a second
 * press (or a double tap) reopens the same deck and never pays again. */
export async function makeLessonDeck(subjectId: string, topicId: string) {
  const { familyId } = await requireParentAccess();
  z.string().uuid().parse(subjectId);
  z.string().uuid().parse(topicId);
  const lesson = (await deckLessonOptions(familyId, subjectId)).find(item => item.id === topicId);
  if (!lesson) throw new Error("Цей урок недоступний для презентації.");
  const id = await queueLessonDeck(familyId, {
    key: ["lesson-deck", familyId, topicId, lesson.href], subjectId, topicId,
    title: lesson.title, href: lesson.href, wishes: "",
  });
  revalidatePath(`/parent/subjects/${subjectId}`);
  revalidatePath(`/parent/courses/${subjectId}`);
  return id;
}

async function validatePlacement(familyId: string, subjectId: string, topicId: string | null) {
  if (topicId === null) return;
  z.string().uuid().parse(topicId);
  const options = await deckLessonOptions(familyId, subjectId);
  if (!options.some(item => item.id === topicId)) throw new Error("Вибраний урок недоступний у цьому предметі.");
}

export async function changeDeckPlacement(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck || deck.state === "processing") throw new Error("Зміна прив’язки доступна після підготовки.");
  const raw = z.string().parse(form.get("topicId"));
  const topicId = raw || null;
  await validatePlacement(familyId, deck.subjectId, topicId);
  await updateDeck(familyId, id, deck, { topicId });
  revalidatePath(`/subject/${deck.subjectId}`);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

export async function startDeck(driveId: string, subjectId: string, topicId: string | null = null) {
  const { familyId } = await requireParentAccess();
  return startOwnDeck(familyId, { driveId, subjectId, topicId });
}

export async function retryDeck(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck || deck.state === "ready") return;
  if (deck.state === "error") await updateDeck(familyId, id, deck, { state: "processing", error: "", parentStopped: undefined, autoRecovery: undefined, ...(deck.gate?.status === "held" ? { gate: resumeGate(deck.gate) } : {}) });
  // D-181: after a top-up the parent need not wait up to an hour for the next automatic attempt.
  if (deck.state === "processing" && deck.retry) {
    await updateDeck(familyId, id, deck, { retry: null });
    await forFamily(familyId).update("jobs", { run_after: new Date().toISOString() })
      .eq("type", WORK_TYPE).eq("dedupe_key", `${WORK_TYPE}:${id}`).eq("status", "queued");
  }
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
  revalidatePath("/parent/youtube");
}

/** D-195: stop a lesson that is being prepared. A remade lesson returns to its previous version. */
export async function stopDeck(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  if (!deck || deck.state !== "processing") return;
  const backup = deck.generated ? await loadDeckBackup(familyId, id) : undefined;
  const patch = stoppedDeckPatch(deck, backup);
  await updateDeck(familyId, id, deck, patch);
  if (backup) await removeDeckBackup(familyId, id);
  // A restored lesson whose slide files were already replaced is laid out again from its own text (free).
  if (patch.state === "processing") await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
  revalidatePath("/parent/studio/presentations");
}

/** ADR-049: render (or re-render) the server MP4 in the background. */
export async function remakeDeckVideo(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck || deck.state !== "ready") throw new Error("Відео можна зробити після озвучення всіх слайдів.");
  if (deck.video?.state === "ready") return;
  if (deck.video?.state !== "pending") await updateDeck(familyId, id, deck, { video: { ...deck.video, state: "pending", error: undefined } });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
  revalidatePath("/parent/studio/presentations");
}

/** ADR-049: voice the same lecture text again with the current narration voice
 * (ElevenLabs once configured). Saved voice files are keyed by the text only,
 * so they are deleted first; slides, pictures and script stay as they are. */
export async function revoiceDeck(id: string, form?: FormData) {
  const { familyId } = await requireParentAccess();
  z.string().uuid().parse(id);
  // D-148: the parent may pick another ElevenLabs voice for this lesson.
  const picked = form?.get("voiceId");
  const voiceId = typeof picked === "string" && /^[A-Za-z0-9]{20}$/.test(picked) ? picked : undefined;
  const deck = await getDeck(familyId, id);
  if (!deck || deck.state !== "ready" || !deck.slides.length || !deck.slides.every(s => s.narration)) throw new Error("Переозвучити можна лише готову презентацію.");
  await deleteAudioBytes(familyId, id, deck.slides.map(s => audioHash(s.narration)));
  await updateDeck(familyId, id, deck, { state: "processing", error: "", retry: null, video: null, voice: undefined, voiceNote: null, ...(voiceId ? { voiceId } : {}), slides: deck.slides.map(s => ({ ...s, ready: false })) });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

export async function publishDeck(id: string, published: boolean) {
  const { familyId } = await requireParentAccess();
  z.boolean().parse(published);
  await setDeckPublished(familyId, id, published);
}

/** «Опублікувати дитині вибрані» on the lessons dashboard: each ready lesson is published the
 * same way as its own button (and goes to YouTube when the channel is connected). One lesson
 * that cannot be published never stops the others. */
export async function publishDecks(form: FormData) {
  const { familyId } = await requireParentAccess();
  const ids = z.array(z.string().uuid()).max(100).parse(form.getAll("ids").map(String));
  for (const id of new Set(ids)) {
    await setDeckPublished(familyId, id, true).catch(error => console.error(`bulk publish ${id} failed: ${(error as Error).message}`));
  }
  revalidatePath("/parent/studio/presentations");
}

async function setDeckPublished(familyId: string, id: string, published: boolean) {
  const deck = await getDeck(familyId, id);
  if (!deck || deck.state !== "ready" || !deck.slides.length || !deck.slides.every(s => s.ready && s.narration)) throw new Error("Публікація доступна після озвучення всіх слайдів.");
  // D-182: «Від автора» goes to the YouTube channel by itself; it is not a lesson for the child.
  if (published && deck.digest) throw new Error("Ролик «Від автора» — лише для YouTube, дитині його не публікуємо.");
  // D-203: an adult course module is never shown to the child.
  if (published && isAdultDeck(deck)) throw new Error("Модуль курсу для дорослих дитині не публікується.");
  if (published && deck.generated?.standaloneCourse) {
    const activated = await forFamily(familyId).update("subjects", { active: true }).eq("id", deck.subjectId).eq("kind", "course");
    if (activated.error) throw new Error("Не вдалося активувати курс для презентації.");
  }
  // ADR-054: publishing also puts the lesson on the family's YouTube channel (when connected).
  const next = { ...deck, published };
  const youtube = youtubeUploadWanted(next, await getYouTubeSettings(familyId).catch(() => null)) ? youtubePending(next) : {};
  await updateDeck(familyId, id, deck, { published, ...youtube });
  if (youtube.youtube) await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
  revalidatePath(`/subject/${deck.subjectId}`);
}

const mathChoice = z.object({
  format: z.enum(MATH_DECK_FORMATS),
  problems: z.string().max(200).optional(),
  summaryTopicIds: z.array(z.string().uuid()).max(6).optional(),
});

/** D-159: what the maths form needs for a lesson — whether the subject is maths, and the numbers
 * of the lesson's textbook problems when it is a lesson of the textbook package (Math V2). */
export async function mathDeckOptionsAction(subjectId: string, topicId: string) {
  const { familyId } = await requireParentAccess();
  const ids = z.string().uuid();
  const subject = await forFamily(familyId).select("subjects", "name_uk").eq("id", ids.parse(subjectId)).maybeSingle<{ name_uk: string }>();
  if (!isMathSubject(subject.data?.name_uk ?? "")) return { math: false as const };
  const lesson = (await deckLessonOptions(familyId, subjectId)).find(item => item.id === ids.parse(topicId));
  const v2 = lesson?.href.match(/^\/math-course-v2\/([0-9a-f-]{36})$/u)?.[1];
  return { math: true as const, problems: v2 ? await mathLessonProblemNumbers(familyId, v2) : [] };
}

export async function generateLessonDeck(subjectId: string, topicId: string, wishes: string, requestId: string, math?: z.input<typeof mathChoice>) {
  const { familyId } = await requireParentAccess();
  const ids = z.string().uuid();
  const options = await deckLessonOptions(familyId, ids.parse(subjectId));
  const topic = ids.parse(topicId);
  const lesson = options.find(item => item.id === topic);
  if (!lesson) throw new Error("Вибраний урок недоступний у цьому предметі.");
  const request = { key: ["lesson-deck", familyId, subjectId, topic, ids.parse(requestId)], subjectId, topicId: topic, title: lesson.title, href: lesson.href, wishes: z.string().max(2000).parse(wishes) };
  if (!math) return queueLessonDeck(familyId, request);
  const choice = mathChoice.parse(math);
  // D-159: maths modules — theory, textbook problems № xxx–yyy, or a summary of adjacent topics.
  if (choice.format === "problems") {
    const v2 = lesson.href.match(/^\/math-course-v2\/([0-9a-f-]{36})$/u)?.[1];
    if (!v2) throw new Error("Розбір задач доступний для уроків підручника з математики (пакет Істера).");
    const source = await mathProblemsSource(familyId, v2, parseProblemNumbers(choice.problems ?? ""));
    const numbers = source.numbers.length > 1 ? `№ ${source.numbers[0]}–${source.numbers.at(-1)}` : `№ ${source.numbers[0]}`;
    return queueLessonDeck(familyId, { ...request, title: `Розв’язуємо задачі ${numbers}. ${lesson.title}`.slice(0, 160), source: source.text,
      math: { format: "problems", problems: source.numbers, figures: source.figures } });
  }
  if (choice.format === "summary") {
    const chosen = [...new Set([...(choice.summaryTopicIds ?? []), topic])];
    const hrefs = chosen.map(id => options.find(o => o.id === id)).filter(o => o && /^\/math-course-v2\//u.test(o.href));
    if (hrefs.length < 2) throw new Error("Для підсумку обери щонайменше дві теми з підручника.");
    const source = await mathSummarySource(familyId, hrefs.map(o => o!.href.split("/")[2]!));
    return queueLessonDeck(familyId, { ...request, title: `Підсумок: ${hrefs.map(o => o!.title).join(", ")}`.slice(0, 160), source, math: { format: "summary" } });
  }
  return queueLessonDeck(familyId, { ...request, math: { format: "theory" } });
}

/** ADR-050: rebuild a generated deck with a real picture on every slide. Keeps the
 * script and the narration text, so saved voice files are reused and only the
 * pictures are paid for (cached pictures are free). */
export async function redrawDeckIllustrations(id: string) {
  const { familyId } = await requireParentAccess();
  z.string().uuid().parse(id);
  const deck = await getDeck(familyId, id);
  const plan = deck?.generated?.plan;
  if (!deck || !deck.generated || !plan || deck.state === "processing") throw new Error("Перемалювати можна лише готову презентацію, створену з уроку.");
  // D-265: the new pictures are judged by the reviewer; the ready lesson is kept in case they do not pass.
  if (deck.state === "ready") await saveDeckBackup(familyId, id, deck).catch(error => console.warn(`deck ${id} backup skipped: ${(error as Error).message}`));
  await updateDeck(familyId, id, deck, {
    state: "processing", error: "", retry: null, slides: [], video: null, voice: undefined, gate: { ...newGate("pictures", deck.gate), ...(deck.state === "ready" ? { repair: true as const } : {}) },
    generated: { ...deck.generated, pptxReady: false, plan: { slides: plan.slides.map(({ visual: _visual, drawing: _drawing, looked: _looked, seen: _seen, doubt: _doubt, pictureOk: _ok, ...slide }) => slide) } },
  });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** ADR-052: write the deck again with the lesson team (new script, pictures and voice).
 * The old audio files stay in storage and are reused only if a narration repeats word for word. */
export async function remakeDeckWithTeam(id: string, form?: FormData) {
  const { familyId } = await requireParentAccess();
  z.string().uuid().parse(id);
  const deck = await getDeck(familyId, id);
  if (!deck || !deck.generated || deck.state === "processing") throw new Error("Переробити командою можна лише готову презентацію, створену з уроку.");
  const revisionNotes = z.string().trim().max(3000, "Зауваження має містити до 3000 символів.").parse(form?.get("remarks") ?? "");
  const subject = deck.generated.math ? "" : (await forFamily(familyId).select("subjects", "name_uk").eq("id", deck.subjectId).maybeSingle<{ name_uk: string }>()).data?.name_uk ?? "";
  const math = deck.generated.math ?? (isMathSubject(subject) ? { format: "theory" as const } : undefined);
  // D-195: the ready lesson is kept aside, so «Зупинити підготовку» can bring it back.
  if (deck.state === "ready") await saveDeckBackup(familyId, id, deck).catch(error => console.warn(`deck ${id} backup skipped: ${(error as Error).message}`));
  const previousOutline = revisionNotes ? deckOutline(deck.generated.plan) : undefined;
  await updateDeck(familyId, id, deck, {
    state: "processing", error: "", retry: null, slides: [], video: null, voice: undefined, gate: null,
    generated: { href: deck.generated.href, wishes: deck.generated.wishes, source: deck.generated.source, standaloneCourse: deck.generated.standaloneCourse, ...(deck.generated.course ? { course: deck.generated.course } : {}), ...(revisionNotes ? { revisionNotes, previousOutline } : {}),
      // D-165: a remade maths lesson keeps its module (and an older maths deck becomes a theory module).
      ...(math ? { math } : {}) },
  });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-264: a remark to a course module that is still being prepared. The checked facts and the research stay; the script is written again with the remark. */
export async function remarkWorkingDeck(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  const remark = z.string().trim().min(5, "Опиши, що змінити.").max(3000, "Зауваження має містити до 3000 символів.").parse(form.get("remarks") ?? "");
  const deck = await getDeck(familyId, z.uuid().parse(id));
  const generated = deck?.generated;
  if (!deck || !generated?.course || deck.state !== "processing" || generated.layoutOnly) throw new Error("Модуль уже готовий або зупинений. Онови сторінку й натисни «Переробити модуль».");
  await updateDeck(familyId, id, deck, remarkedDeckPatch(generated, remark));
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** Rebuild the files with the current layout using saved text, images and audio. */
export async function reformatDeck(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  if (!deck?.generated?.plan || deck.state !== "ready" || !deck.slides.length || !deck.slides.every(slide => slide.ready)) return;
  await updateDeck(familyId, id, deck, {
    state: "processing", error: "", retry: null,
    generated: { ...deck.generated, pptxReady: false, layoutOnly: true, layoutChecked: undefined },
  });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-173: make every prepared lesson universal: no "Урок N", § or page labels on slides, in the
 * voice or in the title. Free re-layout; only changed voice lines (the title slide) are re-voiced. */
export async function universalizeDecks() {
  const { familyId } = await requireParentAccess();
  const rows = await listDecks(familyId);
  // Two lessons per press: each re-layout rebuilds files and a video, and many at once overloaded the database (2026-12-08).
  let started = 0;
  for (const row of rows.filter(r => r.state === "ready")) {
    if (started >= 2) break;
    // One busy or slow lesson never stops the rest; pressing the button again picks it up.
    try {
      const deck = await getDeck(familyId, row.id);
      const patch = deck && universalDeckPatch(deck);
      if (!deck || !patch) continue;
      await updateDeck(familyId, row.id, deck, patch);
      if (patch.state === "processing") { await schedule(familyId, row.id); started++; }
    } catch (error) { console.warn(`universal deck ${row.id} skipped: ${(error as Error).message}`); }
  }
  revalidatePath("/parent/studio/presentations");
}

/** ADR-054: put this lesson on YouTube now (or again, replacing the old upload). */
export async function uploadDeckToYouTube(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck) throw new Error("Презентацію не знайдено.");
  if (isAdultDeck(deck)) throw new Error("Модуль курсу для дорослих піде на канал дорослих курсів, а не на дитячий канал.");
  if (!youtubeUploadWanted(deck, await getYouTubeSettings(familyId), true)) throw new Error("Викласти на YouTube можна, коли канал підключено й відео уроку готове.");
  // D-265: a lesson with critical remarks is not uploaded; they are fixed first (or marked as wrong).
  if (gateVerdict(deck.gate, deck.slides) === "hold") throw new Error("Рецензент має критичні зауваження до цього уроку. Спершу їх треба виправити.");
  await updateDeck(familyId, id, deck, youtubePending(deck, deck.gate?.status === "waived"));
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/**
 * D-265 (Alex 2026-12-30): «на кожен коментар додати чекбокс … або прийняти, або вибрати певні та
 * все одно виправити. Критичні обробляються автоматом». On a ready lesson the critical remarks are
 * always part of the fix; the ticked small ones go with them. Only changed slides are paid for.
 */
export async function fixDeckRemarks(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  const view = gateView(deck?.gate);
  if (!deck || deck.state !== "ready" || !view) throw new Error("Онови сторінку: урок уже змінився.");
  const picked = new Set(form.getAll("remark").map(String));
  const chosen = [...view.critical, ...view.minor.filter(issue => picked.has(remarkKey(issue)))];
  if (!chosen.length && !view.low.length) return;
  await startRepair(familyId, id, deck, chosen);
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-265: the small remarks are fine as they are. */
export async function acceptDeckRemarks(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  if (!deck?.gate || deck.state !== "ready") return;
  await updateDeck(familyId, id, deck, { gate: { ...deck.gate, accepted: new Date().toISOString() } });
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-265: the parent says the reviewer is wrong: the lesson goes on as it is. */
export async function waiveDeckRemarks(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  if (!deck?.gate || deck.state === "processing") return;
  await updateDeck(familyId, id, deck, { gate: { ...deck.gate, status: "waived" }, ...(deck.state === "error" ? { state: "processing", error: "", retry: null } : {}) });
  if (deck.state === "error") await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-265: check a ready lesson once more (no change to it, about $0.2). */
export async function auditDeck(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, z.uuid().parse(id));
  if (!deck || deck.state !== "ready") return;
  if (deck.gate) await updateDeck(familyId, id, deck, { gate: { ...deck.gate, status: "audit", hash: undefined, accepted: undefined } });
  await enqueueJob(familyId, AUDIT_TYPE, { deckId: id }, { dedupeKey: `${AUDIT_TYPE}:${id}`, maxAttempts: 3 });
  kickJobs();
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-211: cut a vertical Short from this lesson (`again`: another moment than the current one). */
export async function makeDeckShort(id: string, again: boolean) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck) throw new Error("Презентацію не знайдено.");
  if (!shortPossible(deck)) throw new Error("Шортс можна зробити з готового уроку чи модуля курсу, коли його відео MP4 зібрано.");
  if (deck.short?.youtube?.state === "pending") throw new Error("Шортс саме викладається на YouTube.");
  await updateDeck(familyId, id, deck, shortRequest(deck, again));
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-211: the parent watched the Short and sends it to YouTube. */
export async function publishDeckShort(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck?.short || deck.short.state !== "ready") throw new Error("Шортс ще не готовий.");
  if (deck.short.youtube?.state === "ready" || deck.short.youtube?.state === "pending") return;
  if (!await getYouTubeSettings(familyId, isAdultDeck(deck) ? "adult" : "kids")) throw new Error("Спершу підключіть YouTube-канал у Налаштуваннях.");
  await updateDeck(familyId, id, deck, { short: { ...deck.short, youtube: { state: "pending", failures: 0 } } });
  await schedule(familyId, id);
  revalidatePath(`/parent/studio/presentations/${id}`);
}

/** D-211: drop the Short (a Short already on YouTube stays there; only the app forgets it). */
export async function dropDeckShort(id: string) {
  const { familyId } = await requireParentAccess();
  const deck = await getDeck(familyId, id);
  if (!deck?.short) return;
  await updateDeck(familyId, id, deck, { short: null });
  revalidatePath(`/parent/studio/presentations/${id}`);
}

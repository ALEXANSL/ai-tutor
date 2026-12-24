import "server-only";
import { createHash } from "node:crypto";
import { HOMEWORK_HELP } from "@/lib/homework";
import { schoolToday } from "@/lib/eschool";
import { coveredMs, reachedCoverage } from "@/lib/lesson-hub/coverage";
import { isChildPublication } from "@/lib/lesson-hub/policy";
import { activeRules, cleanRules, type HomeworkGate, type LearningRules } from "@/lib/lesson-hub/rules";
import { forFamily } from "@/server/db/family-scope";
import { getDeck, listDecks } from "@/server/decks/store";
import { hubEnabled } from "./hub";
import { deckQuestions } from "./load";
import { buildRound, missionSlots } from "./practice";
import { readProgress, type HubOwner } from "./store";
import { deckContent } from "./versions";

/** Child Hub T20/T22: one row per family in `jobs`, like the quality settings, so no migration. */
const RULES_TYPE = "child_hub.rules";
const HEARD_PERCENT = 90;

function rowId(familyId: string) {
  const h = createHash("sha256").update(`${familyId}:${RULES_TYPE}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function learningRules(familyId: string): Promise<LearningRules> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", RULES_TYPE).eq("id", rowId(familyId)).maybeSingle<{ payload: unknown }>();
  if (error) throw new Error("Не вдалося прочитати правила навчання.");
  return cleanRules(data?.payload);
}

export async function saveLearningRules(familyId: string, rules: LearningRules) {
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: rowId(familyId), type: RULES_TYPE, status: "done", payload: { ...cleanRules(rules), savedAt: new Date().toISOString() } }], "id");
  if (error) throw new Error("Не вдалося зберегти правила. Спробуй ще раз.");
}

async function lessonState(owner: HubOwner, wanted: { lesson: boolean; mission: boolean }) {
  const deck = await getDeck(owner.familyId, owner.deckId);
  if (!deck || !isChildPublication(deck)) return null;
  const [heard, left] = await Promise.all([
    wanted.lesson ? readProgress(owner, deckContent(deck.slides).contentVersion).then(({ current, earlier }) => {
      const states = [current, earlier].flatMap(stored => stored ? [stored.state] : []);
      // A lesson finished before it was published again stays finished.
      if (states.some(({ playback, segments }) => reachedCoverage(playback.covered, segments, HEARD_PERCENT))) return null;
      const state = states[0], total = state?.segments.reduce((sum, segment) => sum + segment.durationMs, 0) ?? 0;
      return state && total ? Math.floor(coveredMs(state.playback.covered, state.segments) * 100 / total) : 0;
    }) : null,
    wanted.mission ? deckQuestions(owner.familyId, deck).then(buildRound).then(async round =>
      round ? (await missionSlots(owner, round)).filter(slot => slot.status === "new" || slot.status === "skipped").length : 0) : 0,
  ]);
  return { deckId: owner.deckId, heard, left };
}

/**
 * What the parent's rules still ask for before a finished homework of this topic. A step that cannot be
 * done (no presentation, no questions, a failed read) is not asked for: the child never waits for an adult.
 */
export async function homeworkGate(familyId: string, appUserId: string, lesson: { subjectId: string; topicId: string }): Promise<HomeworkGate> {
  try {
    if (!hubEnabled()) return {};
    const active = activeRules(await learningRules(familyId), lesson.subjectId, schoolToday());
    const wanted = { lesson: active.includes("lesson"), mission: active.includes("mission") };
    const gate: HomeworkGate = HOMEWORK_HELP ? {
      ...(active.includes("explain") ? { explain: true } : {}), ...(active.includes("attempt") ? { attempt: true } : {}),
    } : {};
    if (!wanted.lesson && !wanted.mission) return gate;
    const decks = await listDecks(familyId, lesson.subjectId, lesson.topicId).catch(() => []);
    const states = (await Promise.all(decks.map(({ id }) => lessonState({ familyId, appUserId, deckId: id }, wanted).catch(() => null)))).flatMap(state => state ? [state] : []);
    // Several presentations of one topic: finishing any of them is enough.
    const next = [...states].sort((a, b) => (b.heard ?? 100) - (a.heard ?? 100))[0];
    const round = [...states].sort((a, b) => a.left - b.left)[0];
    return { ...gate,
      ...(wanted.lesson && next && next.heard !== null ? { lesson: { deckId: next.deckId, percent: next.heard } } : {}),
      ...(wanted.mission && round?.left ? { mission: { deckId: round.deckId, left: round.left } } : {}) };
  } catch (error) {
    console.error("learning rules unavailable", error instanceof Error ? error.message : "unknown");
    return {};
  }
}

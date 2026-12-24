import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { deckTargetSchema, missionStepInput, playbackInput } from "@/lib/lesson-hub/contracts";
import { hubStorage, quizRevision } from "./versions";

const slides = [{ narration: "Вступ" }, { narration: "Приклад" }];
const questions = [{ id: "q", displayMd: "Де?", narration: "", options: [{ id: "a", displayMd: "Тут" }], maxPoints: 1 }];
const scope = (family = "f", viewer = "v", deck = "d") => hubStorage(family, viewer, deck, slides, "k");
const current = scope();
const id = "1da64e60-9655-404a-a847-38bb3ad2aef1";
beforeEach(() => vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "secret"));
afterAll(() => vi.unstubAllEnvs());

it("separates accounts, families, presentations and ordered narration", () => {
  const keys = [scope(), scope("other"), scope("f", "other"), scope("f", "v", "other"),
    hubStorage("f", "v", "d", [...slides].reverse(), "k")];
  expect(new Set(keys.map(k => k.progressKey)).size).toBe(keys.length);
  expect(scope()).toEqual(keys[0]);
  expect(new Set(keys.slice(0, 4).map(k => k.draftKey)).size).toBe(4);
  expect(keys[4]!.draftKey).toBe(keys[0]!.draftKey);
});

it("starts the mission again when only the right answer was corrected, without revealing it or losing the place", () => {
  const [a, again, b] = [quizRevision(questions, () => "a"), quizRevision(questions, () => "a"), quizRevision(questions, () => "b")];
  expect(again).toBe(a);
  expect(b).not.toBe(a);
  expect(quizRevision([{ ...questions[0]!, options: [{ id: "a", displayMd: "Там" }] }], () => "a")).not.toBe(a);
  expect(hubStorage("f", "v", "d", slides, b).progressKey).toBe(hubStorage("f", "v", "d", slides, a).progressKey);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "other");
  expect(quizRevision(questions, () => "a")).not.toBe(a);
});

it("accepts identifiers and zero-based slides, never client-supplied context, rights or results", () => {
  const target = { kind: "deck", deckId: id, slide: 0 };
  expect(deckTargetSchema.safeParse(target).success).toBe(true);
  expect(deckTargetSchema.safeParse({ ...target, narration: "fake" }).success).toBe(false);
  const played = (over: object = {}) => ({ kind: "played", contentVersion: current.contentVersion, sessionId: id, stretches: [{ sequence: 1, slide: 0, fromMs: 0, toMs: 5, rate: 1, ...over }] });
  expect(playbackInput.safeParse(played()).success).toBe(true);
  for (const bad of [{ slide: -1 }, { fromMs: 9 }, { rate: 0 }, { covered: 5 }]) expect(playbackInput.safeParse(played(bad)).success).toBe(false);
  const answer = { requestId: id, deckId: id, quizRevision: "a".repeat(64), slotId: "s", questionId: id, action: "answer", optionId: "a" };
  expect(missionStepInput.safeParse(answer).success).toBe(true);
  for (const field of ["familyId", "childId", "lastTry", "correct", "points"]) {
    expect(missionStepInput.safeParse({ ...answer, [field]: true }).success).toBe(false);
  }
});

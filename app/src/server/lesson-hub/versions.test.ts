import { expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ rows: [] as object[], error: null as object | null }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ select: () => ({ in: () => ({ returns: async () => ({ data: f.rows, error: f.error }) }) }) }) }) }));
import { attemptInput, deckTargetSchema, playbackInput } from "@/lib/lesson-hub/contracts";
import { checkHubRevision } from "@/lib/lesson-hub/policy";
import { hubStorage, questionKeyRevision } from "./versions";

const slides = [{ narration: "Вступ" }, { narration: "Приклад" }];
const questions = [{ id: "q", displayMd: "Де?", narration: "", options: [{ id: "a", displayMd: "Тут" }], maxPoints: 1 }];
const scope = (family = "f", viewer = "v", deck = "d") => hubStorage(family, viewer, deck, slides, questions, "k");
const current = { ...scope(), revision: 3 };
const id = "1da64e60-9655-404a-a847-38bb3ad2aef1";
const request = { requestId: id, deckId: id, expectedRevision: 3, contentVersion: current.contentVersion };

it("separates accounts, families, presentations and ordered narration", () => {
  const keys = [scope(), scope("other"), scope("f", "other"), scope("f", "v", "other"),
    hubStorage("f", "v", "d", [...slides].reverse(), questions, "k")];
  expect(new Set(keys.map(k => k.progressKey)).size).toBe(keys.length);
  expect(scope()).toEqual(keys[0]);
});

it("keeps playback when only the answers change and rejects stale attempts", () => {
  const next = hubStorage("f", "v", "d", slides, [{ ...questions[0]!, options: [{ id: "a", displayMd: "Там" }] }], "k");
  expect(next.progressKey).toBe(current.progressKey);
  expect(checkHubRevision(current, request)).toBe("ok");
  expect(checkHubRevision(current, { ...request, quizRevision: next.quizRevision })).toBe("questions_changed");
  expect(checkHubRevision(current, { ...request, expectedRevision: 2 })).toBe("revision_conflict");
  expect(checkHubRevision(current, { ...request, contentVersion: "old" })).toBe("content_changed");
});

it("starts the mission again when only the right answer was corrected, without revealing it", async () => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "secret");
  const revision = async (correct: string) => { f.rows = [{ question_id: "q", correct_option_id: correct }]; return (await questionKeyRevision(questions))!; };
  const [a, again, b] = [await revision("a"), await revision("a"), await revision("b")];
  expect(again).toBe(a);
  const [one, two] = [a, b].map(keys => hubStorage("f", "v", "d", slides, questions, keys));
  expect(two!.quizRevision).not.toBe(one!.quizRevision);
  expect(two!.progressKey).toBe(one!.progressKey);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "other");
  expect(await revision("a")).not.toBe(a);
  f.error = {};
  expect(await questionKeyRevision(questions)).toBeNull();
  expect(await questionKeyRevision([])).toBe("");
  vi.unstubAllEnvs();
});

it("accepts identifiers and zero-based slides, never client-supplied context, rights or results", () => {
  const target = { kind: "deck", deckId: id, slide: 0 };
  expect(deckTargetSchema.safeParse(target).success).toBe(true);
  expect(deckTargetSchema.safeParse({ ...target, narration: "fake" }).success).toBe(false);
  const played = (over: object = {}) => ({ kind: "played", contentVersion: current.contentVersion, sessionId: id, stretches: [{ sequence: 1, slide: 0, fromMs: 0, toMs: 5, rate: 1, ...over }] });
  expect(playbackInput.safeParse(played()).success).toBe(true);
  for (const bad of [{ slide: -1 }, { fromMs: 9 }, { rate: 0 }, { covered: 5 }]) expect(playbackInput.safeParse(played(bad)).success).toBe(false);
  const answer = { ...request, quizRevision: current.quizRevision, questionId: id, optionId: "a" };
  expect(attemptInput.safeParse(answer).success).toBe(true);
  for (const field of ["familyId", "childId", "lastTry", "correct", "points"]) {
    expect(attemptInput.safeParse({ ...answer, [field]: true }).success).toBe(false);
  }
});

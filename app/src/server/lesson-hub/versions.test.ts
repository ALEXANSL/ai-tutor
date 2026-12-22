import { expect, it } from "vitest";
import { attemptInput, deckTargetSchema, positionInput } from "@/lib/lesson-hub/contracts";
import { checkHubRevision } from "@/lib/lesson-hub/policy";
import { hubStorage } from "./versions";

const slides = [{ narration: "Вступ" }, { narration: "Приклад" }];
const questions = [{ id: "q", displayMd: "Де?", narration: "", options: [{ id: "a", displayMd: "Тут" }], maxPoints: 1 }];
const scope = (family = "f", viewer = "v", deck = "d") => hubStorage(family, viewer, deck, slides, questions);
const current = { ...scope(), revision: 3 };
const id = "1da64e60-9655-404a-a847-38bb3ad2aef1";
const request = { requestId: id, deckId: id, expectedRevision: 3, contentVersion: current.contentVersion };

it("separates accounts, families, presentations and ordered narration", () => {
  const keys = [scope(), scope("other"), scope("f", "other"), scope("f", "v", "other"),
    hubStorage("f", "v", "d", [...slides].reverse(), questions)];
  expect(new Set(keys.map(k => k.progressKey)).size).toBe(keys.length);
  expect(scope()).toEqual(keys[0]);
});

it("keeps playback when only the answers change and rejects stale attempts", () => {
  const next = hubStorage("f", "v", "d", slides, [{ ...questions[0]!, options: [{ id: "a", displayMd: "Там" }] }]);
  expect(next.progressKey).toBe(current.progressKey);
  expect(checkHubRevision(current, request)).toBe("ok");
  expect(checkHubRevision(current, { ...request, quizRevision: next.quizRevision })).toBe("questions_changed");
  expect(checkHubRevision(current, { ...request, expectedRevision: 2 })).toBe("revision_conflict");
  expect(checkHubRevision(current, { ...request, contentVersion: "old" })).toBe("content_changed");
});

it("accepts identifiers and zero-based slides, never client-supplied context, rights or results", () => {
  const target = { kind: "deck", deckId: id, slide: 0 };
  expect(deckTargetSchema.safeParse(target).success).toBe(true);
  expect(deckTargetSchema.safeParse({ ...target, narration: "fake" }).success).toBe(false);
  expect(positionInput.safeParse({ ...request, slide: 0 }).success).toBe(true);
  expect(positionInput.safeParse({ ...request, slide: -1 }).success).toBe(false);
  const answer = { ...request, quizRevision: current.quizRevision, questionId: id, optionId: "a" };
  expect(attemptInput.safeParse(answer).success).toBe(true);
  for (const field of ["familyId", "childId", "lastTry", "correct", "points"]) {
    expect(attemptInput.safeParse({ ...answer, [field]: true }).success).toBe(false);
  }
});

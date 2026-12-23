import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ rows: [] as object[], error: null as object | null, questions: vi.fn() }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ select: () => ({ in: () => ({ returns: async () => ({ data: f.rows, error: f.error }) }) }) }) }) }));
vi.mock("./load", () => ({ deckQuestions: f.questions }));
import type { NarratedDeck } from "@/lib/narrated-deck";
import { buildRound, currentRound } from "./practice";

const question = (id: string) => ({ id, displayMd: id, narration: "", maxPoints: 1, options: [{ id: "a", displayMd: "A" }, { id: "b", displayMd: "B" }] });
const key = (question_id: string, correct_option_id = "a") => ({ question_id, correct_option_id, explanation_md: "Бо так.", hint: null });
const deck = {} as NarratedDeck;
beforeEach(() => { vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "secret"); f.error = null; f.rows = [key("q1"), key("q2")]; f.questions.mockReset().mockResolvedValue([question("q1"), question("q2")]); });

it("leaves out a question that cannot be graded and offers no empty round (Q12)", async () => {
  f.rows = [key("q1"), key("q2", "gone")];
  expect((await buildRound([question("q1"), question("q2"), question("q3")]))!.slots.map(s => s.slotId)).toEqual(["q1"]);
  f.rows = [];
  expect(await buildRound([question("q1")])).toBeNull();
  expect(await buildRound([])).toBeNull();
  f.error = { code: "x" };
  await expect(buildRound([question("q1")])).rejects.toThrow("keys");
});

it("grades only the version on the page, and forgets a failed read", async () => {
  const { quizRevision } = (await buildRound([question("q1"), question("q2")]))!;
  f.questions.mockRejectedValueOnce(new Error("db"));
  await expect(currentRound("f", "d", deck, quizRevision)).rejects.toThrow("db");
  expect((await currentRound("f", "d", deck, quizRevision))?.slots).toHaveLength(2);
  await currentRound("f", "d", deck, quizRevision);
  expect(f.questions).toHaveBeenCalledTimes(2);
  expect(await currentRound("f", "d", deck, "0".repeat(64))).toBeNull();
  await currentRound("other", "d", deck, quizRevision);
  expect(f.questions).toHaveBeenCalledTimes(4);
});

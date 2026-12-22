import { beforeEach, expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";
const f = vi.hoisted(() => ({ row: vi.fn(), enqueue: vi.fn(), kick: vi.fn(), update: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const chain = { eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: f.row };
  return { select: () => chain };
} }));
vi.mock("@/server/jobs/runner", () => ({ enqueueJob: f.enqueue }));
vi.mock("./kick", () => ({ kickDeck: f.kick }));
vi.mock("./store", () => ({ WORK_TYPE: "presentation.prepare", updateDeck: f.update }));
import { reconcileDeck } from "./recovery";
const draft: NarratedDeck = { title: "Урок", driveId: "d", subjectId: "s", slides: [{ notes: "", narration: "збережено", ready: false }], state: "processing", published: false, revision: 2, error: "" };
beforeEach(() => {
  vi.clearAllMocks();
  f.update.mockImplementation((_f, _id, deck, patch) => ({ ...deck, ...patch }));
});
it.each([["queued", -1000], ["queued", 60000], ["running", -1000], ["running", 60000]])("respects %s job eligibility at offset %i", async (status, offset) => {
  const at = new Date(Date.now() + Number(offset)).toISOString();
  f.row.mockResolvedValue({ data: { status, run_after: at, locked_until: at }, error: null });
  await reconcileDeck("family", "deck", draft);
  expect(f.kick).toHaveBeenCalledTimes(1); expect(f.enqueue).not.toHaveBeenCalled();
});
it("automatically resumes the legacy storage failure once without wiping the script", async () => {
  const failure = { ...draft, state: "error" as const, error: "Не вдалося перевірити збережений аудіофрагмент." };
  f.row.mockResolvedValue({ data: { status: "queued", run_after: new Date(0).toISOString() } });
  const resumed = await reconcileDeck("family", "deck", failure);
  expect(resumed.slides).toEqual(failure.slides); expect(resumed.state).toBe("processing");
  await reconcileDeck("family", "deck", { ...failure, retryPolicyVersion: 1 });
  expect(f.enqueue).toHaveBeenCalledTimes(1);
});
it("queues a server video once for a finished deck that has none (ADR-049)", async () => {
  const ready = { ...draft, state: "ready" as const, slides: [{ notes: "", narration: "т", ready: true }] };
  const next = await reconcileDeck("family", "deck", ready);
  expect(next.video).toEqual({ state: "pending" });
  expect(f.enqueue).toHaveBeenCalledTimes(1); expect(f.kick).toHaveBeenCalledTimes(1);
  vi.clearAllMocks();
  await reconcileDeck("family", "deck", { ...ready, video: { state: "ready" } });
  await reconcileDeck("family", "deck", { ...ready, video: { state: "error", error: "x" } });
  expect(f.enqueue).not.toHaveBeenCalled(); expect(f.update).not.toHaveBeenCalled();
});

it("adopts a saved layout failure and never restarts unchecked or newly rejected slides", async () => {
  const saved = { ...draft, state: "error" as const, error: "Слайд 48: текстове поле завелике. Скороти фрагмент «3. Слайд-тренування».", retryPolicyVersion: 1,
    generated: { href: "/lesson", wishes: "", plan: { slides: [{ heading: "Кроки", takeaway: "", caption: "", photoQuery: "", narration: "Готово", visualType: "diagram" as const, visual: { kind: "diagram" as const } }] } } };
  const next = await reconcileDeck("family", "deck", saved);
  expect(next).toMatchObject({ slides: saved.slides, generated: saved.generated, state: "processing", error: "" });
  expect(f.enqueue).toHaveBeenCalledOnce();
  expect(f.kick).toHaveBeenCalledOnce();
  expect(f.row).not.toHaveBeenCalled();

  const unchecked = { ...saved, generated: { ...saved.generated, plan: { slides: [{ ...saved.generated.plan.slides[0]!, visual: { kind: "ai" as const } }] } } };
  expect(await reconcileDeck("family", "deck", unchecked)).toBe(unchecked);
  const rejected = { ...saved, error: "Слайд 48: інша помилка." };
  expect(await reconcileDeck("family", "deck", rejected)).toBe(rejected);
  expect(f.enqueue).toHaveBeenCalledOnce();
  // 2026-12-14: the layout no longer stops a deck, so its old stop resumes by itself.
  const fitted = { ...saved, error: "Слайд 11: після адаптації макета не вміщується фрагмент «Тихий океан»." };
  expect(await reconcileDeck("family", "deck", fitted)).toMatchObject({ state: "processing", error: "" });
  expect(f.enqueue).toHaveBeenCalledTimes(2);
});

it("wakes a finished deck's waiting Short and re-delivers a queued one without a new job (D-246)", async () => {
  const ready = { ...draft, state: "ready" as const, video: { state: "ready" as const }, youtube: { state: "ready" as const },
    short: { state: "ready", youtube: { state: "pending" } } } as unknown as NarratedDeck;
  f.row.mockResolvedValue({ data: { status: "done" }, error: null });
  await reconcileDeck("family", "deck", ready);
  expect(f.enqueue).toHaveBeenCalledOnce(); expect(f.kick).toHaveBeenCalledOnce();
  vi.clearAllMocks();
  f.row.mockResolvedValue({ data: { status: "queued" }, error: null });
  await reconcileDeck("family", "deck", ready);
  expect(f.enqueue).not.toHaveBeenCalled(); expect(f.kick).toHaveBeenCalledOnce();
  vi.clearAllMocks();
  await reconcileDeck("family", "deck", { ...ready, short: { state: "ready", youtube: { state: "ready" } } } as unknown as NarratedDeck);
  expect(f.enqueue).not.toHaveBeenCalled(); expect(f.kick).not.toHaveBeenCalled();
});

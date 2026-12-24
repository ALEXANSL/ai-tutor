import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const loadSession = vi.hoisted(() => vi.fn());
vi.mock("@/server/brainstorm/service", () => ({ loadSession }));
import { addDecision, answerPlan, correctDecision, forgetDecision, forgetStatement, newSession, withdrawDecision, type BrainstormSession, type DevPlan } from "@/lib/brainstorm";
import { MAX_CASE_ROOMS } from "./case";
import { roomMemory } from "./room-memory";

// Synthetic discussions only.
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const room = (n: number, changes: Partial<BrainstormSession> = {}): BrainstormSession => ({
  ...newSession(uuid(n), `Питання ${n}`, 3, `2026-12-0${(n % 9) + 1}T10:00:00Z`), state: "finished", round: 3, title: `Тема ${n}`,
  messages: [
    { round: 3, speaker: "claude", text: "Репліка", at: `2026-12-0${(n % 9) + 1}T11:00:00Z` },
    { round: 3, speaker: "alex", text: "Мій коментар", at: `2026-12-0${(n % 9) + 1}T12:00:00Z` },
  ],
  summary: { verdict: `Висновок ${n}`, agreed: [`Згода ${n}`], disagreements: [`Розбіжність ${n}`], nextSteps: [`Крок ${n}`], model: "test", costUsd: 0 },
  ...changes,
});
const after = (n: number) => ({ basedOn: { id: uuid(n), title: `Тема ${n}`, verdict: `Висновок ${n}` } });
const store = new Map<string, BrainstormSession>();
const put = (familyId: string, ...rooms: BrainstormSession[]) => rooms.forEach(r => store.set(`${familyId}/${r.id}`, r));
beforeEach(() => {
  store.clear();
  loadSession.mockReset().mockImplementation(async (familyId: string, id: string) => store.get(`${familyId}/${id}`) ?? null);
});

it("shows the AIs' conclusion as advice, never as an owner decision or an approval request", async () => {
  const { memory, sources } = await roomMemory("family", room(1));
  expect(memory.approvals).toEqual([]);
  expect(memory.items.map(i => [i.kind, i.author, i.text])).toEqual([
    ["proposal", "agent", "Висновок 1"], ["proposal", "agent", "Згода 1"], ["proposal", "agent", "Крок 1"], ["question", "agent", "Розбіжність 1"],
  ]);
  expect(new Set(memory.items.map(i => i.at))).toEqual(new Set(["2026-12-02T11:00:00Z"]));
  expect(sources).toEqual([{ roomId: uuid(1), label: "Тема 1", state: "current", href: `/parent/brainstorm/${uuid(1)}` }]);
});

it("keeps the parent's question open until there is a conclusion", async () => {
  const { memory } = await roomMemory("family", room(1, { summary: undefined, round: 0, messages: [] }));
  expect(memory.items).toMatchObject([{ kind: "question", author: "owner", text: "Питання 1", sourceVersion: 1 }]);
});

it("joins three linked discussions into one case, newest first, and leaves a similar one out", async () => {
  put("family", room(1), room(2, after(1)), room(4));
  const { memory, sources } = await roomMemory("family", room(3, after(2)));
  expect(sources.map(s => s.label)).toEqual(["Тема 3", "Тема 2", "Тема 1"]);
  expect(memory.items.filter(i => i.text.startsWith("Висновок")).map(i => i.text)).toEqual(["Висновок 3", "Висновок 2", "Висновок 1"]);
  expect(JSON.stringify(memory)).not.toContain("Висновок 4");
});

it("reads another family's discussion as unavailable, without any of its content", async () => {
  put("other", room(1, { title: "Чужа назва" }));
  const { memory, sources } = await roomMemory("family", room(2, after(1)));
  expect(sources[1]).toEqual({ roomId: uuid(1), label: "Тема 1", state: "unavailable" });
  expect(memory.items.every(i => i.roomId === uuid(2))).toBe(true);
  expect(loadSession.mock.calls.every(([familyId]) => familyId === "family")).toBe(true);
});

it("keeps readable records when an earlier discussion fails to load", async () => {
  loadSession.mockRejectedValue(new Error("db"));
  const { memory, sources } = await roomMemory("family", room(2, after(1)));
  expect(memory.items).toHaveLength(4);
  expect(sources.map(s => s.state)).toEqual(["current", "unavailable"]);
});

it("stops on a loop and reports a chain that is too long", async () => {
  put("family", room(1, after(2)), room(2, after(1)));
  expect((await roomMemory("family", store.get(`family/${uuid(1)}`)!)).sources.map(s => s.state)).toEqual(["current", "current"]);
  const chain = Array.from({ length: MAX_CASE_ROOMS + 2 }, (_, i) => room(i + 1, i ? after(i) : {}));
  put("family", ...chain);
  const { sources } = await roomMemory("family", chain.at(-1)!);
  expect(sources).toHaveLength(MAX_CASE_ROOMS + 1);
  expect(sources.at(-1)!.state).toBe("unavailable");
});

it("shows the parent's decision instead of the advice he accepted, until he cancels it", async () => {
  const id = uuid(99);
  const decided = addDecision(room(1), { id, text: " Висновок 1 ", from: `${uuid(1)}-1-verdict-01` }, "2026-12-20T10:00:00Z");
  const { memory } = await roomMemory("family", decided);
  expect(memory.items[0]).toMatchObject({ kind: "decision", author: "owner", text: "Висновок 1", itemId: `${uuid(1)}-decision-${id}` });
  expect(memory.items.filter(i => i.text === "Висновок 1")).toHaveLength(1);
  const cancelled = await roomMemory("family", withdrawDecision(decided, id, "2026-12-21T10:00:00Z"));
  expect(cancelled.memory.items.filter(i => i.text === "Висновок 1").map(i => i.kind)).toEqual(["proposal"]);
  expect(cancelled.memory.unavailable).toBe(0);
});
it("keeps a decision from an earlier discussion in the continued case", async () => {
  put("family", addDecision(room(1), { id: uuid(99), text: "Без реклами" }, "2026-12-20T10:00:00Z"));
  const { memory } = await roomMemory("family", room(2, after(1)));
  expect(memory.items.find(i => i.kind === "decision")).toMatchObject({ text: "Без реклами", roomId: uuid(1) });
});

const plan = (createdAt: string, goal: string): DevPlan => ({
  goal, tasks: [{ id: "T1", title: "Перша задача", owner: "codex", why: "", area: [], dependsOn: [], acceptance: [] }],
  needsAlex: ["Вибрати назву"], notes: "Поділили за файлами", drafter: "a", reviewer: "b", costUsd: 0, createdAt,
});
const first = "2026-12-20T10:00:00.000Z", second = "2026-12-21T10:00:00.000Z";

it("asks for approval of the development plan until the parent answers that version", async () => {
  const waiting = room(1, { devPlan: plan(first, "Мета один") });
  const { memory } = await roomMemory("family", waiting);
  expect(memory.approvals).toMatchObject([{ kind: "approval", approval: "pending", author: "agent", fragmentId: `plan-${Date.parse(first)}`, at: first }]);
  for (const part of ["Мета один", "Перша задача (Codex)", "Вибрати назву", "Поділили за файлами"]) expect(memory.approvals[0]!.text).toContain(part);
  const answered = answerPlan(waiting, { plan: first, seen: "pending", status: "approved" }, "2026-12-20T11:00:00.000Z");
  const after = (await roomMemory("family", answered)).memory;
  expect(after.approvals).toMatchObject([{ approval: "approved", author: "owner", at: "2026-12-20T11:00:00.000Z" }]);
  expect(after.unavailable).toBe(0);
});
it("submits a remade plan again and keeps the remark to the earlier one", async () => {
  const returned = answerPlan(room(1, { devPlan: plan(first, "Мета один") }), { plan: first, seen: "pending", status: "returned", remark: "Менше задач" }, "2026-12-20T11:00:00.000Z");
  expect((await roomMemory("family", returned)).memory.approvals[0]!.text).toContain("Твоє зауваження: Менше задач");
  const { memory } = await roomMemory("family", { ...returned, devPlan: plan(second, "Мета два") });
  expect(memory.approvals.map(a => [a.approval, a.fragmentId])).toEqual([["pending", `plan-${Date.parse(second)}`], ["returned", `earlier-plan-${Date.parse(first)}`]]);
  expect(memory.approvals[0]!.text).toContain("Твоє зауваження до попередньої версії: Менше задач");
  expect(memory.approvals[1]!.text).toContain("Мета один");
});
it("shows the corrected wording as a new version and nothing of what was forgotten", async () => {
  const accepted = addDecision(room(1), { id: uuid(99), text: "Висновок 1", from: `${uuid(1)}-1-verdict-01` }, "2026-12-20T10:00:00Z");
  const corrected = correctDecision(accepted, uuid(99), "Моє формулювання", 1, "2026-12-21T10:00:00Z");
  const shown = (await roomMemory("family", corrected)).memory;
  expect(shown.items[0]).toMatchObject({ text: "Моє формулювання", revision: 2 });
  expect(shown.items.some(i => i.text === "Висновок 1")).toBe(false);
  const { memory } = await roomMemory("family", forgetStatement(forgetDecision(corrected, uuid(99)), "Розбіжність 1"));
  expect(memory.items.map(i => i.text)).toEqual(["Згода 1", "Крок 1"]);
  expect(memory.unavailable).toBe(0);
});

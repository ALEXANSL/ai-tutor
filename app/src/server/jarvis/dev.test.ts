import { beforeEach, expect, it, vi } from "vitest";
import type { DevOrder } from "@/lib/jarvis-dev";

const m = vi.hoisted(() => ({
  rows: new Map<string, { type: string; payload: Record<string, unknown> }>(), send: vi.fn(), mark: vi.fn(), repoPr: vi.fn(), merge: vi.fn(), evidence: vi.fn(), room: vi.fn(), handoffs: vi.fn(), on: { claude: true, gemini: false, codex: false },
}));
vi.mock("server-only", () => ({}));
vi.mock("./dev-agents", () => ({ connected: () => m.on, send: m.send, julesResult: vi.fn() }));
vi.mock("./handoff", () => ({ handoffId: (...a: string[]) => a.join("-"), handoffs: m.handoffs, stableId: (...a: unknown[]) => a.join("-") }));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: async () => ["Марічка"] }));
vi.mock("@/server/brainstorm/pr-review", () => ({ prByMark: m.mark, repoPr: m.repoPr, mergePr: m.merge, planEvidence: m.evidence }));
vi.mock("@/server/brainstorm/service", () => ({ loadSession: m.room }));

/** Just enough of the table: equality filters, unique ids, compare-and-set on the revision. */
function table(all = false) {
  const query = (rows: () => { id: string; type: string; payload: Record<string, unknown> }[], write?: Record<string, unknown>) => {
    const tests: ((r: { id: string; type: string; payload: Record<string, unknown> }) => boolean)[] = [];
    const run = () => { const hit = rows().filter(r => tests.every(t => t(r))); if (write) for (const r of hit) m.rows.set(r.id, { type: r.type, payload: write }); return hit.map(r => ({ id: r.id, family_id: "f", payload: write ?? structuredClone(r.payload) })); };
    const field = (r: { id: string; type: string; payload: Record<string, unknown> }, c: string) => c === "id" ? r.id : c === "type" ? r.type : String(r.payload[c.split("->>")[1]!]);
    const q: Record<string, unknown> = {};
    Object.assign(q, {
      eq: (c: string, v: string) => { tests.push(r => field(r, c) === v); return q; }, in: (c: string, v: string[]) => { tests.push(r => v.includes(field(r, c))); return q; },
      gte: () => q, not: () => q, order: () => q, limit: () => q, select: () => q,
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }), returns: async () => ({ data: run(), error: null }), then: (ok: (v: unknown) => void) => ok({ data: run(), error: null }),
    });
    return q;
  };
  const rows = () => [...m.rows].map(([id, r]) => ({ id, ...r }));
  return {
    select: () => query(rows), update: (_: string, v: { payload: Record<string, unknown> }) => query(rows, v.payload),
    insert: async (_: string, r: { id: string; type: string; payload: Record<string, unknown> }) => m.rows.has(r.id) ? { error: { code: "23505" } } : (m.rows.set(r.id, { type: r.type, payload: r.payload }), { error: null }),
    ...(all ? { from: () => ({ select: () => query(rows) }) } : {}),
  };
}
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => table() }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => table(true) }));
import { AUTO_PER_DAY, closeOrder, createOrder, releaseOrder, remarkOrder, saveAuto, startOrder, superviseDev } from "./dev";

const id = "00000000-0000-4000-8000-0000000000aa";
const make = (agent: "claude" | "codex" = "claude", text = "Додай фільтр на сторінку курсів") => createOrder("f", { id, agent, text });
const saved = () => m.rows.get(id)!.payload as unknown as DevOrder;
const pr = (over = {}) => ({ number: 9, url: "https://github.com/ALEXANSL/ai-tutor/pull/9", sha: "aaa", state: "open", draft: false, checks: "pass", ...over });
beforeEach(() => { vi.resetAllMocks(); m.rows.clear(); m.on = { claude: true, gemini: false, codex: false }; m.send.mockResolvedValue({ result: "sent", url: "https://claude.ai/code/s" }); m.mark.mockResolvedValue(null); });

it("starts an order once, however many taps and devices", async () => {
  await make(); await make();
  await Promise.allSettled([startOrder("f", id), startOrder("f", id)]);
  await startOrder("f", id);
  expect(m.send).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({ state: "sent", runs: [{ by: "parent", url: "https://claude.ai/code/s" }] });
});

it("hides the child's name", async () => {
  await make("claude", "Привітай Марічку на екрані");
  await startOrder("f", id);
  expect(JSON.stringify(m.send.mock.calls)).not.toMatch(/Маріч/u);
});

it("repeats an uncertain start only when the parent has looked", async () => {
  m.send.mockResolvedValueOnce({ result: "unsure" });
  await make(); await startOrder("f", id);
  expect(saved().state).toBe("unsure");
  await startOrder("f", id); await superviseDev();
  expect(m.send).toHaveBeenCalledTimes(1);
  await startOrder("f", id, true);
  expect(m.send).toHaveBeenCalledTimes(2);
});

it("reminds Claude only after half an hour of silence and keeps the remark", async () => {
  await make(); await startOrder("f", id); await startOrder("f", id);
  expect(m.send).toHaveBeenCalledTimes(1);
  m.rows.set(id, { type: "jarvis.dev", payload: { ...saved(), runs: [{ ...saved().runs[0]!, at: new Date(Date.now() - 31 * 60_000).toISOString(), remark: "Кнопка замала" }] } as unknown as Record<string, unknown> });
  await startOrder("f", id);
  expect(m.send).toHaveBeenCalledTimes(2);
  expect(saved()).toMatchObject({ state: "sent", runs: [{}, { remark: "Кнопка замала" }] });
});

it("releases only a commit whose checks have passed", async () => {
  await make(); await startOrder("f", id);
  m.mark.mockResolvedValue(pr({ checks: "fail" }));
  await expect(releaseOrder("f", id)).rejects.toThrow("перевірки не пройдено");
  m.mark.mockResolvedValue(pr({ draft: true }));
  await expect(releaseOrder("f", id)).rejects.toThrow();
  expect(m.merge).not.toHaveBeenCalled();
  m.mark.mockResolvedValue(pr({ sha: "bbb" }));
  expect((await releaseOrder("f", id)).state).toBe("merged");
  expect(m.merge).toHaveBeenCalledWith(9, "bbb");
});

it("after a remark waits for a new commit instead of showing the old result", async () => {
  await make(); await startOrder("f", id);
  m.mark.mockResolvedValue(pr());
  await superviseDev();
  expect(saved().state).toBe("pr");
  await remarkOrder("f", id, "Кнопка замала");
  expect(m.send.mock.calls.at(-1)![3]).toContain("Кнопка замала");
  await superviseDev();
  expect(saved().state).toBe("sent");
  m.mark.mockResolvedValue(pr({ sha: "bbb" }));
  await superviseDev();
  expect(saved()).toMatchObject({ state: "pr", pr: { sha: "bbb" } });
});

it("by itself neither starts nor releases anything until it is switched on", async () => {
  await make(); await startOrder("f", id);
  m.mark.mockResolvedValue(pr());
  await superviseDev(); await superviseDev();
  expect(m.merge).not.toHaveBeenCalled();
  await saveAuto("f", true); await superviseDev();
  expect(m.merge).toHaveBeenCalledTimes(1);
  await saveAuto("f", false);
  m.rows.set("room", { type: "brainstorm.session", payload: {} });
  m.room.mockResolvedValue({ id: "room" }); m.handoffs.mockResolvedValue({ current: [], earlier: [] });
  await superviseDev();
  expect(m.room).not.toHaveBeenCalled();
});

it("switched on, takes plan tasks up to the daily limit and never one twice", async () => {
  await saveAuto("f", true);
  m.rows.set("room", { type: "brainstorm.session", payload: {} });
  m.room.mockResolvedValue({ id: "room" }); m.evidence.mockResolvedValue([]);
  m.handoffs.mockResolvedValue({ current: Array.from({ length: 5 }, (_, i) => ({ plan: "p", task: `T${i + 1}`, title: "Крок", version: 2, phase: "delivered", pack: "текст" })), earlier: [] });
  await superviseDev(); await superviseDev();
  expect(m.send).toHaveBeenCalledTimes(AUTO_PER_DAY);
});

it("does not release a plan task without the approval of all three AIs", async () => {
  await make(); await startOrder("f", id);
  m.rows.set(id, { type: "jarvis.dev", payload: { ...saved(), plan: { room: "room", task: "T1" } } as unknown as Record<string, unknown> });
  await saveAuto("f", true);
  m.evidence.mockResolvedValue([{ number: 9, taskId: "T1", committedAt: "2099-01-01T00:00:00Z" }]);
  m.repoPr.mockResolvedValue(pr()); m.handoffs.mockResolvedValue({ current: [], earlier: [] });
  const review = { pr: 9, sha: "aaa", state: "done", verdict: "approve", missed: ["gemini"] };
  m.room.mockResolvedValue({ id: "room", prReviews: [review] });
  await superviseDev();
  expect(m.merge).not.toHaveBeenCalled();
  m.room.mockResolvedValue({ id: "room", prReviews: [{ ...review, missed: [] }] });
  await superviseDev();
  expect(m.merge).toHaveBeenCalledTimes(1);
});

it("a closed order is left alone", async () => {
  await make(); await startOrder("f", id); await closeOrder("f", id);
  m.mark.mockResolvedValue(pr());
  await superviseDev();
  expect(saved().state).toBe("closed");
});

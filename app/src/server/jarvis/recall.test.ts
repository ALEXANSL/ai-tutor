import { beforeEach, expect, it, vi } from "vitest";

const { rows, scope, timezone } = vi.hoisted(() => ({ rows: vi.fn(), scope: vi.fn(), timezone: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: scope, getFamilyTimezone: timezone }));
import { rememberFor } from "./recall";

beforeEach(() => {
  vi.resetAllMocks();
  const query = { select: vi.fn(), eq: vi.fn(), not: vi.fn(), order: vi.fn(), limit: vi.fn(), returns: rows };
  for (const key of ["select", "eq", "not", "order", "limit"] as const) query[key].mockReturnValue(query);
  scope.mockReturnValue(query);
  timezone.mockResolvedValue("UTC");
});

const fixture = (id: string, extra: Record<string, unknown>) => ({
  id, created_at: "2026-12-20", updated: "2026-12-20", question: "Гори", title: "Гори", state: "finished",
  archived: false, based: null, private: false, summary: null, messages: [], decisions: [], forgotten: [], ...extra,
});

it("queries shared memory by family and excludes private, withdrawn and forgotten records", async () => {
  rows.mockResolvedValue({ error: null, data: [
    fixture("private", { private: true, decisions: [{ id: "1", text: "Таємне рішення про гори", at: "2026-12-20" }] }),
    fixture("public", { decisions: [{ id: "2", text: "Гори за картою", at: "2026-12-20" }, { id: "3", text: "Скасоване рішення про гори", at: "2026-12-19", withdrawnAt: "2026-12-20" }],
      summary: { verdict: "Забутий висновок", agreed: ["Забута домовленість про гори"] }, forgotten: ["Забутий висновок", "Забута домовленість про гори"] }),
  ] });
  const found = await rememberFor("demo-family", "Що ми вирішили про гори?");
  expect(found.map(f => f.text)).toEqual(["Гори за картою"]);
  expect(scope).toHaveBeenCalledWith("demo-family");
  const query = scope.mock.results[0]!.value;
  expect(query.not).toHaveBeenCalledWith("payload", "cs", JSON.stringify({ private: true }));
});

it("does not return a forgotten verdict for a dated discussion lookup", async () => {
  rows.mockResolvedValue({ error: null, data: [fixture("public", { summary: { verdict: "Забутий висновок" }, forgotten: ["Забутий висновок"] })] });
  expect((await rememberFor("demo-family", "Що ми обговорювали 20 грудня 2026?")).map(f => f.text)).toEqual(["Гори"]);
});

import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ family: vi.fn(), remove: vi.fn(), eq: vi.fn(), ids: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: f.family }));
import { PLAN_NOTE, removePlanNotes } from "./plan-notes";

const notes = [{ id: "a", text: "first" }, { id: "b", text: "second" }];
beforeEach(() => {
  vi.resetAllMocks();
  f.family.mockReturnValue({ delete: f.remove });
  f.remove.mockReturnValue({ eq: f.eq });
  f.eq.mockReturnValue({ in: f.ids });
  f.ids.mockResolvedValue({ error: null });
});
it("deletes only the selected note IDs in the requested family and type", async () => {
  expect(await removePlanNotes("family-a", notes)).toBe(true);
  expect(f.family).toHaveBeenCalledWith("family-a");
  expect(f.remove).toHaveBeenCalledWith("jobs");
  expect(f.eq).toHaveBeenCalledWith("type", PLAN_NOTE);
  expect(f.ids).toHaveBeenCalledWith("id", ["a", "b"]);
});
it("returns failure for a database error result or a transport error", async () => {
  f.ids.mockResolvedValueOnce({ error: { code: "synthetic-failure" } }).mockRejectedValueOnce(new Error("synthetic transport failure"));
  expect(await removePlanNotes("family-a", notes)).toBe(false);
  expect(await removePlanNotes("family-a", notes)).toBe(false);
});
it("does not touch the database for an empty batch", async () => {
  expect(await removePlanNotes("family-a", [])).toBe(true);
  expect(f.family).not.toHaveBeenCalled();
});

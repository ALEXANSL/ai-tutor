import { beforeEach, expect, it, vi } from "vitest";
import { displayName } from "@/lib/jarvis-name";
import { saveJarvisName } from "./jarvis-name";

const m = vi.hoisted(() => ({ guard: vi.fn(), write: vi.fn(), refresh: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/jarvis/name", () => ({ writeName: m.write }));
vi.mock("next/cache", () => ({ revalidatePath: m.refresh }));

const initial = { ok: false, message: "" };
function submit(name: string, intent = "save") {
  const form = new FormData();
  form.set("name", name);
  form.set("intent", intent);
  form.set("familyId", "another-family");
  return saveJarvisName(initial, form);
}

beforeEach(() => {
  vi.resetAllMocks();
  m.guard.mockResolvedValue({ familyId: "parent-family" });
});

it("accepts Ukrainian names, rejects invisible control characters and markup", () => {
  expect(displayName("  Мар’яна   Рей ")).toBe("Мар’яна Рей");
  for (const bad of ["", " ", "a\u202eb", "a\nb", "a".repeat(33), "<b>", null]) {
    expect(displayName(bad)).toBeNull();
  }
});

it("uses the authenticated family and refreshes the shell", async () => {
  expect((await submit("  Зоря  ")).ok).toBe(true);
  expect(m.write).toHaveBeenCalledWith("parent-family", "Зоря");
  expect(m.refresh).toHaveBeenCalledWith("/parent", "layout");
});

it("only resets on explicit request", async () => {
  expect((await submit("")).ok).toBe(false);
  expect(m.write).not.toHaveBeenCalled();
  expect((await submit("", "reset")).ok).toBe(true);
  expect(m.write).toHaveBeenCalledWith("parent-family", null);
});

it("does not save outside parent mode or report a failed write as success", async () => {
  m.guard.mockRejectedValueOnce(new Error("denied"));
  await expect(submit("Луна")).rejects.toThrow("denied");
  expect(m.write).not.toHaveBeenCalled();
  m.write.mockRejectedValueOnce(new Error("internal"));
  const result = await submit("Луна");
  expect(result.ok).toBe(false);
  expect(result.message).not.toContain("internal");
  expect(m.refresh).not.toHaveBeenCalled();
});

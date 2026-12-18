import { describe, expect, it } from "vitest";
import { countModules, courseStatus, moduleStateKey, moduleSummary } from "./course-status";

describe("course status (D-227)", () => {
  const m = (keys: Parameters<typeof countModules>[0]) => countModules(keys);
  it("reads module states from the deck summary", () => {
    expect(moduleStateKey(null)).toBe("not_started");
    expect(moduleStateKey({ state: "processing" })).toBe("working");
    expect(moduleStateKey({ state: "ready", published: "true" })).toBe("published");
    expect(moduleStateKey({ state: "error", error: "Підготовку зупинено. Можна продовжити" })).toBe("stopped");
    expect(moduleStateKey({ state: "error", error: "ElevenLabs" })).toBe("failed");
  });
  it("shows one status for the whole course", () => {
    expect(courseStatus({ state: "plan_ready" }).key).toBe("draft");
    expect(courseStatus({ state: "paused" }).label).toBe("На паузі");
    expect(courseStatus({ state: "ready", modules: m(["ready", "working", "stopped"]) }).key).toBe("preparing");
    expect(courseStatus({ state: "ready", modules: m(["ready", "stopped"]) }).key).toBe("paused");
    expect(courseStatus({ state: "ready", modules: m(["ready", "failed", "working"]) }).key).toBe("attention");
    expect(courseStatus({ state: "ready", modules: m(["ready", "published"]) }).key).toBe("ready");
    expect(courseStatus({ state: "ready", modules: m(["ready", "not_started"]) }).key).toBe("preparing");
    expect(courseStatus({ state: "failed", archived: true }).key).toBe("archived");
    expect(courseStatus({ state: "published", visible: true }).key).toBe("visible");
  });
  it("summarises only non-zero module groups", () => {
    expect(moduleSummary(m(["ready", "ready", "working", "stopped", "stopped"]))).toBe("готово 2 з 5 · готуються 1 · на паузі 2");
  });
});

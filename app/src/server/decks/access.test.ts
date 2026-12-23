import { describe, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({ parent: vi.fn(), lesson: vi.fn(), get: vi.fn(), subject: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: f.lesson, requireParentAccess: f.parent }));
vi.mock("@/server/subjects/queries", () => ({ getSubjectDetail: f.subject }));
vi.mock("./store", () => ({ getDeck: f.get }));
import { accessibleDeck } from "./access";
describe("slide and recording visibility", () => {
  it("requires publication and an active subject for student access", async () => {
    f.lesson.mockResolvedValue({ familyId: "family", ctx: { appUserId: "viewer" } });
    for (const [published, visible, allowed] of [[false,true,false],[true,false,false],[true,true,true]]) {
      f.get.mockResolvedValue({ published, subjectId: "s", state: "ready" });
      f.subject.mockResolvedValue({ childVisible: visible });
      expect(!!await accessibleDeck("deck", false)).toBe(allowed);
    }
    expect(f.get).toHaveBeenCalledWith("family","deck");
  });
  it("hides a lesson attachment when the target lesson becomes unavailable", async () => {
    f.lesson.mockResolvedValue({ familyId: "family", ctx: { appUserId: "viewer" } });
    f.get.mockResolvedValue({ published: true, subjectId: "s", topicId: "topic", state: "ready" });
    f.subject.mockResolvedValue({ childVisible: true, topics: [{ id: "topic" }] });
    expect(await accessibleDeck("deck", false)).toBeNull();
    f.subject.mockResolvedValue({ childVisible: true, topics: [{ id: "topic", courseLessonId: "lesson" }] });
    expect(await accessibleDeck("deck", false)).not.toBeNull();
  });
  it("enforces the parent guard on preview URLs", async () => {
    f.parent.mockRejectedValueOnce(new Error("denied"));
    await expect(accessibleDeck("deck", true)).rejects.toThrow("denied");
  });
});

it("excludes adult and news decks from the child player while retaining parent preview", async () => {
  const session = { familyId: "family", ctx: { appUserId: "viewer" } };
  f.lesson.mockResolvedValue(session);
  f.parent.mockResolvedValue(session);
  f.subject.mockResolvedValue({ childVisible: true });
  for (const course of [{ audience: "adult" }, { news: { issueId: "news" } }]) {
    f.get.mockResolvedValue({ published: true, state: "ready", subjectId: "s", generated: { course } });
    expect(await accessibleDeck("deck", false)).toBeNull();
    expect(await accessibleDeck("deck", true)).not.toBeNull();
  }
});

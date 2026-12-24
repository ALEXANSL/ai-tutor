import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ read: vi.fn(), insert: vi.fn(), eq: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const chain = { eq: (...a: unknown[]) => { f.eq(...a); return chain; }, maybeSingle: f.read };
  return { select: () => chain, client: { from: () => ({ insert: (row: unknown) => ({ select: () => ({ single: () => f.insert(row) }) }) }) } };
} }));
import { deckChatAvailable, getOrCreateDeckChat } from "./deckChat";
const open = () => getOrCreateDeckChat("family", "child", "subject", { id: "deck", title: "Космос" });
beforeEach(() => { vi.resetAllMocks(); f.read.mockResolvedValue({ data: null, error: null }); });

it("keeps one chat per child and lesson and names it for the parent", async () => {
  f.insert.mockResolvedValue({ data: { id: "new" }, error: null });
  expect(await open()).toBe("new");
  expect(f.insert).toHaveBeenCalledWith({ family_id: "family", child_profile_id: "child", kind: "deck", subject_id: "subject", deck_id: "deck", title: "Космос" });
  f.read.mockResolvedValue({ data: { id: "old" }, error: null });
  expect(await open()).toBe("old"); expect(f.insert).toHaveBeenCalledTimes(1);
  expect(f.eq).toHaveBeenCalledWith("child_profile_id", "child"); expect(f.eq).toHaveBeenCalledWith("deck_id", "deck");
});
it("joins the chat another device has just opened", async () => {
  f.insert.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate" } });
  f.read.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: { id: "theirs" }, error: null });
  expect(await open()).toBe("theirs");
});
it("is not offered until the database knows such chats", async () => {
  expect(await deckChatAvailable("family", "child", "deck")).toBe(true);
  f.read.mockResolvedValue({ data: null, error: { message: "column chats.deck_id does not exist" } });
  expect(await deckChatAvailable("family", "child", "deck")).toBe(false); await expect(open()).rejects.toThrow("reading the lesson chat failed");
});

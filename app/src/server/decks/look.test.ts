import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ vision: vi.fn(), image: vi.fn(), upsert: vi.fn(), route: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callVisionStructured: f.vision, defaultRouterDeps: {} }));
vi.mock("./visuals", () => ({ loadDeckImage: f.image }));
vi.mock("./team", () => ({ deckPromptSection: () => "Звір голос із картинкою." }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ upsert: f.upsert }) }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.route }) }) }) }));
import { lookAtSlide } from "./look";

const slide = { heading: "Безпечна гучність", takeaway: "Тримай повзунок посередині", caption: "Дівчинка зменшує звук", photoQuery: "", imagePrompt: "girl with headphones", narration: "Подивись на цю дівчинку: вона зменшує гучність у навушниках, бо береже слух на все життя.", visual: { kind: "ai" as const, path: "deck-images/f/a.jpg" } };
beforeEach(() => {
  vi.resetAllMocks();
  f.upsert.mockResolvedValue({ error: null });
  f.route.mockResolvedValue({ data: { role: "deck.look", primary_provider: "openai", primary_model: "gpt-4.1-mini", params: {} }, error: null });
  f.image.mockResolvedValue(Buffer.from("jpeg"));
});

it("reports what the picture shows and never changes the slide's words (D-265)", async () => {
  f.vision.mockResolvedValue({ result: { seen: "Хлопчик у навушниках", matches: false, problem: "Голос каже «дівчинка», на картинці хлопчик", writing: false, missing: [] } });
  const looked = await lookAtSlide("family", "deck", "Медіа", slide);
  expect(looked).toMatchObject({ narration: slide.narration, caption: slide.caption, looked: true, seen: "Хлопчик у навушниках", doubt: "Голос каже «дівчинка», на картинці хлопчик" });
  expect(f.vision.mock.calls[0]![1].documents[0]).toEqual({ mediaType: "image/jpeg", data: Buffer.from("jpeg").toString("base64") });
});

it("goes on when the check fails, and sends no slide without a picture to the model", async () => {
  f.vision.mockRejectedValue(new Error("down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(lookAtSlide("family", "deck", "Медіа", slide)).resolves.toMatchObject({ narration: slide.narration, looked: true });
  await expect(lookAtSlide("family", "deck", "Медіа", { ...slide, visual: { kind: "diagram" } })).resolves.toMatchObject({ looked: true });
  expect(f.vision).toHaveBeenCalledTimes(1);
});

it("accepts a right picture at once and refuses one with writing on it (D-267)", async () => {
  f.vision.mockResolvedValue({ result: { seen: "Дівчинка у навушниках", matches: true, problem: "", writing: false, missing: [] } });
  await expect(lookAtSlide("family", "deck", "Медіа", slide)).resolves.toMatchObject({ pictureOk: true, doubt: undefined });
  expect(JSON.parse(f.vision.mock.calls[0]![1].prompt).ordered).toBe("girl with headphones");
  f.vision.mockResolvedValue({ result: { seen: "Дівчинка, вивіска з літерами", matches: true, problem: "", writing: true, missing: [] } });
  const wrong = await lookAtSlide("family", "deck", "Медіа", slide);
  expect(wrong.doubt).toContain("літери"); expect(wrong.pictureOk).toBeUndefined();
});

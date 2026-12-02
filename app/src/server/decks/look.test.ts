import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ vision: vi.fn(), image: vi.fn(), upsert: vi.fn(), route: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callVisionStructured: f.vision, defaultRouterDeps: {} }));
vi.mock("./visuals", () => ({ loadDeckImage: f.image }));
vi.mock("./team", () => ({ deckPromptSection: () => "Звір голос із картинкою." }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ upsert: f.upsert }) }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.route }) }) }) }));
import { acceptLook, lookAtSlide } from "./look";

const slide = { heading: "Безпечна гучність", takeaway: "Тримай повзунок посередині", caption: "Дівчинка зменшує звук", photoQuery: "", imagePrompt: "girl with headphones", narration: "Подивись на цю дівчинку: вона зменшує гучність у навушниках, бо береже слух на все життя.", visual: { kind: "ai" as const, path: "deck-images/f/a.jpg" } };
beforeEach(() => {
  vi.resetAllMocks();
  f.upsert.mockResolvedValue({ error: null });
  f.route.mockResolvedValue({ data: { role: "deck.look", primary_provider: "openai", primary_model: "gpt-4.1-mini", params: {} }, error: null });
  f.image.mockResolvedValue(Buffer.from("jpeg"));
});

it("fixes the words that contradict the picture before the voice is recorded (D-147)", async () => {
  f.vision.mockResolvedValue({ result: { seen: "Хлопчик у навушниках", matches: false, narration: "Подивись на цього хлопчика: він зменшує гучність у навушниках, бо береже слух на все життя.", caption: "Хлопчик зменшує звук" } });
  const looked = await lookAtSlide("family", "deck", "Медіа", slide);
  expect(looked).toMatchObject({ narration: expect.stringContaining("хлопчика"), caption: "Хлопчик зменшує звук", looked: true });
  expect(f.vision.mock.calls[0]![1].documents[0]).toEqual({ mediaType: "image/jpeg", data: Buffer.from("jpeg").toString("base64") });
});

it("keeps the text when the picture fits, the answer rewrites too much, or the check fails", async () => {
  expect(acceptLook(slide, { seen: "", matches: true, narration: "Інше", caption: "Інше" })).toEqual({ narration: slide.narration, caption: slide.caption });
  expect(acceptLook(slide, { seen: "", matches: false, narration: "Коротко.", caption: "" }).narration).toBe(slide.narration);
  f.vision.mockRejectedValue(new Error("down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(lookAtSlide("family", "deck", "Медіа", slide)).resolves.toMatchObject({ narration: slide.narration, looked: true });
  // Slides without a generated picture or photo are not sent to the model at all.
  await expect(lookAtSlide("family", "deck", "Медіа", { ...slide, visual: { kind: "diagram" } })).resolves.toMatchObject({ looked: true });
  expect(f.vision).toHaveBeenCalledTimes(1);
});

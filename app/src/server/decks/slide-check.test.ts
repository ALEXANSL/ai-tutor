import { beforeEach, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

const f = vi.hoisted(() => ({ vision: vi.fn(), structured: vi.fn(), upsert: vi.fn(), route: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callVisionStructured: f.vision, callStructured: f.structured, defaultRouterDeps: {} }));
vi.mock("./team", () => ({ deckPromptSection: (name: string) => `section ${name}`, outOfFunds: (e: { code?: string }) => e.code === "quota" }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ upsert: f.upsert }) }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.route }) }) }) }));
import { acceptFit, acceptIssues, checkSlidePages, fitSlideTexts } from "./slide-check";

const base = { heading: "Як вода піднімається в небо", takeaway: "Сонце нагріває воду, і вона стає парою", caption: "Пара над озером", photoQuery: "", narration: "Голос" };
const plan = { slides: [base, { ...base, diagram: { layout: "steps" as const, items: [{ title: "Нагрівання сонцем", note: "Вода в озері стає теплішою" }] } }, base] };
async function pdf(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return new Uint8Array(await doc.save());
}
beforeEach(() => {
  vi.resetAllMocks();
  f.upsert.mockResolvedValue({ error: null });
  f.route.mockResolvedValue({ data: { role: "deck.slide_check", primary_provider: "openai", primary_model: "gpt-5.4-mini", params: {} }, error: null });
});

it("keeps only issues about the slides that were sent (D-246)", () => {
  const issues = acceptIssues({ issues: [
    { slide: 9, kind: "overflow", problem: " Текст виходить за картку ", fix: "Скоротити" },
    { slide: 3, kind: "contrast", problem: "чужий слайд", fix: "" },
    { slide: 10, kind: "overlap", problem: "", fix: "порожня проблема" },
  ] }, 8, 2);
  expect(issues).toEqual([{ slide: 9, kind: "overflow", problem: "Текст виходить за картку", fix: "Скоротити" }]);
});

it("sends only the pages of this step with what each slide should say", async () => {
  f.vision.mockResolvedValue({ result: { issues: [{ slide: 2, kind: "broken_word", problem: "«пара» розірвана", fix: "Скоротити" }] } });
  const result = await checkSlidePages("family", "deck", await pdf(3), 1, plan);
  expect(result).toEqual({ pages: 3, issues: [{ slide: 2, kind: "broken_word", problem: "«пара» розірвана", fix: "Скоротити" }] });
  const request = f.vision.mock.calls[0]![1];
  expect(request.system).toBe("section slide_check");
  expect(JSON.parse(request.prompt).slides.map((s: { slide: number }) => s.slide)).toEqual([2, 3]);
  expect((await PDFDocument.load(Buffer.from(request.documents[0].data, "base64"))).getPageCount()).toBe(2);
});

it("D-266: tells the check what the voice says and what the drawing shows, and uses the strong model", async () => {
  f.vision.mockImplementation(async (_role, _req, _ctx, deps) => { expect((await deps.loadRoute()).primary_model).toBe("gpt-5.4"); return { result: { issues: [{ slide: 1, kind: "content", problem: "«−3» стоїть праворуч від «−2»", fix: "number_line від −5 до 2" }] } }; });
  const figure = { kind: "number_line" as const, title: "", min: "−5", max: "2", step: "1", items: [{ as: "point" as const, label: "", value: "−3", to: "", color: "blue" as const }] };
  const result = await checkSlidePages("family", "deck", await pdf(1), 0, { slides: [{ ...base, sketch: { svg: "", labels: [], figures: [figure] } }] });
  expect(result.issues).toMatchObject([{ slide: 1, kind: "content" }]);
  expect(JSON.parse(f.vision.mock.calls[0]![1].prompt).slides[0]).toMatchObject({ narration: "Голос", drawing: { figures: [figure] } });
});

it("does not mistake a failed vision request for a checked clean page batch", async () => {
  f.vision.mockRejectedValueOnce(new Error("rate limit")).mockResolvedValueOnce({ result: { issues: [] } });
  const bytes = await pdf(3);
  await expect(checkSlidePages("family", "deck", bytes, 0, plan)).rejects.toThrow("rate limit");
  await expect(checkSlidePages("family", "deck", bytes, 0, plan)).resolves.toEqual({ pages: 3, issues: [] });
  expect(f.vision).toHaveBeenCalledTimes(2);
});

it("rejects a PDF with missing pages before making a paid vision request", async () => {
  await expect(checkSlidePages("family", "deck", await pdf(2), 0, plan)).rejects.toThrow("Кількість сторінок PDF");
  expect(f.vision).not.toHaveBeenCalled();
});

it("does not mistake an invalid model result for a checked page batch", async () => {
  f.vision.mockResolvedValue({ result: {} });
  await expect(checkSlidePages("family", "deck", await pdf(3), 0, plan)).rejects.toThrow();
});

it("takes only shorter on-screen text and keeps the voice and the diagram shape", () => {
  const fitted = acceptFit(plan, { slides: [
    { slide: 2, heading: "Вода стає парою", takeaway: "", caption: "Пара над озером, яку видно вранці над водою", diagram: [{ title: "Сонце гріє", note: "Вода тепліє" }] },
    { slide: 7, heading: "x", takeaway: "x", caption: "x", diagram: [] },
  ] });
  expect(fitted.slides[1]).toMatchObject({ heading: "Вода стає парою", takeaway: base.takeaway, caption: base.caption, narration: "Голос", diagram: { layout: "steps", items: [{ title: "Сонце гріє", note: "Вода тепліє" }] } });
  expect(fitted.slides[0]).toEqual(base);
  expect(fitted.slides).toHaveLength(3);
});

it("asks for shorter text only for overflowing or broken slides", async () => {
  f.structured.mockResolvedValue({ result: { slides: [{ slide: 1, heading: "Вода йде в небо", takeaway: "Сонце робить з води пару", caption: "", diagram: [] }] } });
  const fitted = await fitSlideTexts("family", "deck", plan, [
    { slide: 1, kind: "overflow", problem: "takeaway не вміщується", fix: "" },
    { slide: 3, kind: "contrast", problem: "блідий текст", fix: "" },
  ]);
  expect(JSON.parse(f.structured.mock.calls[0]![1].prompt).slides.map((s: { slide: number; narration: string }) => [s.slide, s.narration])).toEqual([[1, "Голос"]]);
  expect(fitted.slides[0]).toMatchObject({ heading: "Вода йде в небо", takeaway: "Сонце робить з води пару", caption: base.caption });
  await expect(fitSlideTexts("family", "deck", plan, [{ slide: 3, kind: "contrast", problem: "блідий", fix: "" }])).resolves.toBe(plan);
});

it("waits for funds instead of skipping the last look at the slides", async () => {
  f.vision.mockRejectedValueOnce(Object.assign(new Error("no money"), { code: "quota" }));
  await expect(checkSlidePages("family", "deck", await pdf(3), 0, plan)).rejects.toThrow("no money");
  f.vision.mockRejectedValueOnce(new Error("timeout"));
  await expect(checkSlidePages("family", "deck", await pdf(3), 0, plan)).rejects.toThrow("timeout");
});

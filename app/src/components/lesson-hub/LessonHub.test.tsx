// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ view: null as string | null, history: vi.fn(), ask: vi.fn(), refresh: vi.fn(), dialogue: null as null | HubDialogueProps, question: vi.fn(), step: vi.fn(), player: null as null | { start: number; onSlide: (i: number) => void; onFinished: () => void; startMs?: number; onPlayback: (heard: object) => void }, lastWords: null as object | null }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(f.view ? { view: f.view } : {}), useRouter: () => ({ refresh: f.refresh }) }));
vi.mock("@/app/actions/lesson-hub", () => ({ missionQuestionAction: f.question, missionStepAction: f.step }));
vi.mock("@/components/decks/DeckPlayer", () => ({ DeckPlayer: function DeckPlayer(props: NonNullable<typeof f.player>) { f.player = props; const { onPlayback } = props; useEffect(() => () => { if (f.lastWords) { const words = f.lastWords; f.lastWords = null; onPlayback(words); } }, [onPlayback]); return <div>player</div>; } }));
vi.mock("@/app/actions/deck-tutor", () => ({ deckHistoryAction: f.history, deckQuestionAction: f.ask }));
vi.mock("./dialogue/HubDialogue", () => ({ HubDialogue: (props: HubDialogueProps) => { f.dialogue = props; return <div>chat</div>; } }));
vi.mock("@/components/shared/MathText", () => ({ MathText: ({ text }: { text: string }) => <span>{text}</span> }));
import type { HubDialogueProps } from "./dialogue/HubDialogue";
import { LessonHub, type LessonHubProps } from "./LessonHub";
let root: Root, box: HTMLDivElement;
const question = { id: "q1", displayMd: "Скільки?", narration: "", maxPoints: 1, options: [{ id: "a", displayMd: "Один" }, { id: "b", displayMd: "Два" }] };
const props: LessonHubProps = {
  storage: { progressKey: "scoped", draftKey: "draft", contentVersion: "content", quizRevision: "quiz" },
  mission: [{ slotId: "q1", status: "new" }],
  id: "deck", version: 1, title: "Дроби", subject: { id: "s", name: "Математика" },
  slides: [{ narration: "1", heading: "Вступ" }, { narration: "2", heading: "Скорочення" }],
  data: { lesson: { href: "/text", title: "Дроби" }, dialogue: { target: { kind: "chapter", lessonId: "l", stepId: "s" }, subjectId: "s", topicId: "t" }, homework: { ownHref: "/homework?target=x", items: [], works: [] } },
};
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("scrollTo", vi.fn()); localStorage.clear(); f.view = null; f.question.mockReset(); f.step.mockReset(); f.player = null; box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const render = (view: string | null = null, next = props) => { f.view = view; act(() => root.render(<LessonHub {...next} />)); };
const press = async (text: string) => { await act(async () => { [...box.querySelectorAll("button")].find(b => b.textContent?.includes(text))!.click(); }); };
const tiles = () => [...box.querySelectorAll("[data-tile]")].map(tile => tile.getAttribute("data-tile"));

it("shows the four tiles, the alarm and no points", () => {
  render();
  expect(tiles()).toEqual(["lesson", "mission", "chat", "homework"]);
  expect(box.querySelector("[data-lesson-alarm]")?.getAttribute("href")).toBe("/today");
  expect(box.textContent).not.toMatch(/бал/i);
});
it("offers only what the lesson has; a lone presentation opens at once", () => {
  render(null, { ...props, mission: [] });
  expect(tiles()).toEqual(["lesson", "chat", "homework"]);
  render("chat", { ...props, mission: [], data: { lesson: null, dialogue: null, homework: null } });
  expect(tiles()).toEqual([]);
  expect(box.textContent).toContain("player");
});
it("silences the lesson when a tile opens", async () => {
  const quiet = vi.fn(); window.addEventListener("lesson-navigation", quiet);
  const push = vi.spyOn(window.history, "pushState");
  render(); await press("Діалог");
  expect(quiet).toHaveBeenCalled();
  expect(String(push.mock.calls.at(-1)![2])).toContain("?view=chat");
  window.removeEventListener("lesson-navigation", quiet);
});
it("continues from the last slide, asks about it and suggests the next step at the end", () => {
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 1, seen: 2 }));
  render("lesson");
  expect(f.player?.start).toBe(1);
  render("chat");
  const place = { target: { kind: "deck", deckId: "deck", slide: 1 }, contentVersion: "content" };
  expect(f.dialogue).toMatchObject({ ...place, heading: "Скорочення", draftKey: "draft" });
  void f.dialogue!.api.history(); expect(f.history).toHaveBeenCalledWith(place);
  void f.dialogue!.api.ask({ turnId: "t", text: "Чому?", slide: 0 });
  expect(f.ask).toHaveBeenCalledWith({ ...place, target: { ...place.target, slide: 0 }, turnId: "t", text: "Чому?" });
  render("lesson");
  act(() => f.player!.onFinished());
  expect(box.textContent).toContain("Урок переглянуто!");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 0, seen: 2 });
});
it("starts again from the first slide on request and keeps what was watched", async () => {
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 1, seen: 2, ms: 9_000 }));
  render("lesson"); await press("З початку");
  expect(f.player).toMatchObject({ start: 0, startMs: 0 });
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 0, ms: 0, seen: 2 });
  expect(box.textContent).not.toContain("З початку");
});
it("keeps the start as the last word when the leaving player still reports what it played", async () => {
  const bodies: { kind: string; stretches?: { slide: number; toMs: number }[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body); bodies.push(body);
    return { ok: true, status: 200, json: async () => body.kind === "open" ? { status: "open", sessionId: "s", revision: 0 } : { status: "ok", current: true, revision: 1 } };
  }));
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 1, seen: 2, ms: 9_000 }));
  render("lesson");
  f.lastWords = { slide: 1, fromMs: 9_000, toMs: 12_000, rate: 1 };
  await press("З початку");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 0, ms: 0, seen: 2 });
  expect(bodies.flatMap(body => body.stretches ?? [])).toMatchObject([{ slide: 1, toMs: 12_000 }, { slide: 0, toMs: 0 }]);
});
const slot = (status: string, slotId = "q1") => ({ slotId, status });
const shown = (slots: object[], slotId: string | null = "q1", extra: object = {}) => ({ status: "ok", slots, question: slotId && { slotId, question: { ...question, id: slotId, displayMd: `Питання ${slotId}` }, ...extra } });
const mission = async (next = props) => { render("mission", next); await act(async () => {}); };
const solution = { optionId: "a", explanation: "Один і є" };

it("still offers the solution after coming back to a question missed twice", async () => {
  f.question.mockResolvedValueOnce(shown([slot("open")], "q1", { hint: "Полічи", offerReview: true }));
  await mission();
  expect(box.textContent).toContain("Показати розв'язання");
});
it("gives a hint and another try, then the result, all graded by the server", async () => {
  f.question.mockResolvedValueOnce(shown([slot("new")]));
  f.step.mockResolvedValueOnce({ status: "ok", slot: slot("open"), correct: false, hint: "Полічи", offerReview: false }).mockResolvedValueOnce({ status: "ok", slot: slot("mastered"), correct: true, solution, offerReview: false });
  await mission();
  expect(f.question).toHaveBeenCalledWith({ deckId: "deck", quizRevision: "quiz" });
  await press("Два"); expect(box.textContent).toContain("Полічи"); expect(box.textContent).not.toContain("Показати розв'язання");
  expect(f.step).toHaveBeenLastCalledWith({ deckId: "deck", quizRevision: "quiz", requestId: expect.any(String), slotId: "q1", questionId: "q1", action: "answer", optionId: "b" });
  await press("Один"); expect(box.textContent).toContain("Один і є");
  expect(f.step.mock.calls[0]![0].requestId).not.toBe(f.step.mock.calls[1]![0].requestId);
  await press("Завершити"); expect(box.textContent).toContain("Правильно 1 з 1");
  render(); expect(box.querySelector("[data-tile=mission]")?.getAttribute("data-state")).toBe("done");
});
it("sends the same press again under the same id after a lost reply", async () => {
  f.question.mockResolvedValueOnce(shown([slot("new")]));
  f.step.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ status: "ok", slot: slot("mastered"), correct: true, solution, offerReview: false });
  await mission();
  await press("Один"); expect(box.querySelector("[role=alert]")?.textContent).toContain("Спробуй ще раз");
  await press("Один"); expect(box.textContent).toContain("Правильно!");
  expect(f.step.mock.calls[0]).toEqual(f.step.mock.calls[1]);
});
it("shows the solution after two mistakes when she asks, and brings back what was skipped", async () => {
  f.question.mockResolvedValueOnce(shown([slot("new"), slot("new", "q2")])).mockResolvedValueOnce(shown([slot("skipped"), slot("new", "q2")], "q2")).mockResolvedValueOnce(shown([slot("skipped"), slot("review", "q2")]));
  f.step.mockResolvedValueOnce({ status: "ok", slot: slot("skipped"), correct: null, offerReview: false })
    .mockResolvedValueOnce({ status: "ok", slot: slot("open", "q2"), correct: false, hint: "Полічи", offerReview: true })
    .mockResolvedValueOnce({ status: "ok", slot: slot("review", "q2"), correct: null, solution, offerReview: false });
  await mission();
  await press("Пропустити"); expect(box.textContent).toContain("Питання q2");
  await press("Два"); await press("Показати розв'язання"); expect(box.textContent).toContain("Розберімо разом");
  await press("Завершити"); expect(box.textContent).toContain("Правильно 0 з 2");
  await press("Повернутися до них"); expect(box.textContent).toContain("Питання q1");
  expect(f.question).toHaveBeenLastCalledWith({ deckId: "deck", quizRevision: "quiz", slotId: "q1" });
});
it("says when the questions were updated and never traps her when they do not load", async () => {
  f.question.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ status: "changed" });
  await mission(); expect(box.textContent).toContain("Не вдалося відкрити питання");
  await press("Спробувати ще раз"); expect(box.textContent).toContain("щойно оновили");
});
it("marks what is finished in words, moves focus into a part and back to its tile", () => {
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 0, seen: 2 }));
  render(null, { ...props, mission: [{ slotId: "q1", status: "mastered" }] });
  expect([...box.querySelectorAll("[data-tile]")].map(tile => tile.getAttribute("data-state"))).toEqual(["done", "done", "new", "new"]);
  expect(box.querySelector("[data-tile=lesson]")?.textContent).toContain("Готово");
  render("homework");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Домашня робота");
  render();
  expect(document.activeElement?.getAttribute("data-tile")).toBe("homework");
});
it("leaves a part on Escape, but not while she is typing", () => {
  const replace = vi.spyOn(window.history, "replaceState");
  render("homework");
  const field = document.createElement("textarea"); box.append(field);
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(replace).not.toHaveBeenCalled();
  // The player's own full screen has already used this Escape.
  const used = new KeyboardEvent("keydown", { key: "Escape", cancelable: true }); used.preventDefault();
  document.dispatchEvent(used);
  expect(replace).not.toHaveBeenCalled();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(String(replace.mock.calls.at(-1)?.[2])).not.toContain("view=");
  field.remove();
});
it("keeps the alarm and the way back when one part breaks", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  f.question.mockResolvedValue({ status: "ok", slots: props.mission, question: { slotId: "q1", question: null } });
  render("mission"); await act(async () => {});
  expect(box.textContent).toContain("Ця частина уроку зараз не відкрилася");
  expect(box.querySelector("[data-lesson-alarm]")).not.toBeNull();
  expect(box.textContent).toContain("До плиток");
});

it("continues where another device stopped, unless this one has something unsent", async () => {
  const resume = { slide: 1, ms: 42_000, seen: 2, revision: 7 };
  render("lesson", { ...props, resume });
  expect(f.player).toMatchObject({ start: 1, startMs: 42_000 });
  act(() => root.unmount()); root = createRoot(box);
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 0, seen: 1, ms: 9_000, unsaved: true }));
  render("lesson", { ...props, resume });
  expect(f.player).toMatchObject({ start: 0, startMs: 9_000 });
  act(() => root.unmount()); root = createRoot(box);
  // The browser's Back button may show an older copy of the page.
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ slide: 0, seen: 1, ms: 9_000, revision: 8 }));
  render("lesson", { ...props, resume });
  expect(f.player).toMatchObject({ start: 0, startMs: 9_000 });
});
it("says when the place is kept only on this device, and saves it once the server answers", async () => {
  const reply = (body: object) => new Response(JSON.stringify(body));
  const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(reply({ status: "open", sessionId: "s", revision: 1 })).mockResolvedValueOnce(reply({ status: "ok", revision: 2, current: true }));
  vi.stubGlobal("fetch", send);
  render("lesson");
  await act(async () => { f.player!.onPlayback({ slide: 1, fromMs: 0, toMs: 5_000, rate: 1 }); });
  expect(box.textContent).toContain("лише на цьому пристрої");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 1, ms: 5_000, unsaved: true });
  await act(async () => { window.dispatchEvent(new Event("online")); await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(box.textContent).not.toContain("лише на цьому пристрої");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 1, ms: 5_000, unsaved: false, revision: 2 });
});
it("brings back the homework she has started, straight from the tile", () => {
  const works = [{ id: "w1", title: "Сума дробів", state: "running" as const, href: "/homework?target=x&work=w1" }];
  const next = { ...props, data: { ...props.data, homework: { ...props.data.homework!, works } } };
  render(null, next); const tile = box.querySelector("[data-tile=homework]")!;
  expect(tile.textContent).toContain("Продовжити"); expect(tile.textContent).toContain("Відповідь готується");
  render("homework", next); expect([...box.querySelectorAll("a")].find(link => link.textContent?.includes("Сума дробів"))!.getAttribute("href")).toBe("/homework?target=x&work=w1");
});
it("says that the other parts did not load instead of pretending the lesson has none (Q12)", async () => {
  render(null, { ...props, mission: [], data: { lesson: null, dialogue: null, homework: null, failed: true } });
  expect(box.textContent).toContain("player"); await press("Спробувати ще раз"); expect(f.refresh).toHaveBeenCalledOnce();
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ view: null as string | null, answer: vi.fn(), player: null as null | { start: number; onSlide: (i: number) => void; onFinished: () => void; startMs?: number; onPlayback: (heard: object) => void } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(f.view ? { view: f.view } : {}) }));
vi.mock("@/app/actions/lesson-hub", () => ({ answerMissionAction: f.answer }));
vi.mock("@/components/decks/DeckPlayer", () => ({ DeckPlayer: (props: NonNullable<typeof f.player>) => { f.player = props; return <div>player</div>; } }));
vi.mock("@/components/voice/LessonVoicePanel", () => ({ LessonVoicePanel: ({ hub }: { hub: { starters: string[] } }) => <div>chat {hub.starters.join("|")}</div> }));
vi.mock("@/components/shared/MathText", () => ({ MathText: ({ text }: { text: string }) => <span>{text}</span> }));
import { LessonHub, type LessonHubProps } from "./LessonHub";
let root: Root, box: HTMLDivElement;
const question = { id: "q1", displayMd: "Скільки?", narration: "", maxPoints: 1, options: [{ id: "a", displayMd: "Один" }, { id: "b", displayMd: "Два" }] };
const props: LessonHubProps = {
  storage: { progressKey: "scoped", contentVersion: "content", quizRevision: "quiz" },
  id: "deck", version: 1, title: "Дроби", subject: { id: "s", name: "Математика" },
  slides: [{ narration: "1", heading: "Вступ" }, { narration: "2", heading: "Скорочення" }],
  data: { lesson: { href: "/text", title: "Дроби" }, questions: [question], dialogue: { target: { kind: "chapter", lessonId: "l", stepId: "s" }, subjectId: "s", topicId: "t" }, homework: { ownHref: "/homework?target=x", items: [] } },
};
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("scrollTo", vi.fn()); localStorage.clear(); f.view = null; f.answer.mockReset(); f.player = null; box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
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
  render(null, { ...props, data: { ...props.data, questions: [] } });
  expect(tiles()).toEqual(["lesson", "chat", "homework"]);
  render("chat", { ...props, data: { lesson: null, questions: [], dialogue: null, homework: null } });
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
  expect(box.textContent).toContain("Поясни простіше: «Скорочення»");
  render("lesson");
  act(() => f.player!.onFinished());
  expect(box.textContent).toContain("Урок переглянуто!");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!)).toMatchObject({ slide: 0, seen: 2 });
});
it("gives a hint, a second try, then the result, and lets her skip", async () => {
  f.answer.mockResolvedValueOnce({ status: "ok", correct: false, hint: "Полічи" }).mockResolvedValueOnce({ status: "ok", correct: true, correctOptionId: "a", explanation: "Один і є" });
  render("mission");
  expect(box.textContent).toContain("Пропустити");
  await press("Два"); expect(box.textContent).toContain("Полічи"); expect(f.answer).toHaveBeenLastCalledWith({ questionId: "q1", optionId: "b", lastTry: false });
  await press("Один"); expect(box.textContent).toContain("Один і є"); expect(f.answer).toHaveBeenLastCalledWith({ questionId: "q1", optionId: "a", lastTry: true });
  await press("Завершити"); expect(box.textContent).toContain("Правильно 1 з 1");
  expect(JSON.parse(localStorage.getItem("lesson-hub:scoped")!).mission).toEqual({ right: 1, total: 1 });
});
it("marks what is finished in words, moves focus into a part and back to its tile", () => {
  localStorage.setItem("lesson-hub:scoped", JSON.stringify({ quizRevision: "quiz", slide: 0, seen: 2, mission: { right: 1, total: 1 } }));
  render();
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
it("keeps the alarm and the way back when one part breaks", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render("mission", { ...props, data: { ...props.data, questions: [null as never] } });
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

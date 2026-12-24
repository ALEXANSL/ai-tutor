// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DialogueMessage } from "@/lib/lesson-hub/dialogue";
import type { VoiceTurn } from "@/lib/voice";
type Voice = { target: object; onTurn: (turn: VoiceTurn) => void; onActiveChange: (active: boolean) => void; onUnfinished: (code: string) => void };
const f = vi.hoisted(() => ({ history: vi.fn(), ask: vi.fn(), voice: null as null | Voice }));
vi.mock("@/components/voice/VoiceConversation", () => ({ VoiceConversation: (props: Voice) => { f.voice = props; return <div>voice</div>; } }));
vi.mock("@/components/shared/MathText", () => ({ MathText: ({ text }: { text: string }) => <span>{text}</span> }));
import { HubDialogue, type HubDialogueProps } from "./HubDialogue";
let root: Root, box: HTMLDivElement;
const m = (id: string, author: "child" | "ai", content: string, second = 1): DialogueMessage => ({ id, author, content, createdAt: `2026-12-23T10:00:${String(second).padStart(2, "0")}Z` });
const props: HubDialogueProps = { target: { kind: "deck", deckId: "d", slide: 2 }, contentVersion: "v1", heading: "Скорочення", draftKey: "k", api: { history: f.history, ask: f.ask } };
const reply = { status: "ok", message: m("a1", "ai", "Ось так.", 9) };
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.useFakeTimers(); sessionStorage.clear(); f.history.mockReset().mockResolvedValue({ status: "ok", messages: [] }); f.ask.mockReset().mockResolvedValue(reply); f.voice = null; box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const render = async (next = props) => { await act(async () => root.render(<HubDialogue {...next} />)); };
const again = async () => { act(() => root.unmount()); root = createRoot(box); await render(); };
const find = (text: string) => [...box.querySelectorAll("button")].find(b => b.textContent?.includes(text));
const press = async (text: string) => { await act(async () => { find(text)!.click(); }); };
const field = () => box.querySelector("textarea")!;
const type = (text: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), text); field().dispatchEvent(new Event("input", { bubbles: true })); });
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const count = (text: string) => box.textContent!.split(text).length - 1;

it("names the slide, sends a help card at once and leaves the draft alone", async () => {
  await render();
  expect(box.textContent).toContain("слайд 3"); expect(box.textContent).toContain("Скорочення");
  type("Моя чернетка"); await press("Поясни простіше");
  expect(f.ask).toHaveBeenCalledWith({ turnId: expect.stringMatching(/^[0-9a-f-]{36}$/), text: "Поясни цей слайд простіше", slide: 2 });
  expect(box.textContent).toContain("Ось так."); expect(field().value).toBe("Моя чернетка");
});
it("keeps the draft through voice and through leaving the screen; the history is one", async () => {
  await render(); type("Чому саме так?"); await press("Поговорити");
  expect(f.voice!.target).toEqual({ ...props.target, contentVersion: "v1" });
  act(() => f.voice!.onTurn({ text: "Що це?", message: m("v1", "ai", "Дріб.", 3), audio: null }));
  await press("Написати");
  expect(field().value).toBe("Чому саме так?"); expect(box.textContent).toContain("Дріб.");
  await again(); expect(field().value).toBe("Чому саме так?");
});
it("asks once however often she presses", async () => {
  let done!: (value: unknown) => void; f.ask.mockReturnValue(new Promise(resolve => { done = resolve; }));
  await render(); type("Чому?");
  await act(async () => { find("Надіслати")!.click(); find("Надіслати")!.click(); });
  expect(f.ask).toHaveBeenCalledOnce(); expect(field().value).toBe(""); expect(find("Поясни простіше")!.disabled).toBe(true);
  await act(async () => done(reply)); expect(count("Чому?")).toBe(1);
});
it("a lost connection repeats the same turn id, never a new one", async () => {
  f.ask.mockRejectedValueOnce(new Error("offline"));
  await render(); type("Чому?"); await press("Надіслати");
  expect(box.textContent).toContain("Воно збережене"); await press("Надіслати ще раз");
  expect(f.ask.mock.calls[1]![0]).toEqual(f.ask.mock.calls[0]![0]); expect(box.textContent).toContain("Ось так.");
});
it("a question left on another slide is repeated about that slide", async () => {
  f.ask.mockRejectedValueOnce(new Error("offline"));
  await render(); await press("Поясни простіше");
  await render({ ...props, target: { ...props.target, slide: 6 } });
  expect(box.textContent).toContain("слайд 7"); expect(box.textContent).toContain("Про слайд 3");
  await press("Надіслати ще раз");
  expect(f.ask.mock.calls[1]![0]).toEqual(f.ask.mock.calls[0]![0]); expect(f.ask.mock.calls[1]![0].slide).toBe(2);
});
it("a question left in an older version of the lesson goes back to the field", async () => {
  f.ask.mockRejectedValueOnce(new Error("offline"));
  await render(); await press("Поясни простіше");
  await render({ ...props, contentVersion: "v2" });
  expect(field().value).toBe("Поясни цей слайд простіше"); expect(find("Надіслати ще раз")).toBeUndefined(); expect(f.ask).toHaveBeenCalledOnce();
});
it("finds the answer in the history when the reply was lost on the way", async () => {
  f.ask.mockResolvedValue({ status: "already_received" });
  await render(); type("Чому?");
  f.history.mockResolvedValueOnce({ status: "ok", messages: [m("c", "child", "Чому?", 2)] }).mockResolvedValue({ status: "ok", messages: [m("c", "child", "Чому?", 2), m("a", "ai", "Бо так.", 3)] });
  await press("Надіслати"); expect(count("Чому?")).toBe(1); await pass(3_000);
  expect(box.textContent).toContain("Бо так."); expect(count("Чому?")).toBe(1); expect(f.ask).toHaveBeenCalledOnce();
});
it("asks anew only on her own press when the answer never came", async () => {
  f.ask.mockResolvedValueOnce({ status: "already_received" });
  await render(); type("Чому?"); await press("Надіслати"); await pass(30_000);
  expect(f.ask).toHaveBeenCalledOnce(); expect(box.textContent).toContain("відповідь загубилася");
  await press("Запитати ще раз");
  expect(f.ask.mock.calls[1]![0].turnId).not.toBe(f.ask.mock.calls[0]![0].turnId);
});
it("offers another try at once when the server says there will be no answer", async () => {
  f.ask.mockResolvedValueOnce({ status: "not_answered" }).mockResolvedValueOnce({ status: "not_answered", reason: "budget" });
  await render(); type("Чому?"); await press("Надіслати");
  expect(box.textContent).toContain("відповідь загубилася"); await press("Запитати ще раз");
  expect(box.textContent).toContain("відпочиває"); expect(f.ask.mock.calls[1]![0].turnId).not.toBe(f.ask.mock.calls[0]![0].turnId);
});
it("after leaving mid-answer finds it on return without asking again", async () => {
  f.ask.mockReturnValue(new Promise(() => {}));
  await render(); type("Чому?"); await press("Надіслати");
  f.history.mockResolvedValue({ status: "ok", messages: [m("c", "child", "Чому?", 2), m("a", "ai", "Бо так.", 3)] });
  await again();
  expect(box.textContent).toContain("Бо так."); expect(f.ask).toHaveBeenCalledOnce(); expect(find("Надіслати")!.textContent).toBe("Надіслати");
});
it("an updated lesson keeps her words and offers to reopen", async () => {
  f.ask.mockResolvedValue({ status: "content_changed" });
  await render(); type("Чому?"); await press("Надіслати");
  expect(box.textContent).toContain("оновили"); expect(JSON.parse(sessionStorage.getItem("lesson-hub-draft:k")!)).toEqual({ text: "Чому?", sent: null });
});
it("shows nothing from the screen when access is gone", async () => {
  f.history.mockResolvedValueOnce({ status: "ok", messages: [m("a", "ai", "Таємниця", 1)] }).mockResolvedValue({ status: "unavailable" });
  f.ask.mockResolvedValue({ status: "unavailable" });
  await render(); expect(box.textContent).toContain("Таємниця"); await press("Наведи приклад");
  expect(box.textContent).not.toContain("Таємниця"); expect(box.textContent).toContain("збережено");
});
it("opens with the last exchange and shows the rest on request", async () => {
  f.history.mockResolvedValue({ status: "ok", messages: [m("c1", "child", "Перше", 1), m("a1", "ai", "Один", 2), m("c2", "child", "Друге", 3), m("a2", "ai", "Два", 4)] });
  await render(); expect(box.textContent).not.toContain("Один"); expect(box.textContent).toContain("Два");
  await press("попередню розмову"); expect(box.textContent).toContain("Один");
});
it("a spoken answer that came after she left the voice joins the history without sound", async () => {
  await render(); await press("Поговорити"); const voice = f.voice!;
  await press("Написати"); f.history.mockResolvedValue({ status: "ok", messages: [m("c", "child", "Що це?", 2), m("a", "ai", "Дріб.", 3)] });
  act(() => voice.onUnfinished("interrupted")); await pass(3_000);
  expect(box.textContent).toContain("Дріб."); expect(find("Послухати ще раз")).toBeUndefined();
  const reads = f.history.mock.calls.length; await pass(60_000); expect(f.history).toHaveBeenCalledTimes(reads);
});
it("reveals a long answer step by step", async () => {
  f.ask.mockResolvedValue({ status: "ok", message: m("a", "ai", ["А".repeat(500), "Б".repeat(500)].join("\n\n"), 3) });
  await render(); await press("Поясни простіше");
  expect(box.textContent).not.toContain("БББ"); await press("Далі"); expect(box.textContent).toContain("БББ");
});

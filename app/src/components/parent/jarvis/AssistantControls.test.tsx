// @vitest-environment jsdom
import { act, StrictMode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AssistantControls } from "./AssistantControls";
import { Composer } from "./Composer";

const start = vi.hoisted(() => vi.fn());
vi.mock("./Name", () => ({ useJarvisName: () => "Міа" }));
vi.mock("./JarvisFace", () => ({ JarvisAvatar: () => null }));
vi.mock("./AskJarvis", () => ({
  AskJarvis: ({ voiceButton }: { voiceButton: RefObject<HTMLButtonElement | null> }) =>
    <button ref={voiceButton} onClick={start}>Голосова розмова</button>,
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  start.mockClear();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("starts once in the same gesture, even under StrictMode", () => {
  act(() => root.render(<StrictMode><AssistantControls /></StrictMode>));
  expect(start).not.toHaveBeenCalled();
  act(() => {
    host.querySelector("button")!.click();
    expect(host.querySelector("dialog")?.open).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
  });
  expect(start).toHaveBeenCalledTimes(1);
});

it("asks for the device voices before the first tap", () => {
  const getVoices = vi.fn(() => []);
  vi.stubGlobal("speechSynthesis", { getVoices });
  act(() => root.render(<AssistantControls />));
  expect(getVoices).toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it("a custom launcher does not start the microphone", () => {
  act(() => root.render(<AssistantControls>Відкрити</AssistantControls>));
  act(() => host.querySelector("button")!.click());
  expect(start).not.toHaveBeenCalled();
});

it("uses conversation only on an empty field with an explicit handler", () => {
  const toggle = vi.fn();
  const send = vi.fn();
  const voice = { available: true, listening: false, heard: "", problem: null, toggle, listen: vi.fn(), cancel: vi.fn() };
  function tap(text: string, onTalk?: () => void) {
    act(() => root.render(<Composer text={text} onText={vi.fn()} onSend={send} placeholder="" voice={voice} onTalk={onTalk} />));
    act(() => host.querySelector("button")!.click());
  }
  tap("", start);
  tap("Чернетка", start);
  tap("");
  expect(start).toHaveBeenCalledTimes(1);
  expect(toggle).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
});

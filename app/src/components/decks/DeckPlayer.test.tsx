// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DeckPlayer, SLIDE_BREATH_MS } from "./DeckPlayer";

const explain = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/deck-explain", () => ({ explainDeckSlide: explain }));

vi.mock("@/components/child/pdfEngine", () => ({
  loadPdfDocument: async () => ({}),
  renderPdfPage: async () => {},
  isRenderCancelledError: () => false,
}));

it("replaces the current slide and narration for next, previous, jump and automatic advance", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const container = document.createElement("div");
  const root = createRoot(container);
  function checkSlide(number: number) {
    expect(container.querySelectorAll("canvas")).toHaveLength(1);
    expect(container.querySelector("canvas")?.getAttribute("aria-label")).toBe(`Слайд ${number}`);
    expect(container.querySelectorAll("audio")).toHaveLength(1);
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(`/api/presentations/deck/${number}.mp3`);
  }
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А", "Б", "В", "Г"]} />));
    const [previous, next] = container.querySelectorAll("nav button");
    checkSlide(1);
    // The «loading» cover disappears once the slide is drawn (2026-12-16 black box).
    expect(container.textContent).not.toContain("Завантажую слайд");
    await act(async () => (next as HTMLButtonElement).click());
    checkSlide(2);
    await act(async () => (previous as HTMLButtonElement).click());
    checkSlide(1);
    const dot = container.querySelector<HTMLButtonElement>("button[data-slide='2']")!;
    expect(dot.getAttribute("aria-label")).toBe("Перейти до слайда 3");
    await act(async () => dot.click());
    checkSlide(3);
    await act(async () => container.querySelector("audio")!.dispatchEvent(new Event("ended")));
    // A short breath before the next slide, so the sentence is not cut off (D-147).
    checkSlide(3);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, SLIDE_BREATH_MS + 50)); });
    checkSlide(4);
    expect((next as HTMLButtonElement).disabled).toBe(true);
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("fills the screen without cropping and refreshes a narration link that stopped working", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А", "Б"]} />));
    const section = container.querySelector("section")!;
    const canvas = container.querySelector("canvas")!;
    expect(canvas.className).toContain("object-contain");
    expect(canvas.className).toContain("absolute inset-0");
    const fullButton = [...container.querySelectorAll("nav button")].find(b => b.textContent === "Повний екран") as HTMLButtonElement;
    // jsdom has no Fullscreen API, like iPhone Safari: the in-page fallback is used.
    await act(async () => fullButton.click());
    expect(section.className).toContain("fixed inset-0");
    expect(canvas.parentElement!.className).toContain("flex-1");
    expect(container.querySelector("details")).toBeNull();
    expect(fullButton.getAttribute("aria-label")).toBe("Вийти з повного екрана");
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(section.className).not.toContain("fixed");

    const audio = () => container.querySelector("audio")!;
    await act(async () => audio().dispatchEvent(new Event("error")));
    expect(audio().getAttribute("src")).toBe("/api/presentations/deck/1.mp3?try=1");
    expect(container.querySelector("[role=alert]")).toBeNull();
    await act(async () => audio().dispatchEvent(new Event("error")));
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Не вдалося завантажити озвучення.");
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("pauses on the current slide and shows its separate explanation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  explain.mockResolvedValue({ explanation: "Мультимедіа поєднує зображення і звук." });
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["Перший", "Другий"]} />));
    await act(async () => { container.querySelectorAll("nav button")[1]!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    pause.mockClear();
    const button = [...container.querySelectorAll("nav button")].find(item => item.textContent === "Пояснити")!;
    await act(async () => { button.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(pause).toHaveBeenCalledOnce();
    expect(explain).toHaveBeenCalledWith("deck", 1, false);
    expect(container.querySelector("canvas")?.getAttribute("aria-label")).toBe("Слайд 2");
    expect(container.querySelector("input[type=checkbox]")).toHaveProperty("checked", false);
    expect(container.textContent).toContain("Мультимедіа поєднує зображення і звук.");
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("keeps the volume the listener chose for the next slides and the next visit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  localStorage.clear();
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А", "Б", "В"]} />));
    const first = container.querySelector("audio")!;
    expect(first.volume).toBe(1);
    await act(async () => { first.volume = 0.3; first.dispatchEvent(new Event("volumechange")); });
    const next = container.querySelectorAll("nav button")[1] as HTMLButtonElement;
    await act(async () => next.click());
    const second = container.querySelector("audio")!;
    expect(second).not.toBe(first);
    expect(second.volume).toBeCloseTo(0.3);
    await act(async () => root.unmount());
    const again = createRoot(container);
    await act(async () => again.render(<DeckPlayer id="deck" scripts={["А", "Б", "В"]} />));
    expect(container.querySelector("audio")!.volume).toBeCloseTo(0.3);
    await act(async () => again.unmount());
  } finally {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("shows a loading cover instead of a bare black box while the slide is on its way", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const engine = await import("@/components/child/pdfEngine");
  vi.spyOn(engine, "loadPdfDocument").mockReturnValue(new Promise(() => {}) as never);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А"]} />));
    expect(container.textContent).toContain("Завантажую слайд…");
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("opens at the saved slide, reports slides and tells when the last one was heard", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const container = document.createElement("div"), root = createRoot(container), onSlide = vi.fn(), onFinished = vi.fn();
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А", "Б", "В"]} start={1} onSlide={onSlide} onFinished={onFinished} />));
    expect(container.querySelector("canvas")?.getAttribute("aria-label")).toBe("Слайд 2");
    await act(async () => container.querySelectorAll<HTMLButtonElement>("nav button")[1]!.click());
    expect(onSlide.mock.calls).toEqual([[1], [2]]);
    expect(onFinished).not.toHaveBeenCalled();
    await act(async () => container.querySelector("audio")!.dispatchEvent(new Event("ended")));
    expect(onFinished).toHaveBeenCalledOnce();
  } finally { act(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});

it("reports only what was really played: no jump, no repeat of a report, the place after a slide change", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container), heard = vi.fn();
  const audio = () => container.querySelector("audio")!;
  const at = async (seconds: number, ...events: string[]) => {
    Object.defineProperty(audio(), "currentTime", { value: seconds, writable: true, configurable: true });
    for (const event of events) await act(async () => { audio().dispatchEvent(new Event(event)); });
  };
  const seeking = (value: boolean) => Object.defineProperty(audio(), "seeking", { value, configurable: true });
  const parts = () => heard.mock.calls.map(([h]) => [h.slide, h.fromMs / 1000, h.toMs / 1000]);
  try {
    await act(async () => root.render(<DeckPlayer id="deck" scripts={["А", "Б"]} startMs={5000} onPlayback={heard} />));
    await at(0, "loadedmetadata");
    expect(audio().currentTime).toBe(5);
    await at(5, "seeked");
    expect(heard).not.toHaveBeenCalled(); // only opening the lesson claims nothing
    Object.defineProperty(audio(), "paused", { value: false, configurable: true });
    await at(5, "play"); await at(9, "timeupdate"); await at(15.2, "timeupdate"); await at(17, "timeupdate");
    seeking(true); await at(60, "seeking", "timeupdate"); seeking(false); await at(60, "seeked");
    await at(63, "timeupdate", "pause");
    expect(parts()).toEqual([[0, 5, 5], [0, 5, 15.2], [0, 15.2, 17], [0, 60, 63]]);
    heard.mockClear();
    await at(63, "play"); await at(65, "timeupdate");
    await act(async () => container.querySelector<HTMLButtonElement>("button[data-slide='1']")!.click());
    expect(parts()).toEqual([[0, 63, 63], [0, 63, 65], [1, 0, 0]]);
    // She changed the slide herself, but nobody pressed play: an unattended player claims nothing.
    expect(heard.mock.calls.map(([h]) => !!h.started)).toEqual([false, false, true]);
    heard.mockClear();
    await at(0, "play"); await at(3, "timeupdate");
    act(() => root.unmount());
    expect(parts()).toEqual([[1, 0, 0], [1, 0, 3]]);
  } finally {
    act(() => root.unmount()); container.remove();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
});

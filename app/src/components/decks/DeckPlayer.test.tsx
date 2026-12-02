// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DeckPlayer, SLIDE_BREATH_MS } from "./DeckPlayer";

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
    await act(async () => (next as HTMLButtonElement).click());
    checkSlide(2);
    await act(async () => (previous as HTMLButtonElement).click());
    checkSlide(1);
    const select = container.querySelector("select")!;
    await act(async () => {
      select.value = "2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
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

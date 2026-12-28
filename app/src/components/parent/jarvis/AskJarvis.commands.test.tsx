// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskJarvis } from "./AskJarvis";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/brainstorm", () => ({ createBrainstormAction: create, discussFromVoice: vi.fn() }));
vi.mock("@/app/actions/jarvis-task", () => ({ createTaskAction: vi.fn(), startTaskAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-dev", () => ({ orderDevAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), redirect: vi.fn() }));
vi.mock("@/app/actions/mia-archive", () => ({ readVoice: vi.fn(), rememberVoice: vi.fn() }));
vi.mock("@/app/actions/youtube", () => ({ makeNewsIssueNow: vi.fn() }));
vi.mock("@/app/actions/mia-report", () => ({ channelReport: vi.fn() }));
vi.mock("./useVoice", () => ({ useSpeech: () => ({ available: false, stop: vi.fn() }), useDictation: () => ({ available: false, listening: false }) }));

it("keeps navigation local until the parent explicitly opts into discussion", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<AskJarvis />); });
    const input = host.querySelector("textarea")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(input, "Відкрий YouTube");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    expect(host.querySelector('a[href="/parent/youtube"]')).not.toBeNull();
    expect(create).not.toHaveBeenCalled();
    await act(async () => {
      [...host.querySelectorAll("button")].find(b => b.textContent === "Це тема для обговорення")!.click();
    });
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Надіслати"]')?.disabled).toBe(false);
    expect(host.querySelector("textarea")!.value).toBe("Відкрий YouTube");
    expect(create).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});


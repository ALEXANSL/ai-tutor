// @vitest-environment jsdom
import { channelReport } from "@/app/actions/mia-report";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskJarvis } from "./AskJarvis";

const voice = vi.hoisted(() => ({ hear: undefined as ((words: string) => void) | undefined, push: vi.fn(), online: vi.fn() }));
vi.mock("@/app/actions/brainstorm", () => ({ createBrainstormAction: vi.fn(), discussFromVoice: vi.fn() }));
vi.mock("@/app/actions/jarvis-task", () => ({ createTaskAction: vi.fn(), startTaskAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-dev", () => ({ orderDevAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: voice.push }), redirect: vi.fn() }));
vi.mock("@/app/actions/mia-archive", () => ({ readVoice: vi.fn(async () => []), rememberVoice: vi.fn(async () => true) }));
vi.mock("@/app/actions/youtube", () => ({ makeNewsIssueNow: vi.fn() }));
vi.mock("@/app/actions/mia-report", () => ({ channelReport: vi.fn() }));
vi.mock("@/components/homework/ListenButton", async original => ({ ...await original<object>(), ukrainian: () => undefined }));
vi.mock("./useVoice", () => {
  const speech = { available: false, speaking: false, stop: vi.fn(), say: vi.fn(), sayOnline: voice.online };
  const dictation = { available: true, listening: false, heard: "", problem: null, cancel: vi.fn(), listen: (hear: (words: string) => void) => { voice.hear = hear; } };
  return { readingPause: () => 0, useSpeech: () => speech, useDictation: () => dictation };
});

it("speaks online without a Ukrainian voice, keeps channel numbers on screen, and goes on in text after a refusal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let heard = true;
  voice.online.mockImplementation((_: string, done?: (ok: boolean) => void) => { queueMicrotask(() => done?.(heard)); });
  vi.mocked(channelReport).mockResolvedValue({ text: "Дитячий канал: 321 перегляд.", told: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const say = async (words: string) => {
    const hear = voice.hear!;
    voice.hear = undefined;
    await act(async () => { hear(words); });
    await vi.waitFor(async () => { await settle(); expect(voice.hear).toBeDefined(); }, 8000);
  };
  const spoken = () => voice.online.mock.calls.map(call => String(call[0]));
  try {
    await act(async () => { root.render(<AskJarvis />); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Голосова розмова")!.click(); });
    await settle();
    expect(spoken()[0]).toMatch(/Привіт|Вітаю/u);
    await say("Статистика каналів за тиждень");
    expect(host.textContent).toContain("321 перегляд");
    expect(spoken()).toContain("Показую числа на екрані.");
    expect(spoken().join(" ")).not.toContain("321");
    heard = false;
    await say("Дякую");
    const asked = voice.online.mock.calls.length;
    expect(host.textContent).toContain("Онлайн-голос зараз недоступний");
    await say("Дякую");
    expect(voice.online).toHaveBeenCalledTimes(asked);
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  }
}, 20_000);

// @vitest-environment jsdom
import { channelReport } from "@/app/actions/mia-report";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskJarvis } from "./AskJarvis";
import { MiaWebProvider } from "./MiaWebAvailability";

const voice = vi.hoisted(() => ({ hear: undefined as ((words: string) => void) | undefined, push: vi.fn() }));
vi.mock("@/app/actions/mia-courses", () => ({ readMiaCourses: vi.fn() }));
vi.mock("@/app/actions/mia-memory", () => ({ readMiaDecisions: vi.fn() }));
vi.mock("@/app/actions/brainstorm", () => ({ createBrainstormAction: vi.fn(), discussFromVoice: vi.fn() }));
vi.mock("@/app/actions/jarvis-task", () => ({ createTaskAction: vi.fn(), startTaskAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-dev", () => ({ orderDevAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: voice.push }), redirect: vi.fn() }));
vi.mock("@/app/actions/mia-archive", () => ({ readVoice: vi.fn(async () => []), rememberVoice: vi.fn(async () => true) }));
vi.mock("@/app/actions/youtube", () => ({ makeNewsIssueNow: vi.fn() }));
vi.mock("@/app/actions/mia-report", () => ({ channelReport: vi.fn() }));
vi.mock("@/components/homework/ListenButton", async original => ({ ...await original<object>(), ukrainian: () => ({}) }));
vi.mock("./useVoice", () => {
  const speech = { available: true, speaking: false, stop: vi.fn(), say: (_: string, done?: (ok: boolean) => void) => { queueMicrotask(() => done?.(true)); } };
  const dictation = { available: true, listening: false, heard: "", problem: null, cancel: vi.fn(), listen: (hear: (words: string) => void) => { voice.hear = hear; } };
  return { readingPause: () => 0, useSpeech: () => speech, useDictation: () => dictation };
});

it("opens the offered screen by voice after the numbers could not be read twice", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(channelReport).mockResolvedValue({ text: "Google не відповів.", told: false });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const say = async (words: string) => {
    const hear = voice.hear!;
    voice.hear = undefined;
    await act(async () => { hear(words); });
    await vi.waitFor(async () => { await settle(); if (!voice.push.mock.calls.length) expect(voice.hear).toBeDefined(); }, 8000);
  };
  try {
    await act(async () => { root.render(<AskJarvis />); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Голосова розмова")!.click(); });
    await settle();
    await say("Скільки переглядів на каналах");
    await say("Скільки переглядів на каналах");
    expect(host.textContent).toContain("Відкрити?");
    await say("так");
    expect(host.textContent).toContain("перейти без збереження");
    await say("перейти без збереження");
    expect(voice.push).toHaveBeenCalledWith("/parent/youtube-growth");
    expect(channelReport).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  }
}, 20_000);

it("asks for spoken consent, declines locally, and requests distinct consent for a follow-up", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.hear = undefined;
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () =>
    Response.json({ reply: "Демонстраційний прогноз", sources: ["https://example.org/news"], checkedAt: "2026-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"), root = createRoot(host);
  document.body.append(host);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const say = async (words: string) => {
    await vi.waitFor(async () => { await settle(); expect(voice.hear).toBeDefined(); }, 8000);
    const hear = voice.hear!;
    voice.hear = undefined;
    await act(async () => { hear(words); });
    await vi.waitFor(async () => { await settle(); expect(voice.hear).toBeDefined(); }, 8000);
  };
  try {
    await act(async () => { root.render(<MiaWebProvider enabled><AskJarvis /></MiaWebProvider>); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Голосова розмова")!.click(); });
    await say("Яка погода у Києві?");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Запит піде в OpenAI");
    expect(fetcher).not.toHaveBeenCalled();
    await say("ні");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("не шукатиму");
    expect(fetcher).not.toHaveBeenCalled();
    await say("Яка погода у Києві?");
    await say("так");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toMatchObject({
      web: true, webConsent: true, memory: [], question: "Яка погода у Києві?",
    });
    await say("А завтра?");
    expect(fetcher).toHaveBeenCalledTimes(1);
    await say("так");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetcher.mock.calls[1]![1].body))).toMatchObject({
      web: true, webConsent: true, memory: [], question: expect.stringMatching(/Києві.*завтра/u),
    });
  } finally { await act(async () => { root.unmount(); }); host.remove(); vi.unstubAllGlobals(); }
}, 25_000);

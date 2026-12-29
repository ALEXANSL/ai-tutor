// @vitest-environment jsdom
import { readMiaCourses } from "@/app/actions/mia-courses";
import { channelReport } from "@/app/actions/mia-report";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskJarvis } from "./AskJarvis";
import { MiaWebProvider } from "./MiaWebAvailability";

vi.mock("@/app/actions/mia-courses", () => ({ readMiaCourses: vi.fn() }));
vi.mock("@/app/actions/mia-memory", () => ({ readMiaDecisions: vi.fn() }));
const create = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/brainstorm", () => ({ createBrainstormAction: create, discussFromVoice: vi.fn() }));
vi.mock("@/app/actions/jarvis-task", () => ({ createTaskAction: vi.fn(), startTaskAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-dev", () => ({ orderDevAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), redirect: vi.fn() }));
vi.mock("@/app/actions/mia-archive", () => ({ readVoice: vi.fn(), rememberVoice: vi.fn() }));
vi.mock("@/app/actions/youtube", () => ({ makeNewsIssueNow: vi.fn() }));
vi.mock("@/app/actions/mia-report", () => ({ channelReport: vi.fn() }));
vi.mock("./useVoice", () => {
  const speech = { available: false, stop: vi.fn() }, dictation = { available: false, listening: false };
  return { useSpeech: () => speech, useDictation: () => dictation };
});

it("keeps course questions local and shows verified links for a public query only", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () => Response.json({
    reply: "Демонстраційний прогноз", sources: ["https://example.org/news"], checkedAt: "2026-01-01T00:00:00Z",
  }));
  vi.stubGlobal("fetch", fetcher);
  vi.mocked(readMiaCourses).mockResolvedValue("Демо курс: завантажено 2 з 3.");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<AskJarvis />); });
    const ask = async (words: string) => {
      const input = host.querySelector("textarea")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, words);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })); });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    };
    await ask("Які плани на наступний дорослий курс?");
    expect(host.textContent).toContain("ChatGPT Middle");
    await ask("Який курс уже опубліковано на YouTube?");
    expect(readMiaCourses).toHaveBeenCalledWith(true);
    expect(host.textContent).toContain("завантажено 2 з 3");
    expect(fetcher).not.toHaveBeenCalled();
    await ask("Яка погода у Києві?");
    expect(fetcher).not.toHaveBeenCalled();
    expect(host.querySelector('input[aria-label="Вебпошук"]')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).not.toContain("перемикач");
    await act(async () => { root.render(<MiaWebProvider enabled><AskJarvis /></MiaWebProvider>); });
    await ask("Яка погода у Києві?");
    expect(fetcher).not.toHaveBeenCalled();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("перемикач");
    await act(async () => { host.querySelector<HTMLInputElement>('input[aria-label="Вебпошук"]')!.click(); });
    await ask("Яка погода у Києві?");
    expect(host.querySelector('a[href="https://example.org/news"]')).not.toBeNull();
    await ask("А завтра?");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetcher.mock.calls[1]![1].body))).toMatchObject({
      web: true, memory: [], question: expect.stringMatching(/Києві.*завтра/u),
    });
    await ask("Що вже зроблено в додатку?");
    expect(host.textContent).toContain("Бібліотека");
    expect(host.querySelector('a[href="https://example.org/news"]')).toBeNull();
    vi.mocked(readMiaCourses).mockClear();
    await ask("Онови дорослий курс про ChatGPT");
    expect(readMiaCourses).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Онови дорослий курс про ChatGPT");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Перевір запит");
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  }
});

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


it("answers with the channel statistics and gives the next part when asked again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(channelReport).mockReset()
    .mockResolvedValueOnce({ text: "Google не відповів.", told: false })
    .mockResolvedValueOnce({ text: "Дитячий канал: 120 переглядів.", told: true }).mockResolvedValueOnce({ text: "Найбільше дивилися: «Дроби».", told: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<AskJarvis />); });
    const ask = async (words: string) => {
      const input = host.querySelector("textarea")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, words);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })); });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    };
    await ask("Звіт про канали та статистику");
    expect(host.textContent).toContain("Google не відповів.");
    expect(host.textContent).not.toContain("Можу ще розповісти");
    await ask("Звіт про канали та статистику");
    expect(host.textContent).toContain("120 переглядів");
    await ask("Звіт про канали та статистику");
    expect(host.textContent).toContain("«Дроби»");
    expect(vi.mocked(channelReport).mock.calls.map(([ask]) => ask.focus)).toEqual(["summary", "summary", "top"]);
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("offers the screen when the numbers cannot be read again and again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(channelReport).mockReset()
    .mockResolvedValue({ text: "Google не відповів.", told: false });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<AskJarvis />); });
    const ask = async (words: string) => {
      const input = host.querySelector("textarea")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, words);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })); });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    };
    await ask("Скільки переглядів на каналах?");
    expect(host.textContent).toContain("Google не відповів.");
    expect(host.querySelector('a[href="/parent/youtube-growth"]')).toBeNull();
    await ask("Скільки переглядів на каналах?");
    expect(host.textContent).toContain("досі не читаються");
    expect(host.querySelector('a[href="/parent/youtube-growth"]')).not.toBeNull();
    await ask("Скільки переглядів на каналах?");
    expect(host.textContent).toContain("Поки без змін");
    vi.mocked(channelReport).mockResolvedValue({ text: "Дитячий канал: 120 переглядів.", told: true });
    await ask("Скільки переглядів на каналах?");
    expect(host.textContent).toContain("120 переглядів");
    await ask("Скільки переглядів на каналах?");
    expect(host.textContent).toContain("Або скажи «повтори»");
    expect(channelReport).toHaveBeenCalledTimes(4);
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  }
});

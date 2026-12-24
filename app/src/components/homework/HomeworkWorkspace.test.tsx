// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/components/shared/LessonText", () => ({ LessonText: ({ text }: { text: string }) => <span>{text}</span> }));
import type { HomeworkView } from "@/lib/homework";
import { HomeworkWorkspace } from "./HomeworkWorkspace";
let root: Root, box: HTMLDivElement;
const fetched = vi.fn();
const work = (id: string, assignmentId?: string, assignmentText?: string) => ({ id, work: { version: 1, revision: 1, assignmentId, assignmentText, title: `Робота ${id}`, state: "ready", format: "chat", turns: [], result: null, error: null, updatedAt: "2026-12-23T10:00:00Z" } }) as unknown as HomeworkView;
const works = [work("one", "a1", "Стара"), work("two", "a2", "Та сама"), work("three")];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); fetched.mockReset().mockResolvedValue({ ok: false, json: async () => ({ message: "стоп" }) }); vi.stubGlobal("fetch", fetched); box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); });
const press = async (text: string) => { await act(async () => { [...box.querySelectorAll("button")].find(b => b.textContent?.includes(text))!.click(); }); };

it("shows a changed condition for any school work opened from the list and starts the new one for that task (Q24)", async () => {
  act(() => root.render(<HomeworkWorkspace help target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={works} assignments={{ a1: { text: "Нова", prompt: "Зроби: Нова" }, a2: { text: "Та сама", prompt: "p" } }} />));
  expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота two"); expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота three"); expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота one"); expect(box.textContent).toContain("У школі оновили умову");
  await press("Почати за новою умовою");
  expect(box.querySelector("textarea")!.value).toBe("Зроби: Нова");
  await press("Потрібна готова робота"); await press("Підготувати");
  const sent = fetched.mock.calls.find(call => call[1]?.method === "POST")![1].body as FormData;
  expect(JSON.parse(String(sent.get("command")))).toMatchObject({ assignmentId: "a1", revision: 0, intent: "make" });
});

const command = () => JSON.parse(String((fetched.mock.calls.filter(call => call[1]?.method === "POST").at(-1)![1].body as FormData).get("command")));
const type = async (value: string) => { await act(async () => { const area = box.querySelector("textarea")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value); area.dispatchEvent(new Event("input", { bubbles: true })); }); };
const explained = { ...work("ex"), work: { ...work("ex").work, turns: [{ requestId: "r", question: "Задача про дроби", intent: "explain", format: "chat", pages: [], files: [], answer: "Почни з першого кроку", at: "2026-12-24T10:00:00Z" }] } } as HomeworkView;

it("offers the explanation first for a new task and leaves the finished work one press away", async () => {
  act(() => root.render(<HomeworkWorkspace help target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={[]} />));
  await type("Знайди суму дробів"); await press("Поясни, як виконати"); expect(command().intent).toBe("explain");
  await press("Потрібна готова робота"); await press("Підготувати"); expect(command().intent).toBe("make");
});
it("goes on to the child's own attempt after the explanation and never replaces typed words with a preset", async () => {
  act(() => root.render(<HomeworkWorkspace help target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={[explained]} initialId="ex" />));
  expect(box.textContent).toContain("Пояснення готово"); expect(box.querySelector('[aria-pressed="true"]')!.textContent).toBe("Перевір мою спробу");
  await press("Схожий приклад"); expect(box.querySelector("textarea")!.value).toContain("схожий приклад");
  await press("Перевір мою спробу"); expect(box.querySelector("textarea")!.value).toBe("");
  await type("Моя відповідь 5/6"); await press("Схожий приклад"); expect(box.querySelector("textarea")!.value).toBe("Моя відповідь 5/6");
  await press("Перевір мою спробу"); await press("Перевірити"); expect(command()).toMatchObject({ intent: "check", id: "ex", question: "Моя відповідь 5/6" });
});
it("offers only the ordinary request while the paid help is off", async () => {
  act(() => root.render(<HomeworkWorkspace help={false} target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={[]} />));
  expect(box.textContent).not.toContain("Поясни, як виконати"); expect(box.textContent).not.toContain("Моя спроба");
  await type("Знайди суму дробів"); await press("Підготувати"); expect(command().intent).toBe("make");
  act(() => root.unmount()); root = createRoot(box);
  act(() => root.render(<HomeworkWorkspace help={false} target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={[explained]} initialId="ex" />));
  expect(box.textContent).not.toContain("Перевір мою спробу");
});
it("shows the parent's steps before a finished work and opens it when they are done (T23)", async () => {
  const render = (gate: object, initial: HomeworkView[] = []) => act(() => root.render(<HomeworkWorkspace key={JSON.stringify([gate, initial])} help gate={gate} target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={initial} initialId={initial[0]?.id} />));
  const submit = () => box.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  render({ mission: { deckId: "d", left: 2 }, attempt: true }); await type("Знайди суму дробів");
  expect(box.textContent).not.toContain("Що зробити спершу"); expect(submit().disabled).toBe(false);
  await press("Потрібна готова робота"); expect(submit().disabled).toBe(true);
  expect(box.querySelector('a[href="/presentations/d"]')!.textContent).toContain("залишилося питань — 2");
  await press("Попроси пояснити"); expect(submit().disabled).toBe(false); expect(box.querySelector("textarea")!.value).toBe("Знайди суму дробів");
  render({ explain: true }, [explained]); await press("Підготувати роботу");
  expect(box.textContent).not.toContain("Що зробити спершу"); expect(submit().disabled).toBe(false);
});

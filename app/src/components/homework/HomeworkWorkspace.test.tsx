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
  act(() => root.render(<HomeworkWorkspace target={{} as never} lessonTitle="Дроби" backHref="/" pages={[]} initial={works} assignments={{ a1: { text: "Нова", prompt: "Зроби: Нова" }, a2: { text: "Та сама", prompt: "p" } }} />));
  expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота two"); expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота three"); expect(box.textContent).not.toContain("У школі оновили умову");
  await press("Робота one"); expect(box.textContent).toContain("У школі оновили умову");
  await press("Почати за новою умовою");
  expect(box.querySelector("textarea")!.value).toBe("Зроби: Нова");
  await press("Надіслати репетитору");
  const sent = fetched.mock.calls.find(call => call[1]?.method === "POST")![1].body as FormData;
  expect(JSON.parse(String(sent.get("command")))).toMatchObject({ assignmentId: "a1", revision: 0 });
});

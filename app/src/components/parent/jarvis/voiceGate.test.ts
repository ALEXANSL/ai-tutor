import { expect, it } from "vitest";
import { acceptVoiceDraft, initialGate as idle, voiceGate } from "./voiceGate";
it("separates text, close, and ordinary phrases", () => {
  expect(voiceGate(idle, "Міа, заверши голосовий чат!")).toBe("text");
  expect(voiceGate(idle, "Завершити розмову")).toBe("close");
  expect(voiceGate(idle, "Закрий Джарвіс")).toBe("close");
  expect(voiceGate(idle, "Як завершити розмову?")).toEqual({
    send: "Як завершити розмову?",
  });
});
it("holds dictation through pauses and requires a separate addressed command", () => {
  const start = { paused: false, draft: "" };
  expect(voiceGate(idle, "Дослухай до кінця")).toEqual(start);
  expect(voiceGate(start, "Міа, оброби")).toEqual(start);
  const first = { ...start, draft: "Створи курс" };
  expect(voiceGate(start, "Створи курс")).toEqual(first);
  const pause = { ...first, paused: true };
  expect(voiceGate(first, "Помовч")).toEqual(pause);
  expect(voiceGate(pause, "Мія, оброби")).toEqual(pause);
  expect(voiceGate(pause, "сторонні слова")).toEqual(pause);
  expect(voiceGate(pause, "Продовжити")).toEqual(first);
  const full = { ...first, draft: "Створи курс про паузу" };
  expect(voiceGate(first, "про паузу")).toEqual(full);
  expect(voiceGate(full, "Міа, оброби!")).toEqual({ send: full.draft });
  expect(voiceGate(full, "Міа, скасуй диктування")).toEqual(idle);
});

it("retains the entire long task for review instead of truncating it",()=>{
 const draft="Дослідити попит. ".repeat(110);
 expect(voiceGate({paused:false,draft},"Міа, оброби")).toEqual({send:draft});
});

it("clears accepted dictation from both pending and reopen recovery, but leaves unrelated text alone", () => {
  const submitting = { current: "Знайди підручник" };
  const recovery = { current: submitting.current };
  acceptVoiceDraft(submitting, recovery);
  expect(submitting.current).toBe("");
  expect(recovery.current).toBe("");
  recovery.current = "Нове незбережене завдання";
  acceptVoiceDraft(submitting, recovery);
  expect(recovery.current).toBe("Нове незбережене завдання");
  const standalone = { current: "Текст" };
  acceptVoiceDraft(standalone);
  expect(standalone.current).toBe("");
});

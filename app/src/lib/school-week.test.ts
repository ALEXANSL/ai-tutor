import { expect, it } from "vitest";
import { schoolPrepRequest, schoolWeek, weekMonday } from "./school-week";
import { studioRequestSchema } from "./studio";
import type { SchoolEntryView, SchoolSource } from "./eschool";

let n = 0;
function view(source: Partial<SchoolSource>, extra: Partial<SchoolEntryView["entry"]> = {}): SchoolEntryView {
  n += 1;
  const full: SchoolSource = { externalId: `lesson:${n}`, kind: "lesson", appointmentId: n, subjectExternalId: 1, subject: "Математика", lessonDate: "2026-12-01", dueDate: null, topic: "", text: "", attachments: 0, cancelled: false, ...source };
  return { id: `id-${n}`, entry: { version: 1, revision: 0, childId: "c", identity: { schoolId: 1, pupilId: 1, classLabel: "6-А" }, source: full, capturedAt: "", syncedAt: "", status: "todo", changed: false, subjectId: null, topicId: null, lessonHref: null, workHref: null, ...extra } };
}
const subject = "55555555-5555-4555-8555-555555555555", topic = "66666666-6666-4666-8666-666666666666";

const entries = [
  view({ lessonDate: "2026-11-27", subject: "Історія", subjectExternalId: 3 }),
  view({ lessonDate: "2026-12-01", topic: "Дроби", schedule: { number: 1, start: "08:00", room: null } }),
  view({ lessonDate: "2026-12-02", subject: "Історія", subjectExternalId: 3, topic: "Афіни" }),
  view({ kind: "homework", lessonDate: "2026-11-27", dueDate: "2026-12-01", text: "№ 245" }),
  view({ kind: "homework", lessonDate: "2026-11-27", dueDate: "2026-12-03", subject: "Англійська", subjectExternalId: 5, text: "Ex. 3" }),
  view({ lessonDate: "2026-12-08", subject: "Історія", subjectExternalId: 3 }),
];

it("starts the week on Monday and shows every day with lessons or homework due", () => {
  expect(weekMonday("2026-12-03")).toBe("2026-11-30");
  expect(weekMonday("2026-11-30")).toBe("2026-11-30");
  const week = schoolWeek(entries, null, "2026-11-30");
  expect(week.monday).toBe("2026-11-30");
  expect(week.days.map(day => day.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  expect(week.days[0]!.lessons[0]!.homework.map(item => item.entry.source.text)).toEqual(["№ 245"]);
  expect(week.days[2]!.unscheduled.map(item => item.entry.source.text)).toEqual(["Ex. 3"]);
  expect(week.previous).toBe("2026-11-23"); expect(week.next).toBe("2026-12-07");
  expect(schoolWeek(entries, "2026-12-09", "2026-11-30").days.map(day => day.date)).toEqual(["2026-12-08"]);
});

it("asks for a full 10–13 minute lesson with the homework explained and the parent's wish", () => {
  const [lesson, homework] = [entries[1]!.entry, entries[3]!.entry];
  const request = studioRequestSchema.parse(schoolPrepRequest(lesson, [homework], { wish: "Більше задач", narratedDeck: true, budgetUsd: 3, grade: 6, subjectId: subject }));
  expect(request).toMatchObject({ mode: "course", subjectId: subject, materialId: null, lessonCount: 1, minutes: 12, narratedDeck: true, title: "Математика: Дроби + ДЗ" });
  expect(request.idea).toContain("тривалість визначає тема");
  expect(request.idea).toContain("підручник");
  expect(request.idea).toContain("№ 245");
  expect(request.idea).toContain("Готових відповідей до самого завдання не давай");
  expect(request.idea).toContain("Побажання тата до цього уроку:\nБільше задач");
});

it("extends an already prepared lesson and explains homework alone when there is no lesson", () => {
  const lesson = { ...entries[2]!.entry, subjectId: subject };
  const extended = studioRequestSchema.parse(schoolPrepRequest(lesson, [], { wish: "", narratedDeck: false, budgetUsd: 2, grade: 6, base: { topicId: topic, title: "§12. Афіни", extend: true, predicted: false } }));
  expect(extended).toMatchObject({ mode: "extension", topicId: topic, subjectId: subject });
  expect(extended.idea).toContain("розширений урок");
  const fresh = studioRequestSchema.parse(schoolPrepRequest({ ...lesson, source: { ...lesson.source, topic: "" } }, [], { wish: "", narratedDeck: false, budgetUsd: 2, grade: 6, base: { topicId: topic, title: "§12. Афіни", extend: false, predicted: true } }));
  expect(fresh).toMatchObject({ mode: "course", topicId: null });
  expect(fresh.idea).toContain("найімовірніше, тема «§12. Афіни»");
  expect(fresh.idea).toContain("зроби новий урок");
  const only = studioRequestSchema.parse(schoolPrepRequest(null, [entries[4]!.entry], { wish: "", narratedDeck: true, budgetUsd: 2, grade: 6 }));
  expect(only).toMatchObject({ mode: "course", targetLanguage: "en", subjectId: null });
  expect(only.idea).toContain("Ex. 3");
  expect(() => schoolPrepRequest(null, [], { wish: "", narratedDeck: true, budgetUsd: 2, grade: 6 })).toThrow();
});

it("uses the homework topic when the diary lesson has none and mentions teacher files", () => {
  const lesson = { ...entries[1]!.entry, source: { ...entries[1]!.entry.source, topic: "" } };
  const homework = { ...entries[3]!.entry, source: { ...entries[3]!.entry.source, topic: "Кличний відмінок", text: "§46, вправа 7", attachments: 1 } };
  const request = schoolPrepRequest(lesson, [homework], { wish: "", narratedDeck: true, budgetUsd: 2, grade: 6, subjectId: subject });
  expect(request.title).toBe("Математика: Кличний відмінок + ДЗ");
  expect(request.idea).toContain("тема домашнього завдання до нього — «Кличний відмінок»");
  expect(request.idea).toContain("Тема: Кличний відмінок\n§46, вправа 7");
  expect(request.idea).toContain("файлів: 1");
});

import { expect, it } from "vitest";
import { weekTopicHint, type WeekBaseTopic } from "./school-week-topics";
import type { SchoolEntryView, SchoolSource } from "./eschool";

let n = 0;
function view(source: Partial<SchoolSource>, extra: Partial<SchoolEntryView["entry"]> = {}): SchoolEntryView {
  n += 1;
  const full: SchoolSource = { externalId: `lesson:${n}`, kind: "lesson", appointmentId: n, subjectExternalId: 1, subject: "Українська мова", lessonDate: "2026-12-01", dueDate: null, topic: "", text: "", attachments: 0, cancelled: false, ...source };
  return { id: `id-${n}`, entry: { version: 1, revision: 0, childId: "c", identity: { schoolId: 1, pupilId: 1, classLabel: "6-А" }, source: full, capturedAt: "", syncedAt: "", status: "todo", changed: false, subjectId: null, topicId: null, lessonHref: null, workHref: null, ...extra } };
}
const topics: WeekBaseTopic[] = [44, 45, 46, 47, 48].map(p => ({ id: `t${p}`, title: `§${p}. Тема ${p}`, pageFrom: null, pageTo: null, href: `/literature-v3/${p}` }));

it("finds the existing lesson by the diary topic, the parent's link or the homework's paragraph", () => {
  expect(weekTopicHint(view({ topic: "§45. Тема 45" }).entry, [], [], topics)).toMatchObject({ topicId: "t45", how: "matched" });
  expect(weekTopicHint(view({}, { topicId: "t47" }).entry, [], [], topics)).toMatchObject({ topicId: "t47", how: "linked" });
  const homework = view({ kind: "homework", lessonDate: "2026-11-30", dueDate: "2026-12-01", topic: "Особливості написання іменників у кличному відмінку", text: "Параграф 46, правила на стор.147. Вправа 7" });
  expect(weekTopicHint(view({}).entry, [homework.entry], [], topics)).toMatchObject({ topicId: "t46", how: "homework" });
  expect(weekTopicHint(view({}).entry, [], [], [])).toBeNull();
});

it("predicts the next lesson after the last recognised topic, one step per lesson of the subject", () => {
  const past = view({ lessonDate: "2026-11-26", topic: "§45. Тема 45" });
  const mid = view({ lessonDate: "2026-11-27" });
  const today = view({ lessonDate: "2026-12-01", schedule: { number: 2, start: null, room: null } });
  const second = view({ lessonDate: "2026-12-01", schedule: { number: 5, start: null, room: null } });
  const history = [past, mid, today, second];
  expect(weekTopicHint(today.entry, [], history, topics)).toMatchObject({ topicId: "t47", how: "predicted" });
  expect(weekTopicHint(second.entry, [], history, topics)).toMatchObject({ topicId: "t48", how: "predicted" });
  // Beyond the last lesson in the base: no guess.
  expect(weekTopicHint(view({ lessonDate: "2026-12-09" }).entry, [], [...history, view({ lessonDate: "2026-12-03" }), view({ lessonDate: "2026-12-08" })], topics)).toBeNull();
});

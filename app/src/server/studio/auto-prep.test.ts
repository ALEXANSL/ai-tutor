import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}) }));
vi.mock("@/server/eschool/store", () => ({ listSchoolEntries: vi.fn() }));
vi.mock("@/server/decks/lesson-deck", () => ({ studioDeckId: () => "deck" }));
vi.mock("./week-prep", () => ({
  entrySubjectId: (entry: { source: { subject: string } }, subjects: { id: string; name: string }[]) => subjects.find(s => s.name === entry.source.subject)?.id ?? null,
  schoolSubjects: vi.fn(), subjectBaseTopics: vi.fn(),
}));
vi.mock("./prep-queue", () => ({ savePrepQueue: vi.fn() }));
vi.mock("./store", () => ({ readStudioProject: vi.fn() }));
import { addDays, autoPrepCandidates, normalizedTopic } from "./auto-prep";
import type { SchoolEntryView } from "@/lib/eschool";

let n = 0;
function lesson(subject: string, date: string, topic: string, extra: Partial<SchoolEntryView["entry"]["source"]> = {}): SchoolEntryView {
  n++;
  return { id: `e${n}`, entry: { version: 1, revision: 0, childId: "c", identity: { schoolId: 1, pupilId: 2, classLabel: "6-А" }, capturedAt: "", syncedAt: "", status: "todo", changed: false, subjectId: null, topicId: null, lessonHref: null, workHref: null,
    source: { externalId: `x${n}`, kind: "lesson", subject, lessonDate: date, dueDate: null, topic, text: "", attachments: 0, cancelled: false, ...extra } } as unknown as SchoolEntryView["entry"] };
}
const subjects = [{ id: "s-math", name: "Математика" }, { id: "s-hist", name: "Історія" }];

it("takes each subject topic of the next two weeks once, nearest first, only with a teacher's topic", () => {
  const entries = [
    lesson("Математика", "2026-12-09", "§ 12. Дроби"), lesson("Математика", "2026-12-08", "Дроби."),
    lesson("Історія", "2026-12-07", "Стародавня Греція"), lesson("Історія", "2026-12-04", "Минуле"),
    lesson("Історія", "2026-12-25", "Поза горизонтом"), lesson("Фізкультура", "2026-12-07", "Біг"),
    lesson("Математика", "2026-12-10", ""), lesson("Історія", "2026-12-11", "Скасовано", { cancelled: true }),
  ];
  const result = autoPrepCandidates(entries, subjects, "2026-12-05");
  expect(result.map(item => [item.date, item.label])).toEqual([["2026-12-07", "Історія — Стародавня Греція"], ["2026-12-08", "Математика — Дроби."]]);
});

it("normalizes topic spellings and adds days across months", () => {
  expect(normalizedTopic("§ 12. Дроби")).toBe(normalizedTopic("Дроби.")); expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
});

it("takes the main subjects by default (D-194: no nature) and the parent's own choice once made", async () => {
  const { autoPrepSubjectIds } = await import("./auto-prep");
  const all = [{ id: "m", name: "Математика" }, { id: "g", name: "Німецька мова" }, { id: "u", name: "Українська мова" }, { id: "l", name: "Зарубіжна література" }, { id: "t", name: "Технології" }, { id: "n", name: "Пізнаємо природу" }];
  expect([...autoPrepSubjectIds(null, all)].sort()).toEqual(["l", "m", "u"]);
  expect([...autoPrepSubjectIds({ subjectIds: ["g", "gone"] }, all)]).toEqual(["g"]);
});

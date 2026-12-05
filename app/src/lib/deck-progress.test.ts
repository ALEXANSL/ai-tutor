import { expect, it } from "vitest";
import { deckProgressView } from "./deck-progress";
import type { NarratedDeck } from "./narrated-deck";

const deck: NarratedDeck = { title: "Мультимедіа", subjectId: "subject", driveId: "", slides: [], state: "processing", published: false, error: "", revision: 0 };

it("shows the teacher's saved script parts before any rendered slides exist", () => {
  const slide = { heading: "Формат", takeaway: "Відео складається з кадрів", screen: "Кадри", narration: "Погляньмо на кадри." };
  const generated: NonNullable<NarratedDeck["generated"]> = {
    href: "/studio/lesson/0", wishes: "", team: {
      factSheet: { subject: "", topic: "", textbookGoals: [], keyFacts: [], terms: [], people: [], places: [], dates: [], quotes: [], doubts: [], readings: [] },
      brief: { goals: { know: [], understand: [], able: [] }, bigIdeas: [], misconceptions: [], hook: "", associations: [],
        slidePlan: Array.from({ length: 12 }, () => ({ purpose: "", idea: "", image: "" })), emotionalArc: "", ageNotes: "", expertNotes: "", checkQuestions: [] },
      scriptParts: [Array.from({ length: 10 }, () => slide)],
    },
  };
  const view = deckProgressView({ ...deck, generated });
  expect(view.steps[view.active]).toBe("Сценарій");
  expect(view.count).toEqual({ done: 10, total: 12, label: "Слайдів зі збереженим сценарієм" });
});

it("tracks recorded audio and then switches to the MP4 stage", () => {
  const slides = [{ notes: "", narration: "Перший", ready: true }, { notes: "", narration: "Другий", ready: false }];
  const narration = deckProgressView({ ...deck, slides });
  expect(narration.steps[narration.active]).toBe("Озвучення");
  expect(narration.count).toMatchObject({ done: 1, total: 2 });
  const video = deckProgressView({ ...deck, state: "ready", slides, video: { state: "pending" } });
  expect(video.steps[video.active]).toBe("Відео");
  expect(video.count).toMatchObject({ done: 0, total: 2 });
});

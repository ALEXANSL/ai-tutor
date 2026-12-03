import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const voice = { id: "TestElevenLabsVoice0", name: "Олена", gender: "female", language: "uk" };
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/decks/store", () => ({
  getDeck: async () => ({ title: "Урок", state: "ready", subjectId: "subject", slides: [{ ready: true, narration: "Слайд" }] }),
}));
vi.mock("@/server/decks/recovery", () => ({ reconcileDeck: async (_family: string, _id: string, deck: unknown) => deck }));
vi.mock("@/server/decks/placement", () => ({ deckLessonOptions: async () => [] }));
vi.mock("@/server/decks/visuals", () => ({ deckImageEstimateUsd: vi.fn() }));
vi.mock("@/server/decks/illustration-failures", () => ({ loadIllustrationFailures: vi.fn() }));
vi.mock("@/server/voice-settings", () => ({ defaultNarrationVoice: async () => voice.id }));
vi.mock("@/server/ai/providers/elevenlabs", () => ({ listElevenLabsVoices: async () => [voice], elevenLabsVoiceId: (id: string) => id }));
vi.mock("@/app/actions/narrated-decks", () => ({ changeDeckPlacement: vi.fn(), publishDeck: vi.fn(), remakeDeckVideo: vi.fn(), revoiceDeck: vi.fn() }));
vi.mock("@/components/decks/DeckPlayer", () => ({ DeckPlayer: () => null }));
vi.mock("@/components/parent/ElevenLabsQuota", () => ({ ElevenLabsQuota: () => null }));
vi.mock("@/components/parent/DefaultVoiceForm", () => ({
  voiceLabel: () => { throw new Error("Server components cannot invoke client exports"); },
}));

import ParentDeckPage from "./page";

it("renders a ready presentation and its voice selector on the server", async () => {
  const markup = renderToStaticMarkup(await ParentDeckPage({ params: Promise.resolve({ id: "deck" }) }));
  expect(markup).toContain("Голос уроку");
  expect(markup).toContain(`value="${voice.id}" selected=""`);
  expect(markup).toContain("Олена · жіночий, українська");
});

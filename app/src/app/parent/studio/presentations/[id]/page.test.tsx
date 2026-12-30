import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const extra = vi.hoisted(() => ({ deck: {} as Record<string, unknown> }));
vi.mock("@/server/youtube/settings", async original => ({ ...await original<object>(), getYouTubeSettings: async () => ({ connected: true }) }));
const voice = { id: "TestElevenLabsVoice0", name: "Олена", gender: "female", language: "uk" };
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/decks/store", () => ({
  getDeck: async () => ({ title: "Урок", state: "ready", subjectId: "subject", slides: [{ ready: true, narration: "Слайд" }], ...extra.deck }),
}));
vi.mock("@/server/decks/recovery", () => ({ reconcileDeck: async (_family: string, _id: string, deck: unknown) => deck }));
vi.mock("@/server/decks/placement", () => ({ deckLessonOptions: async () => [] }));
vi.mock("@/server/decks/visuals", () => ({ deckImageEstimateUsd: vi.fn() }));
vi.mock("@/server/decks/illustration-failures", () => ({ loadIllustrationFailures: async () => [] }));
vi.mock("@/server/voice-settings", () => ({ defaultNarrationVoice: async () => voice.id }));
vi.mock("@/server/ai/providers/elevenlabs", () => ({ listElevenLabsVoices: async () => [voice], elevenLabsVoiceId: (id: string) => id }));
vi.mock("@/app/actions/narrated-decks", () => Object.fromEntries(["acceptDeckRemarks", "auditDeck", "changeDeckPlacement", "fixDeckRemarks", "makeDeckShort", "publishDeck", "publishDeckShort", "redrawDeckIllustrations", "reformatDeck", "remakeDeckVideo", "remakeDeckWithTeam", "remarkWorkingDeck", "retryDeck", "revoiceDeck", "stopDeck", "uploadDeckToYouTube", "waiveDeckRemarks"].map(name => [name, vi.fn()])));
vi.mock("@/components/decks/DeckShortPanel", () => ({ DeckShortPanel: () => null }));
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

const slide = { heading: "h", takeaway: "", caption: "", photoQuery: "", narration: "Слайд" };
const remark = (severity: string, problem: string) => ({ slide: 1, severity, where: "narration", problem, fix: "" });
const page = async (issues: unknown[]) => {
  extra.deck = { video: { state: "ready", at: "a" }, generated: { href: "", wishes: "", plan: { slides: [slide] } },
    gate: { status: "audit", round: 1, rounds: [{ round: 1, stage: "text", issues, summary: "", scores: { facts: 5, age: 5, safety: 5 }, model: "m", at: "2026-12-30T00:00:00Z" }] } };
  return renderToStaticMarkup(await ParentDeckPage({ params: Promise.resolve({ id: "deck" }) }));
};

it("D-265: with critical remarks offers to fix them and never to put the lesson on YouTube", async () => {
  const markup = await page([remark("critical", "Хибна дата."), remark("minor", "Дрібний шрифт.")]);
  expect(markup).toContain("Хибна дата.");
  expect(markup).toContain("Виправити зауваження");
  expect(markup).not.toContain("Прийняти як є");
  expect(markup).not.toContain("Викласти на YouTube");
});

it("D-265: small remarks can be ticked for a fix or accepted, and do not keep the lesson off YouTube", async () => {
  const markup = await page([remark("minor", "Дрібний шрифт.")]);
  expect(markup).toMatch(/type="checkbox"[^>]*name="remark"/);
  expect(markup).toContain("Виправити позначені");
  expect(markup).toContain("Прийняти як є");
  expect(markup).toContain("Викласти на YouTube");
});

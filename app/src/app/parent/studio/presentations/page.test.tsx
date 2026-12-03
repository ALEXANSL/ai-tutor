import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/drive/service", () => ({ isUploadsFolderConfigured: async () => false }));
vi.mock("@/server/books/queries", () => ({ listSubjects: async () => [{ id: "geo", name: "Географія" }] }));
vi.mock("@/server/decks/store", () => ({
  listStudioDeckVideos: async () => [
    { id: "ready", subjectId: "geo", title: "Атмосферний тиск", state: "ready", video: "ready" },
    { id: "paused", subjectId: "geo", title: "Температура повітря", state: "ready", video: "error" },
  ],
}));
vi.mock("@/app/actions/narrated-decks", () => ({ remakeDeckVideo: vi.fn() }));
vi.mock("@/components/decks/DeckUpload", () => ({ DeckUpload: () => null }));

import PresentationsPage from "./page";

it("shows ready videos by subject with separate playback and download links", async () => {
  const markup = renderToStaticMarkup(await PresentationsPage({ searchParams: Promise.resolve({ filter: "ready", q: "ТИСК" }) }));
  expect(markup).toContain("Географія");
  expect(markup).toContain("/api/presentations/ready/lesson.mp4?preview=1&amp;play=1");
  expect(markup).toContain('href="/api/presentations/ready/lesson.mp4?preview=1"');
  expect(markup).not.toContain("Температура повітря");
});

it("offers a retry for narrated presentations with a failed MP4", async () => {
  const markup = renderToStaticMarkup(await PresentationsPage({ searchParams: Promise.resolve({ filter: "pending" }) }));
  expect(markup).toContain("Температура повітря");
  expect(markup).toContain("Повторити збірку MP4");
  expect(markup).not.toContain("Атмосферний тиск");
});

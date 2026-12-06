import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/drive/service", () => ({ isUploadsFolderConfigured: async () => false }));
vi.mock("@/server/books/queries", () => ({ listSubjects: async () => [{ id: "geo", name: "Географія" }] }));
vi.mock("@/server/decks/store", () => ({
  listStudioDeckVideos: async () => [
    { id: "ready", subjectId: "geo", title: "Атмосферний тиск", state: "ready", video: "ready" },
    { id: "paused", subjectId: "geo", title: "Температура повітря", state: "ready", video: "error" },
    { id: "11111111-1111-4111-8111-111111111111", subjectId: "geo", title: "Вітер", state: "ready", video: "ready", videoAt: "2026-12-06T10:00:00Z", published: "true", youtube: "ready", youtubeVideo: "abc123", youtubeVideoAt: "2026-12-01T10:00:00Z" },
  ],
}));
vi.mock("@/app/actions/narrated-decks", () => ({ remakeDeckVideo: vi.fn(), publishDecks: vi.fn(), uploadDeckToYouTube: vi.fn() }));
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

it("lets the parent publish ready lessons in bulk and shows what the child and YouTube have", async () => {
  const markup = renderToStaticMarkup(await PresentationsPage({ searchParams: Promise.resolve({ filter: "unpublished" }) }));
  expect(markup).toContain("Атмосферний тиск");
  expect(markup).toContain('form="bulk-publish"');
  expect(markup).toContain("Опублікувати дитині вибрані");
  expect(markup).not.toContain("Вітер");
});

it("flags a lesson whose newer video is not on YouTube yet and offers the replacement", async () => {
  const markup = renderToStaticMarkup(await PresentationsPage({ searchParams: Promise.resolve({ filter: "youtube" }) }));
  expect(markup).toContain("Вітер");
  expect(markup).toContain("На каналі стара версія");
  expect(markup).toContain("Замінити відео на YouTube");
  expect(markup).toContain("Дитина бачить урок");
  expect(markup).not.toContain("Атмосферний тиск");
});

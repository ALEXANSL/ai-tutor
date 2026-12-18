import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/decks/store", () => ({
  getDeck: async (_family: string, id: string) => id === "missing" ? null
    : { title: "Атмосферний тиск", state: "ready", video: { state: id === "pending" ? "pending" : "ready" } },
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));

import WatchDeckVideoPage from "./page";

it("plays the MP4 inside the cabinet with an in-app back button to the origin", async () => {
  const markup = renderToStaticMarkup(await WatchDeckVideoPage({ params: Promise.resolve({ id: "deck" }), searchParams: Promise.resolve({ from: "/parent/studio/presentations?filter=ready" }) }));
  expect(markup).toContain("<video");
  expect(markup).toContain('src="/api/presentations/deck/lesson.mp4?preview=1&amp;play=1"');
  expect(markup).toContain('href="/parent/studio/presentations?filter=ready"');
  expect(markup).toContain("← Назад до відео й презентацій");
});

it("ignores an unsafe origin and falls back to the videos list", async () => {
  const markup = renderToStaticMarkup(await WatchDeckVideoPage({ params: Promise.resolve({ id: "deck" }), searchParams: Promise.resolve({ from: "https://evil.example" }) }));
  expect(markup).toContain('href="/parent/studio/presentations"');
});

it("says the video is not ready instead of a broken player", async () => {
  const markup = renderToStaticMarkup(await WatchDeckVideoPage({ params: Promise.resolve({ id: "pending" }) }));
  expect(markup).not.toContain("<video");
  expect(markup).toContain("ще не готове");
});

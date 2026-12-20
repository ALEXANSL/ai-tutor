import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: (name: string) => ({ GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret" } as Record<string, string>)[name] ?? null }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}) }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({}) }));
vi.mock("@/server/decks/store", () => ({ getDeck: vi.fn(), updateDeck: vi.fn(), DECK_TYPE: "presentation.deck" }));
vi.mock("@/server/decks/video", () => ({ VIDEO_BUCKET: "video_lessons", videoPath: () => "p" }));
import { uploadVideo, youtubeAuthorizeUrl, YouTubeError } from "./client";
import { openToken, sealToken } from "./settings";
import { youtubePending, youtubeUploadWanted } from "./publish";
import { coursePlaylistIds } from "./channel";
import type { NarratedDeck } from "@/lib/narrated-deck";

const deck = (patch: Partial<NarratedDeck> = {}): NarratedDeck => ({
  title: "Урок", subjectId: "s", driveId: "", slides: [], state: "ready", published: true, revision: 1, error: "",
  video: { state: "ready", at: "2026-12-03T10:00:00Z" }, ...patch,
});

describe("YouTube upload (ADR-054)", () => {
  it("asks Google only for the YouTube scope and comes back to the registered Drive callback", () => {
    const url = new URL(youtubeAuthorizeUrl("https://app/api/google/drive/callback", "st")!);
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/youtube");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app/api/google/drive/callback");
    expect(url.searchParams.get("access_type")).toBe("offline");
  });

  it("keeps the refresh token encrypted", () => {
    const sealed = sealToken("1//refresh");
    expect(sealed).not.toContain("refresh");
    expect(openToken(sealed)).toBe("1//refresh");
    const [iv, tag, data] = sealed.split(".");
    const flipped = Buffer.from(data!, "base64url");
    flipped[0] = flipped[0]! ^ 1;
    expect(openToken([iv, tag, flipped.toString("base64url")].join("."))).toBeNull();
  });

  it("uploads a published lesson once per rendered video", () => {
    const on = { auto: true };
    expect(youtubeUploadWanted(deck(), on)).toBe(true);
    expect(youtubeUploadWanted(deck({ published: false }), on)).toBe(false);
    expect(youtubeUploadWanted(deck(), { auto: false })).toBe(false);
    expect(youtubeUploadWanted(deck(), null)).toBe(false);
    expect(youtubeUploadWanted(deck({ video: { state: "pending" } }), on)).toBe(false);
    expect(youtubeUploadWanted(deck({ youtube: { state: "ready", videoId: "v", videoAt: "2026-12-03T10:00:00Z" } }), on)).toBe(false);
    expect(youtubeUploadWanted(deck({ youtube: { state: "ready", videoId: "v", videoAt: "2026-12-01T10:00:00Z" } }), on)).toBe(true);
    expect(youtubeUploadWanted(deck({ youtube: { state: "pending" } }), on)).toBe(false);
    expect(youtubeUploadWanted(deck({ published: false }), { auto: false }, true)).toBe(true);
  });

  it("a manual repeat uploads again and keeps the old id to retire it", () => {
    const d = deck({ youtube: { state: "ready", videoId: "old", videoAt: "2026-12-03T10:00:00Z", playlistItemId: "pi" } });
    expect(youtubePending(d).youtube).toMatchObject({ state: "pending", videoId: "old", videoAt: undefined, failures: 0 });
  });

  it("starts a resumable upload with the kids, education and Ukrainian marks, then sends the bytes", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (calls.length === 1) return new Response(null, { status: 200, headers: { location: "https://upload/session" } });
      return Response.json({ id: "vid1", status: { privacyStatus: "public", uploadStatus: "uploaded" } });
    }) as unknown as typeof fetch;
    const result = await uploadVideo("token", new Uint8Array([1, 2, 3]), { title: "Урок", description: "Опис", tags: ["урок"], privacy: "public" }, fetchImpl);
    expect(result).toEqual({ videoId: "vid1", privacy: "public" });
    const meta = JSON.parse(String(calls[0]!.init.body));
    expect(meta.status).toMatchObject({ privacyStatus: "public", selfDeclaredMadeForKids: true });
    expect(meta.snippet).toMatchObject({ categoryId: "27", defaultLanguage: "uk", defaultAudioLanguage: "uk" });
    expect(calls[1]!.url).toBe("https://upload/session");
    expect((calls[1]!.init.headers as Record<string, string>)["content-length"]).toBe("3");
  });

  it("recognises YouTube's daily limit so the upload waits instead of failing", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } }, { status: 403 })) as unknown as typeof fetch;
    const error = await uploadVideo("t", new Uint8Array([1]), { title: "a", description: "", tags: [], privacy: "public" }, fetchImpl).catch(e => e);
    expect(error).toBeInstanceOf(YouTubeError);
    expect(error.code).toBe("quota");
  });
});

describe("course playlists (non-school content)", () => {
  it("keeps only gradeless slots of course subjects", () => {
    const slots = { "6:history": "PL1", "0:ai-course": "PL2", "0:history": "PL3", "0:ai-course-2": "PL2" };
    expect(coursePlaylistIds(slots, new Set(["ai-course", "ai-course-2"]))).toEqual(["PL2"]);
  });
});

describe("quotaWaitText (D-245)", () => {
  it("names the channel's upload limit apart from the API quota", async () => {
    const { quotaWaitText } = await import("./client");
    expect(quotaWaitText(new Error("YouTube API 400 uploadLimitExceeded: The user has exceeded the number of videos they may upload."))).toMatch(/ліміту завантажень/);
    expect(quotaWaitText(new Error("YouTube API 403 quotaExceeded: quota"))).toMatch(/^Денний ліміт YouTube/);
  });
});

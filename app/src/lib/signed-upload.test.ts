import { afterEach, describe, expect, it, vi } from "vitest";
import { progressLabel, signedUploadUrl, uploadToSignedUrlWithProgress, UploadStalledError } from "./signed-upload";

class FakeXhr {
  static last: FakeXhr;
  upload: { onprogress?: (e: { loaded: number; total: number; lengthComputable: boolean }) => void } = {};
  onload?: () => void; onerror?: () => void;
  status = 0; url = ""; headers: Record<string, string> = {}; aborted = false;
  constructor() { FakeXhr.last = this; }
  open(_m: string, url: string) { this.url = url; }
  setRequestHeader(k: string, v: string) { this.headers[k] = v; }
  send() {}
  abort() { this.aborted = true; }
}

describe("uploadToSignedUrlWithProgress (2026-12-15: a 250 MB upload looked frozen)", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const file = { size: 200 * 1024 * 1024 } as File;
  const setup = () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    vi.stubGlobal("FormData", class { append() {} });
  };

  it("reports progress and resolves when the server answers", async () => {
    setup();
    const seen: number[] = [];
    const done = uploadToSignedUrlWithProgress({ bucket: "video_lessons", path: "a/b.mp4", token: "t", file, onProgress: p => seen.push(p.loaded) });
    const xhr = FakeXhr.last;
    expect(xhr.url).toBe("https://x.supabase.co/storage/v1/object/upload/sign/video_lessons/a/b.mp4?token=t");
    expect(xhr.headers.apikey).toBe("anon");
    xhr.upload.onprogress!({ loaded: 50, total: 100, lengthComputable: true });
    xhr.upload.onprogress!({ loaded: 100, total: 100, lengthComputable: true });
    xhr.status = 200; xhr.onload!();
    await expect(done).resolves.toBeUndefined();
    expect(seen).toEqual([50, 100]);
  });

  it("gives up with a clear message when nothing moves", async () => {
    vi.useFakeTimers();
    setup();
    const done = uploadToSignedUrlWithProgress({ bucket: "video_lessons", path: "a.mp4", token: "t", file, stallMs: 1000 });
    const xhr = FakeXhr.last;
    xhr.upload.onprogress!({ loaded: 10, total: 100, lengthComputable: true });
    vi.advanceTimersByTime(999);
    xhr.upload.onprogress!({ loaded: 20, total: 100, lengthComputable: true });
    vi.advanceTimersByTime(999);
    expect(xhr.aborted).toBe(false);
    vi.advanceTimersByTime(2);
    await expect(done).rejects.toBeInstanceOf(UploadStalledError);
    expect(xhr.aborted).toBe(true);
  });

  it("labels progress in percent and megabytes", () => {
    expect(progressLabel({ loaded: 112 * 1024 * 1024, total: 250 * 1024 * 1024 })).toBe("44% · 112 з 250 МБ");
    expect(signedUploadUrl("https://x.co/", "b", "/p//q.mp4", "t")).toBe("https://x.co/storage/v1/object/upload/sign/b/p/q.mp4?token=t");
  });
});

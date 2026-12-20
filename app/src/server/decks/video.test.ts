import { PDFDocument } from "pdf-lib";
import { expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";

const files = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("@/server/audiobooks/storage", () => ({ signedAudioUrl: async () => "https://storage.test/narration" }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({
  storage: { from: () => ({
    download: async (path: string) => ({ data: new Blob([Uint8Array.from(files.get(path)!)]), error: null }),
    upload: async (path: string, data: Uint8Array) => { files.set(path, data); return { error: null }; },
    createSignedUrls: async (paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: "https://storage.test/" + path })), error: null }),
  }) },
}) }));
import { ffmpegBinary, renderDeckVideoStep, videoPath } from "./video";
import { pdfPath } from "./store";

function silenceWave() {
  const audio = Buffer.alloc(44 + 16000);
  audio.write("RIFF", 0); audio.writeUInt32LE(audio.length - 8, 4); audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(8000, 24); audio.writeUInt32LE(16000, 28); audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34); audio.write("data", 36); audio.writeUInt32LE(16000, 40);
  return audio;
}

it.skipIf(!ffmpegBinary())("builds a real MP4 from multiple saved slide batches", async () => {
  const slideCount = 47;
  const deck: NarratedDeck = { title: "Тиск", subjectId: "subject", driveId: "", state: "ready", published: false, revision: 1, error: "",
    slides: Array.from({ length: slideCount }, () => ({ notes: "", narration: "Запис", ready: true })) };
  const pdf = await PDFDocument.create();
  for (let page = 0; page < slideCount; page++) pdf.addPage([1280, 720]).drawRectangle({ x: 10 + page, y: 10, width: 200, height: 100 });
  files.set(pdfPath("family", "deck"), await pdf.save());
  files.set("narration", silenceWave());
  vi.stubGlobal("fetch", async (url: string) => {
    const path = new URL(url).pathname.slice(1), bytes = files.get(path);
    return bytes ? new Response(Uint8Array.from(bytes)) : new Response(null, { status: 404 });
  });
  try {
    const state = { runId: "test", rendered: 0 };
    for (let start = 0; start < slideCount; start += 3) {
      const rendered = Math.min(start + 3, slideCount);
      await expect(renderDeckVideoStep("family", "deck", deck, state)).resolves.toEqual({ rendered, trimmed: 0 });
      state.rendered = rendered;
      expect(files.has(videoPath("family", "deck"))).toBe(false);
    }
    const result = await renderDeckVideoStep("family", "deck", deck, state);
    const resultFile = files.get(videoPath("family", "deck"))!;
    expect(Buffer.from(resultFile.subarray(4, 8)).toString()).toBe("ftyp");
    expect(result).toMatchObject({ bytes: resultFile.length, paths: expect.arrayContaining(["family/presentations/deck/parts/test/45.mp4"]) });
  } finally {
    files.clear();
    vi.unstubAllGlobals();
  }
}, 90000);

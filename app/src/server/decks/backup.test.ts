import { beforeEach, expect, it, vi } from "vitest";
import { loadDeckBackup, saveDeckBackup, stoppedDeckPatch } from "./backup";
import type { NarratedDeck } from "@/lib/narrated-deck";

// Storage that behaves like the real one: a bucket must exist, and it takes only its own file types.
const store = vi.hoisted(() => ({ buckets: {} as Record<string, string[]>, files: {} as Record<string, string>, down: false }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: {
  createBucket: async (name: string, options: { public: boolean; allowedMimeTypes: string[] }) => {
    expect(options.public).toBe(false);
    store.buckets[name] = options.allowedMimeTypes;
    return { error: null };
  },
  from: (bucket: string) => ({
    upload: async (path: string, body: Buffer, options: { contentType: string }) => {
      if (store.down) return { error: { message: "gateway timeout", status: 504 } };
      if (!store.buckets[bucket]) return { error: { message: "Bucket not found", status: 404 } };
      if (!store.buckets[bucket].includes(options.contentType)) return { error: { message: `mime type ${options.contentType} is not supported`, status: 415 } };
      store.files[`${bucket}/${path}`] = body.toString();
      return { error: null };
    },
    download: async (path: string) => store.files[`${bucket}/${path}`] ? { data: new Blob([store.files[`${bucket}/${path}`]!]), error: null } : { data: null, error: { message: "Object not found" } },
  }),
} }) }));
beforeEach(() => { store.buckets = { course_assets: ["image/webp", "image/png", "image/jpeg", "image/svg+xml", "application/pdf"] }; store.files = {}; store.down = false; });

const ready: NarratedDeck = { title: "HTML", subjectId: "s", driveId: "", state: "ready", published: true, revision: 40, error: "",
  slides: [{ notes: "", narration: "Голос", ready: true }], video: { state: "ready", at: "t" },
  generated: { href: "h", wishes: "", pptxReady: true, plan: { slides: [{ heading: "a", takeaway: "b", caption: "", photoQuery: "", narration: "Голос" }] } } };
const remaking: NarratedDeck = { ...ready, state: "processing", revision: 55, slides: [], video: null, generated: { href: "h", wishes: "" } };

it("D-195: stopping a remake brings the saved lesson back", () => {
  const patch = stoppedDeckPatch(remaking, ready);
  expect(patch).toMatchObject({ state: "ready", published: true, video: { state: "ready" }, slides: ready.slides });
  expect(patch).not.toHaveProperty("revision");
});

it("D-195: a remake that already wrote new slide files gets the saved lesson re-laid out", () => {
  const patch = stoppedDeckPatch({ ...remaking, generated: { ...remaking.generated!, pptxReady: true } }, ready);
  expect(patch).toMatchObject({ state: "processing", video: null, generated: { layoutOnly: true, pptxReady: false, plan: ready.generated!.plan } });
});

it("D-195: without a saved version the preparation just stops", () => {
  expect(stoppedDeckPatch(remaking, undefined)).toMatchObject({ state: "error", error: expect.stringContaining("Підготовку зупинено") });
});

it("D-265: the ready lesson is really stored before a repair and comes back whole", async () => {
  await saveDeckBackup("f", "d", ready);
  expect(await loadDeckBackup("f", "d")).toEqual(ready);
  await saveDeckBackup("f", "d", { ...ready, title: "Новіша" });
  expect((await loadDeckBackup("f", "d"))?.title).toBe("Новіша");
  expect(await loadDeckBackup("f", "other")).toBeUndefined();
});

it("D-265: a storage failure stops the repair with the reason", async () => {
  store.down = true;
  await expect(saveDeckBackup("f", "d", ready)).rejects.toThrow("Не вдалося зберегти попередню версію уроку (504)");
});

import { expect, it } from "vitest";
import { stoppedDeckPatch } from "./backup";
import type { NarratedDeck } from "@/lib/narrated-deck";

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

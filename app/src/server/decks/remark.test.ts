import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { remarkedDeckPatch } from "./remark";

it("keeps the paid facts and research, drops the script and adds up the remarks (D-264)", () => {
  const generated = { href: "/x", wishes: "w", course: { audience: "adult" }, revisionNotes: "Перше", pptxReady: true,
    plan: { slides: [{ heading: "Сайт", takeaway: "Готовий результат" }] },
    team: { factSheet: { topic: "t" }, research: { skipped: "off" }, maxRounds: 4, strict: true, single: true, recheck: true, brief: {}, script: { slides: [] }, review: {}, edited: true, round: 2 } } as never;
  const patch = remarkedDeckPatch(generated, "Друге");
  expect(patch).toMatchObject({ slides: [], video: null, generated: { revisionNotes: "Перше\n\nДруге", previousOutline: "1. Сайт — Готовий результат" } });
  expect(patch.generated!.team).toEqual({ factSheet: { topic: "t" }, readings: undefined, research: { skipped: "off" }, recheck: true, strict: true, maxRounds: 4, single: true, since: expect.any(String), models: undefined });
  expect(patch.generated!.plan).toBeUndefined();
  expect(patch.generated!.pptxReady).toBeUndefined();
});

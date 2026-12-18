import { expect, it } from "vitest";
import { returnLabel, safeReturnTo, weekReturnTo, withReturnTo } from "./return-to";

it("accepts only paths inside the parent cabinet", () => {
  expect(safeReturnTo("/parent/studio?tab=week&week=2026-12-07#day-2026-12-11")).toBe("/parent/studio?tab=week&week=2026-12-07#day-2026-12-11");
  expect(safeReturnTo("/parent")).toBe("/parent");
  for (const bad of ["https://evil.example/parent", "//evil.example", "/parentx", "/today", "/parent\\..", "", null, 5, "/parent/" + "a".repeat(500)]) expect(safeReturnTo(bad)).toBeNull();
});

it("adds the origin before the hash and labels the way back in plain words", () => {
  const from = weekReturnTo("2026-12-07", "2026-12-11");
  expect(from).toBe("/parent/studio?tab=week&week=2026-12-07#day-2026-12-11");
  expect(withReturnTo("/parent/studio/abc", from)).toBe(`/parent/studio/abc?from=${encodeURIComponent(from)}`);
  expect(withReturnTo("/parent/studio/new?school=1", "https://x")).toBe("/parent/studio/new?school=1");
  expect(returnLabel(from)).toBe("← Назад до розкладу тижня");
  expect(returnLabel(null)).toBe("← Огляд Майстерні");
  expect(returnLabel("/parent/studio/presentations?filter=all")).toBe("← Назад до відео й презентацій");
});

it("labels the way back to one presentation (D-215)", () => {
  expect(returnLabel("/parent/studio/presentations/11111111-1111-4111-8111-111111111111?from=%2Fparent")).toBe("← Назад до презентації");
  expect(returnLabel("/parent/studio/presentations?filter=ready")).toBe("← Назад до відео й презентацій");
});

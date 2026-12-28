import { expect, it, vi } from "vitest";
import { channelReport } from "./mia-report";

vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}), getFamilyTimezone: async () => "UTC" }));
const { guard, settings } = vi.hoisted(() => ({ guard: vi.fn(), settings: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: guard }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: settings }));
vi.mock("@/lib/adult-channel", () => ({ ADULT_CHANNEL_ID: "adult" }));

it("guards access before reading channel settings", async () => {
  guard.mockRejectedValueOnce(new Error("denied"));
  await expect(channelReport("both")).rejects.toThrow("denied");
  expect(settings).not.toHaveBeenCalled();
});

it("summarizes only the signed-in family without leaking settings", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  settings.mockResolvedValueOnce({ auto: true, token: "secret", uploads: ["2026-10-01T23:40Z"] })
    .mockResolvedValueOnce({ channelId: "adult", courses: { id: { queue: ["a", "b"] } } });
  const result = await channelReport("both");
  expect(settings.mock.calls).toEqual([["demo", "kids"], ["demo", "adult"]]);
  expect(result).toContain("01.10.2026");
  expect(result).toContain("курсу: 2");
  expect(result).not.toContain("secret");
});

it("does not claim an empty queue when data is missing or mismatched", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  settings.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce({ channelId: "other" });
  const result = await channelReport("both");
  expect(result).not.toContain("private");
  expect(result).not.toContain("курсу: 0");
  expect(result).toContain("немає підтверджених даних");
});

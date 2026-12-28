import { expect, it, vi } from "vitest";
import { channelReport } from "./mia-report";
import { growthError } from "@/lib/youtube-growth/contracts";
import { overview } from "@/lib/mia-channel-words.fixture";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";

vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}), getFamilyTimezone: async () => "UTC" }));
const { guard, settings } = vi.hoisted(() => ({ guard: vi.fn(), settings: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: guard }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: settings }));
vi.mock("@/lib/adult-channel", async original => ({ ...await original<object>(), ADULT_CHANNEL_ID: "adult" }));

const growth = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/server/youtube-growth/read/overview", async original => ({ ...await original<object>(), readOverview: growth.read }));
const queue = { scope: "both", span: "28", focus: "uploads" } as const;

it("guards access before reading channel settings", async () => {
  guard.mockRejectedValueOnce(new Error("denied"));
  await expect(channelReport(queue)).rejects.toThrow("denied");
  expect(settings).not.toHaveBeenCalled();
});

it("summarizes only the signed-in family without leaking settings", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  settings.mockResolvedValueOnce({ auto: true, token: "secret", uploads: ["2026-10-01T23:40Z"] })
    .mockResolvedValueOnce({ channelId: "adult", courses: { id: { queue: ["a", "b"] } } });
  const { text: result } = await channelReport(queue);
  expect(settings.mock.calls).toEqual([["demo", "kids"], ["demo", "adult"]]);
  expect(result).toContain("01.10.2026");
  expect(result).toContain("курсу: 2");
  expect(result).not.toContain("secret");
});

it("does not claim an empty queue when data is missing or mismatched", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  settings.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce({ channelId: "other" });
  const { text: result } = await channelReport(queue);
  expect(result).not.toContain("private");
  expect(result).not.toContain("курсу: 0");
  expect(result).toContain("немає підтверджених даних");
});

it("asks Google's statistics for each channel, and one failure does not hide the other", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  settings.mockClear();
  growth.read.mockImplementation(async (_family: string, kind: string) => {
    if (kind === "adult") throw new GrowthAuthError("needs_auth");
    return { data: overview() };
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { text: result } = await channelReport({ scope: "both", span: "7", focus: "summary" });
  expect(growth.read.mock.calls.map(call => call.slice(0, 2))).toEqual([["demo", "kids"], ["demo", "adult"]]);
  expect(result).toContain("120 переглядів");
  expect(result).toContain("Google просить підключити аналітику ще раз");
  expect(settings).not.toHaveBeenCalled();
});

it("tells when no channel could be read", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  growth.read.mockRejectedValue(new Error("down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await channelReport({ scope: "kids", span: "7", focus: "top" })).toMatchObject({ told: false, text: expect.stringContaining("Дитячий канал") });
});

it("does not count a failed part as told", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  growth.read.mockResolvedValue({ data: overview({ summary: { state: "failed", error: growthError("source_unavailable", "00000000-0000-4000-8000-000000000000") } }) });
  expect((await channelReport({ scope: "kids", span: "7", focus: "summary" })).told).toBe(false);
  expect((await channelReport({ scope: "kids", span: "7", focus: "top" })).told).toBe(true);
});

it("refuses a malformed request", async () => {
  guard.mockResolvedValue({ familyId: "demo" });
  await expect(channelReport({ scope: "other", span: "7", focus: "summary" } as never)).rejects.toThrow();
});

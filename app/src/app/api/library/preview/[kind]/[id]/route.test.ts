import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const f = vi.hoisted(() => ({ deck: vi.fn(), meta: vi.fn(), page: vi.fn(), token: vi.fn(), sign: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/decks/access", () => ({ accessibleDeck: f.deck }));
vi.mock("@/server/decks/store", () => ({ pdfPath: () => "slides.pdf" }));
vi.mock("@/server/drive/service", () => ({ getDriveToken: f.token }));
vi.mock("@/server/audiobooks/preview-image", () => ({ firstPage: f.page }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: { from: () => ({ createSignedUrl: f.sign }) } }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const query = { select: () => query, eq: () => query, is: () => query, neq: () => query, maybeSingle: f.meta };
  return query;
} }));
const id = "1da64e60-9655-404a-a847-38bb3ad2aef1";
const get = (kind: string) => GET(new Request("https://test.invalid/?preview=1"), { params: Promise.resolve({ kind, id }) });

beforeEach(() => {
  vi.clearAllMocks();
  f.page.mockResolvedValue(Buffer.from("webp"));
  f.token.mockResolvedValue(async () => "mock");
  f.sign.mockResolvedValue({ data: { signedUrl: "https://test.invalid/storage" } });
});

it("checks book access even on a cache hit and never returns the Drive URL", async () => {
  f.meta.mockResolvedValue({ data: { drive_file_id: "mockfile12345", format: "pdf", updated_at: "1" } });
  const image = await get("book");
  expect(image.headers.get("Content-Type")).toBe("image/webp");
  expect(image.headers.get("Cache-Control")).toContain("private");
  expect(await image.text()).toBe("webp");
  await get("book");
  expect(f.page).toHaveBeenCalledOnce();
  f.meta.mockResolvedValue({ data: null });
  expect((await get("book")).status).toBe(404);
  expect(f.token).toHaveBeenCalledOnce();
});

it("never accepts preview mode or returns a private or adult slide", async () => {
  f.deck.mockResolvedValue({ familyId: "family", deck: { revision: 2 } });
  expect((await get("deck")).status).toBe(200);
  expect(f.deck).toHaveBeenCalledWith(id, false);
  for (const course of [{ audience: "adult" }, { news: {} }]) {
    f.deck.mockResolvedValue({ familyId: "family", deck: { revision: 2, generated: { course } } });
    expect((await get("deck")).status).toBe(404);
  }
  f.deck.mockResolvedValue(null);
  expect((await get("deck")).status).toBe(404);
  expect(f.sign).toHaveBeenCalledOnce();
});

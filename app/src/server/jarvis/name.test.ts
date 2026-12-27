import { expect, it, vi } from "vitest";
import { readName, writeName } from "./name";

const db = vi.hoisted(() => ({ upsert: vi.fn(), eq: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({
  forFamily: () => ({
    upsert: db.upsert,
    select: () => ({
      eq: db.eq.mockReturnThis(),
      maybeSingle: async () => ({ data: { payload: { name: "Луна" } } }),
    }),
  }),
}));

it("uses a jobs_type_check compatible key for save, read and reset", async () => {
  db.upsert.mockResolvedValue({ error: null });
  await writeName("family-a", "Луна");
  await writeName("family-a", null);
  await writeName("family-b", "Луна");
  const [saved, reset, other] = db.upsert.mock.calls.map(call => call[1][0]);
  expect(saved.type).toMatch(/^[a-z][a-z0-9_.]*$/);
  expect(saved.payload).toEqual({ name: "Луна" });
  expect(reset).toMatchObject({ type: saved.type, id: saved.id, payload: { name: null } });
  expect(other.id).not.toBe(saved.id);
  expect(await readName("family-a")).toBe("Луна");
  expect(db.eq).toHaveBeenCalledWith("type", saved.type);
  expect(db.eq).toHaveBeenCalledWith("id", saved.id);
});

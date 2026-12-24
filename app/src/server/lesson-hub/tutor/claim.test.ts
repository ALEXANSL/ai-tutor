import { expect, it, vi } from "vitest";
import type { FamilyScope } from "@/server/db/family-scope";
import { claimTutorTurn } from "./claim";

const turn = "abcdef12-4321-4321-8123-123456789012";

it("admits one of two transports, keeps families and children separate, stores no input", async () => {
  const keys = new Set<string>();
  const insert = vi.fn(async (table: string, row: { id: string; payload: unknown }) => {
    expect(table).toBe("jobs");
    expect(row.payload).toEqual({ reserved: true });
    if (keys.has(row.id)) return { error: { code: "23505" } };
    keys.add(row.id);
    return { error: null };
  });
  const scope = (familyId: string) => ({ familyId, insert }) as unknown as FamilyScope;
  const results = await Promise.all([
    claimTutorTurn(scope("family"), "child", turn),
    claimTutorTurn(scope("family"), "child", turn.toUpperCase()),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await claimTutorTurn(scope("other"), "child", turn)).toBe(true);
  expect(await claimTutorTurn(scope("family"), "sibling", turn)).toBe(true);
  expect(keys.size).toBe(3);
});

it("does not admit a turn on storage failure", async () => {
  const scope = { familyId: "family", insert: async () => ({ error: { code: "08006" } }) } as unknown as FamilyScope;
  await expect(claimTutorTurn(scope, "child", turn)).rejects.toThrow("tutor_claim_unavailable");
});

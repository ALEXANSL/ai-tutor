import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../db/family-scope", () => ({ forFamily: vi.fn(), getFamilyTimezone: vi.fn() }));
import { budgetStateFor, parseMonthlyLimit } from "./limit";
it("reads a typed limit in dollars and refuses nonsense", () => {
  expect(parseMonthlyLimit("380")).toBe(380);
  expect(parseMonthlyLimit("$ 400,5")).toBe(400.5);
  expect(parseMonthlyLimit("5")).toBeNull();
  expect(parseMonthlyLimit("99999")).toBeNull();
  expect(parseMonthlyLimit("abc")).toBeNull();
  expect(parseMonthlyLimit("")).toBeNull();
});
it("uses the same thresholds as the database", () => {
  expect(budgetStateFor(350.08, 350)).toBe("budget");
  expect(budgetStateFor(350.08, 380)).toBe("warned");
  expect(budgetStateFor(100, 380)).toBe("normal");
  expect(budgetStateFor(390, 350)).toBe("hard_stop");
});

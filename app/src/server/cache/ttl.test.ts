import { expect, it, vi } from "vitest";
import { ttlCache } from "./ttl";

it("serves repeated lookups from memory until they expire", async () => {
  const cache = ttlCache<number>(1000);
  const load = vi.fn(async () => 7);
  await cache.get("a", load, 0);
  await cache.get("a", load, 999);
  expect(load).toHaveBeenCalledTimes(1);
  await cache.get("a", load, 1000);
  expect(load).toHaveBeenCalledTimes(2);
});

it("does not keep a failed lookup and drops the oldest entries past the limit", async () => {
  const cache = ttlCache<number>(1000, 2);
  await expect(cache.get("x", () => Promise.reject(new Error("db")), 0)).rejects.toThrow("db");
  const load = vi.fn(async () => 1);
  await cache.get("x", load, 1);
  expect(load).toHaveBeenCalledTimes(1);
  await cache.get("y", load, 1); await cache.get("z", load, 1);
  await cache.get("x", load, 2);
  expect(load).toHaveBeenCalledTimes(4);
});

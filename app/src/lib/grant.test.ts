import { expect, it } from "vitest";
import { newSession } from "./brainstorm";
import { changeGrant, grantState } from "./grant";

const now = new Date("2026-12-24T10:00:00.000Z"), later = new Date("2026-12-24T11:00:00.000Z");
const s = newSession("a", "Питання?", 3, now.toISOString());
const terms = { mode: "report" as const, owners: ["codex" as const], days: 7, max: 5 };
const given = changeGrant(s, { kind: "grant", terms }, null, now);

it("asks for everything until the parent gives the right, and only for the time he chose", () => {
  expect(s.acceptGrant).toBeUndefined();
  const g = given.acceptGrant!;
  expect(grantState(g, later)).toBe("active");
  expect(grantState(g, new Date("2026-12-31T10:00:00.000Z"))).toBe("expired");
  expect(grantState({ ...g, used: ["1", "2", "3", "4", "5"] }, later)).toBe("spent");
});
it("takes a right away also from an old page, but gives one only from the current page", () => {
  const paused = changeGrant(given, { kind: "pause" }, "old", later);
  expect(grantState(paused.acceptGrant!, later)).toBe("paused");
  expect(() => changeGrant(paused, { kind: "resume" }, now.toISOString(), later)).toThrow("уже змінився");
  expect(grantState(changeGrant(paused, { kind: "resume" }, later.toISOString(), later).acceptGrant!, later)).toBe("active");
  const revoked = changeGrant(paused, { kind: "revoke" }, "old", later);
  expect(revoked.acceptGrant).toBeUndefined();
  expect(() => changeGrant(revoked, { kind: "grant", terms }, now.toISOString(), later)).toThrow("уже змінився");
});
it("gives nothing in a private discussion", () => {
  expect(() => changeGrant({ ...s, private: true }, { kind: "grant", terms }, null, now)).toThrow("приватна");
});

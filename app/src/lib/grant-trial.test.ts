import { expect, it } from "vitest";
import { newSession } from "./brainstorm";
import { changeGrant } from "./grant";
import { offerFor, tryRule, type PastCase } from "./grant-trial";

const now = new Date("2026-12-24T10:00:00.000Z");
const past = (day: number, o: Partial<PastCase> = {}): PastCase => ({ owner: "codex", roomId: "r", task: "T1", title: "Крок", at: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`, rule: true, returned: false, late: false, ...o });
const five = [1, 2, 3, 4, 5].map(d => past(d));
it("proposes only after enough sound cases of the same agent", () => {
  expect(offerFor(five.slice(1), ["codex"], undefined, now)).toEqual([]);
  expect(offerFor(five, ["codex", "claude"], undefined, now)).toEqual(["codex"]);
  expect(offerFor(five, ["claude"], undefined, now)).toEqual([]);
});
it("never proposes from the number of the parent's approvals alone", () => {
  expect(offerFor(Array.from({ length: 20 }, (_, i) => past(i + 1, { rule: false })), ["codex"], undefined, now)).toEqual([]);
});
it("one mistake of the rule stops the proposal, a mistake it would have asked about does not", () => {
  expect(offerFor([...five, past(6, { returned: true, late: true })], ["codex"], undefined, now)).toEqual([]);
  expect(offerFor([...five, past(6, { returned: true, rule: false })], ["codex"], undefined, now)).toEqual(["codex"]);
});
it("counts only the last 90 days", () => {
  expect(tryRule([past(1, { at: "2026-09-01T10:00:00.000Z" })], "codex", now)).toBeNull();
  expect(tryRule([...five, past(6, { returned: true, late: true })], "codex", now)).toMatchObject({ total: 6, returned: 1, late: 1, silent: 6, fit: false, from: five[0]!.at });
});
it("after 'leave as is' waits for as many new cases and gives no right", () => {
  const declined = past(5).at, more = [6, 7, 8, 9].map(d => past(d));
  expect(offerFor([...five, ...more], ["codex"], declined, now)).toEqual([]);
  expect(offerFor([...five, ...more, past(10)], ["codex"], declined, now)).toEqual(["codex"]);
  const s = changeGrant(newSession("s", "Питання?", 3, declined), { kind: "decline" }, null, now);
  expect(s).toMatchObject({ grantDeclined: now.toISOString() });
  expect(s.acceptGrant).toBeUndefined();
});

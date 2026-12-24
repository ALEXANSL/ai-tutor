import { beforeEach, expect, it, vi } from "vitest";
import { effect, type Lesson } from "@/lib/lesson";

const m = vi.hoisted(() => ({ rows: [] as { id: string; family: string; type: string; payload: Record<string, unknown> }[], fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (family: string) => {
  const query = (work: (hit: typeof m.rows) => unknown) => {
    let hit = m.rows.filter(r => r.family === family);
    const done = () => (m.fail ? { data: null, error: { message: "x" } } : { data: work(hit), error: null });
    const q = {
      eq: (f: string, v: string) => { hit = hit.filter(r => String(f.startsWith("payload->>") ? r.payload[f.slice(10)] : r[f as "id"]) === v); return q; },
      in: (_: string, ids: string[]) => { hit = hit.filter(r => ids.includes(r.id)); return q; },
      order: () => q, limit: () => q, returns: async () => done(), select: async () => done(),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(done()).then(ok),
    };
    return q;
  };
  return {
    select: () => query(hit => structuredClone(hit.map(r => ({ id: r.id, payload: r.payload })))),
    insert: async (_: string, r: { id: string; type: string; payload: Record<string, unknown> }) => {
      if (m.rows.some(x => x.id === r.id)) return { error: { code: "23505" } };
      m.rows.unshift({ id: r.id, type: r.type, family, payload: structuredClone(r.payload) });
      return { error: null };
    },
    update: (_: string, v: { payload: Record<string, unknown> }) => query(hit => hit.map(r => { r.payload = JSON.parse(JSON.stringify(v.payload)); return { id: r.id }; })),
    delete: () => query(hit => { m.rows = m.rows.filter(r => !hit.includes(r)); return null; }),
  };
} }));
import { addLesson, changeLesson, deleteLesson, judge, listLessons, rulesFor } from "./lessons";

const A = "00000000-0000-4000-8000-00000000000a", ROOM = "00000000-0000-4000-8000-00000000000b", at = "2026-12-24T10:00:00.000Z";
const add = (o: object = {}) => addLesson("fam", { id: A, text: "Перевіряй телефон", owners: ["codex"], source: { roomId: ROOM, task: "T1" }, ...o });
const only = async () => (await listLessons("fam"))[0]!;
beforeEach(() => { m.rows = []; m.fail = false; });

it("gives a rule only to its own agent and family, once after a repeated tap", async () => {
  await add();
  await add({ text: "Інше" });
  expect((await rulesFor("fam"))("codex")).toEqual(["Перевіряй телефон"]);
  expect((await rulesFor("fam"))("claude")).toEqual([]);
  expect((await rulesFor("other"))("codex")).toEqual([]);
  await expect(changeLesson("other", A, 1, { kind: "off" })).rejects.toThrow("уже змінився");
});
it("keeps earlier wordings, restores one and refuses an answer to an old state", async () => {
  await add();
  await changeLesson("fam", A, 1, { kind: "edit", text: "Перевіряй лише ПК" });
  expect((await rulesFor("fam"))("codex")).toEqual(["Перевіряй лише ПК"]);
  await expect(changeLesson("fam", A, 1, { kind: "off" })).rejects.toThrow("уже змінився");
  await expect(changeLesson("fam", A, 2, { kind: "restore", index: 9 })).rejects.toThrow("уже змінився");
  await changeLesson("fam", A, 2, { kind: "restore", index: 0 });
  expect((await only()).versions.map(v => v.text)).toEqual(["Перевіряй телефон", "Перевіряй лише ПК", "Перевіряй телефон"]);
});
it("a switched-off or forgotten rule reaches nobody", async () => {
  await add();
  await changeLesson("fam", A, 1, { kind: "off" });
  expect((await rulesFor("fam"))("codex")).toEqual([]);
  await changeLesson("fam", A, 2, { kind: "on" });
  expect((await rulesFor("fam"))("codex")).toHaveLength(1);
  await deleteLesson("fam", A);
  expect(m.rows).toEqual([]);
});
it("leaves out a rule from a discussion that became private", async () => {
  await add();
  m.rows.push({ id: ROOM, family: "fam", type: "brainstorm.session", payload: { private: true } });
  expect((await rulesFor("fam"))("codex")).toEqual([]);
});
it("does not read a failure as an empty list", async () => {
  m.fail = true;
  await expect(listLessons("fam")).rejects.toThrow("прочитати");
});
it("counts each result by its last word", () => {
  const e = (kind: string, actor = "parent", o: object = {}) => ({ seq: 1, at, actor, command: { kind, ...o } });
  const log = (...events: object[]) => judge(events as never, "ВІДКЛИК").map(j => j.returned);
  const sent = e("submit", "codex", { pr: 1 });
  expect(log(sent)).toEqual([]);
  expect(log(sent, e("verify"))).toEqual([false]);
  expect(log(sent, e("revise", "parent", { reason: "Ні" }), e("deliver"), sent, e("verify", "jarvis"))).toEqual([true, false]);
  expect(log(sent, e("verify", "jarvis"), e("revise", "parent", { reason: "Ні" }))).toEqual([true]);
  expect(log(sent, e("revise", "parent", { reason: "ВІДКЛИК" }))).toEqual([]);
});
it("compares the rule's own agents before and after its current wording", () => {
  const l: Lesson = { id: A, version: 1, owners: ["codex"], versions: [{ text: "а", at }] };
  const j = (day: string, returned: boolean, owner: "codex" | "claude" = "codex") => ({ owner, at: `2026-12-${day}T10:00:00.000Z`, returned });
  expect(effect(l, [j("20", true), j("21", false), j("25", false), j("25", true, "claude")])).toEqual({ before: { returned: 1, total: 2 }, after: { returned: 0, total: 1 } });
});

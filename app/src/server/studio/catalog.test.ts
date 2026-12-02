import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ selects: [] as { family: string; table: string; columns: string }[], filters: [] as unknown[], ranges: [] as number[][], rows: [] as unknown[] }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (family: string) => ({ select: (table: string, columns: string) => {
  f.selects.push({ family, table, columns });
  let rows = f.rows;
  const query = {
    eq: (field: string, value: unknown) => { f.filters.push([field, value]); return query; },
    is: (field: string, value: unknown) => { f.filters.push([field, value]); return query; },
    order: () => query,
    maybeSingle: async () => ({ data: { timezone: "UTC" }, error: null }),
    range: (start: number, end: number) => { f.ranges.push([start, end]); rows = rows.slice(start, end + 1); return query; },
    returns: async () => ({ data: table === "subjects" ? [{ id: "subject", name: "Інформатика" }] : rows, error: null }),
  };
  return query;
} }) }));
import { studioCatalog } from "./catalog";

function row(index: number, changes: Record<string, unknown> = {}) {
  return { id: `project-${index}`, created_at: new Date(2000000000000 - index * 1000).toISOString(), revision: "4", title: `Урок ${index}`,
    requestTitle: "Тема", subjectId: "subject", subjectName: "Стара назва", state: "withdrawn", childAccess: "disabled",
    publication: { subjectId: "subject", packageId: "package", lessons: [] }, lessonCount: "1", spentUsd: "0.2", ...changes };
}

beforeEach(() => { f.selects = []; f.filters = []; f.ranges = []; f.rows = Array.from({ length: 151 }, (_, index) => row(index)); });
it("fetches lightweight family-scoped metadata and paginates the grouped topics", async () => {
  const result = await studioCatalog("own-family", { q: "", subject: "", page: 2 });
  expect(result.items).toHaveLength(50);
  expect(result.hasMore).toBe(true);
  expect(f.ranges).toEqual([[0, 199]]);
  expect(result.items[0]?.primary).toMatchObject({ id: "project-100", subjectName: "Інформатика", revision: 4, visible: false, published: true });
  expect(f.selects.every(call => call.family === "own-family")).toBe(true);
  const columns = f.selects[0]!.columns;
  expect(columns).not.toContain("sources");
  expect(columns).not.toContain("units");
  expect(columns).not.toBe("id,payload");
});

it("keeps older published lessons with newer drafts across database pages and searches complete groups", async () => {
  f.rows = [
    row(0, { title: "Мова турботи", requestTitle: "Єва і квітка", state: "planning", publication: null }),
    ...Array.from({ length: 200 }, (_, index) => row(index + 1)),
    row(201, { title: "мова  турботи", state: "ready", publication: null, output: "practice" }),
    row(202, { title: "Мова турботи", state: "published", childAccess: "enabled" }),
    row(203, { title: "Мова турботи", subjectId: "another-subject" }),
  ];
  const result = await studioCatalog("own-family", { q: "Єва і квітка", subject: "", page: 0 });
  expect(f.ranges).toEqual([[0, 199], [200, 399]]);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]?.primary).toMatchObject({ id: "project-202", visible: true });
  expect(result.items[0]?.versions.map(item => item.id)).toEqual(["project-0", "project-201", "project-202"]);
  const all = await studioCatalog("own-family", { q: "Мова турботи", subject: "", page: 0 });
  expect(all.items).toHaveLength(2);
});

it("filters standalone projects in storage without interpolating search text into the query", async () => {
  const result = await studioCatalog("own-family", { q: "Безпека,(state.eq.published)", subject: "standalone", page: 0 });
  expect(f.filters).toContainEqual(["payload->request->>subjectId", null]);
  expect(result.items).toEqual([]);
});

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
vi.mock("../supabase/clients", () => ({ createServiceClient: vi.fn() }));
import { familyColumn } from "./family-scope";

const root = path.resolve(process.cwd(), "src");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path.join(dir, entry.name)] : []);

it("reads course groups by their owner, so the child's library and videos keep working", () => {
  expect(familyColumn("course_groups")).toBe("owner_family_id");
  expect(familyColumn("jobs")).toBe("family_id");
});

it("knows the family column of every table read through a family scope", () => {
  const dir = path.resolve(process.cwd(), "../supabase/migrations");
  const sql = readdirSync(dir).filter(name => name.endsWith(".sql")).map(name => readFileSync(path.join(dir, name), "utf8")).join("\n");
  const owned = new Set<string>();
  for (const [, table, body] of sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi))
    if (/^\s*owner_family_id\s/m.test(body!) && !/^\s*family_id\s/m.test(body!)) owned.add(table!);
  expect(owned.has("course_groups")).toBe(true);
  const used = new Set(files(root).flatMap(file => [...readFileSync(file, "utf8").matchAll(/(?:scope|forFamily\([^)]*\))\s*\.(?:select|count|insert|update|upsert|delete)\(\s*"(\w+)"/g)].map(match => match[1]!)));
  expect([...used].filter(table => owned.has(table) && familyColumn(table) !== "owner_family_id")).toEqual([]);
});

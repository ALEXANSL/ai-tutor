import type { SupabaseClient } from "@supabase/supabase-js";
import type pg from "pg";

/** Just enough of the Supabase client for the store, as the service role, one statement at a time. */
export function serviceClient(db: pg.Client, fail: { insertInto: string } = { insertInto: "" }): SupabaseClient {
  let queue: Promise<unknown> = Promise.resolve();
  const send = (sql: string, args: unknown[], shape: (rows: Record<string, unknown>[]) => unknown = rows => rows) => {
    const work = queue.then(async () => {
      await db.query("set role service_role");
      try { return { data: shape((await db.query(sql, args)).rows), error: null }; }
      catch (e) { return { data: null, error: e as { code: string } }; }
      finally { await db.query("reset role"); }
    });
    queue = work;
    return work;
  };
  const value = (v: unknown) => (v && typeof v === "object" ? JSON.stringify(v) : v);
  const from = (table: string) => {
    const where: [string, string, unknown][] = [], orders: string[] = [];
    let verb = "select", columns = "*", max = 1000, one = false, list: Record<string, unknown>[] = [], set: Record<string, unknown> = {};
    const run = () => {
      const args: unknown[] = [], put = (v: unknown) => { args.push(value(v)); return `$${args.length}`; };
      // Dates as text, the way PostgREST sends them.
      const cols = columns.split(",").map(c => (/^(period_from|period_to|day|due_at)$/.test(c) ? `${c}::text` : c)).join(",");
      if (verb === "insert") {
        if (table === fail.insertInto) return Promise.resolve({ data: null, error: { code: "57014" } });
        const keys = Object.keys(list[0]!);
        const rows = list.map(r => `(${keys.map(k => put(r[k])).join(",")})`).join(",");
        return send(`insert into public.${table} (${keys.join(",")}) values ${rows}${columns === "*" ? "" : ` returning ${cols}`}`, args, rows => (one ? rows[0] : rows));
      }
      const sets = Object.entries(set).map(([k, v]) => `${k} = ${put(v)}`).join(",");
      const filter = where.map(([key, op, v]) => [key.replace(/->>(\w+)$/, "->>'$1'"), op, v] as const).map(([k, op, v]) => op === "in" ? `${k} in (${(v as unknown[]).map(put).join(",")})` : `${k} ${op} ${put(v)}`).join(" and ");
      return verb === "update" ? send(`update public.${table} set ${sets} where ${filter}${columns === "*" ? "" : ` returning ${cols}`}`, args)
        : verb === "delete" ? send(`delete from public.${table} where ${filter}`, args)
        : send(`select ${cols} from public.${table} where ${filter}${orders.length ? ` order by ${orders.join(",")}` : ""} limit ${max}`, args, rows => (one ? rows[0] ?? null : rows));
    };
    const api = {
      select(c: string) { columns = c; return api; }, insert(r: Record<string, unknown>[]) { verb = "insert"; list = r; return api; }, delete() { verb = "delete"; return api; }, update(r: Record<string, unknown>) { verb = "update"; set = r; return api; },
      eq(k: string, v: unknown) { where.push([k, "=", v]); return api; }, in(k: string, v: unknown[]) { where.push([k, "in", v]); return api; }, lt(k: string, v: unknown) { where.push([k, "<", v]); return api; }, neq(k: string, v: unknown) { where.push([k, "<>", v]); return api; }, gt(k: string, v: unknown) { where.push([k, ">", v]); return api; }, gte(k: string, v: unknown) { where.push([k, ">=", v]); return api; },
      order(k: string, o: { ascending: boolean }) { orders.push(`${k} ${o.ascending ? "asc" : "desc"}`); return api; }, limit(n: number) { max = n; return api; },
      returns: () => api, single() { one = true; return api; }, maybeSingle() { one = true; return api; },
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => run().then(ok, bad),
    };
    return api;
  };
  const rpc = (name: string, input: Record<string, unknown>) => {
    const keys = Object.keys(input);
    return send(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) as r`, keys.map(k => input[k]), rows => rows[0]!.r);
  };
  return { from, rpc } as unknown as SupabaseClient;
}

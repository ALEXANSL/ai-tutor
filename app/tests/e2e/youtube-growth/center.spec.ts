import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { strToU8, zipSync } from "fflate";
import { APP_URL, GATEWAY_URL } from "../../../scripts/demo/config.mjs";
import { lastFullWeek } from "../../../src/lib/youtube-growth/contracts/reports";
import { addDays } from "../../../src/lib/youtube-growth/contracts/period";

const DIR = path.join(process.cwd(), ".tmp/demo"), API = "/api/parent/youtube-growth", HOME = "/parent/youtube-growth";
if (!existsSync(path.join(DIR, "secrets.json"))) throw new Error("Start the demo stand first: npm run demo");
// The stand's own throwaway key. It opens nothing but the stand.
const db = createClient(GATEWAY_URL, JSON.parse(readFileSync(path.join(DIR, "secrets.json"), "utf8")).service, { auth: { persistSession: false } });
const parent = { storageState: path.join(DIR, "parent.json") }, child = { storageState: path.join(DIR, "child.json") };
const VIDEO = "TEST0000001", CHANNEL = { kids: "UC" + "k".repeat(22), adult: "UC" + "a".repeat(22) }, week = lastFullWeek(new Date());
const must = <T>({ data, error }: { data: T; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data; };
let family = "", deck = "";
const publishing = async () => must(await db.from("jobs").select("id,type,status,payload").or("type.eq.youtube.settings,type.eq.youtube.settings.adult,type.eq.presentation.deck").order("id"));

test.beforeAll(async () => {
  const rows = must(await db.from("jobs").select("id,family_id,payload").eq("type", "presentation.deck").order("id"))!, first = rows.find(r => r.payload.title === "Звичайні дроби")!;
  family = first.family_id; deck = first.id;
  for (const like of ["youtube.growth.%", "youtube.promo.%", "youtube.settings%"]) must(await db.from("jobs").delete().eq("family_id", family).like("type", like));
  for (const table of ["growth_actions", "growth_batches", "growth_videos"]) must(await db.from(table).delete().eq("family_id", family));
  must(await db.from("ai_calls").delete().eq("ref_id", deck));
  must(await db.from("jobs").update({ payload: { ...first.payload, youtube: { state: "ready", videoId: VIDEO } } }).eq("id", deck));
  // A channel only has to exist. This is not a key and nothing can open it.
  must(await db.from("jobs").insert((["kids", "adult"] as const).map(kind => ({ family_id: family, id: rowId(kind), type: kind === "adult" ? "youtube.settings.adult" : "youtube.settings", status: "done", payload: { token: "demo", channelId: CHANNEL[kind], channelTitle: "Демо", channelHandle: null, connectedAt: "2026-12-01T00:00:00Z", auto: false } }))));
  const call = (role: string, cost_usd: number) => ({ family_id: family, role, provider: "demo", model: "demo", status: "ok", cost_usd, ref_table: "jobs", ref_id: deck, created_at: `${addDays(week.from, 2)}T18:00:00Z` });
  must(await db.from("ai_calls").insert([call("deck.teacher", 1.5), call("passive_narration", 0.5), call("deck.illustration", 0)]));
});
function rowId(kind: "kids" | "adult") {
  const h = createHash("sha256").update(`${family}:youtube.settings${kind === "adult" ? ".adult" : ""}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

test("Q01: a guest and a child get nothing from any address of the center", async ({ playwright }) => {
  // The stand compiles every address on its first visit.
  test.setTimeout(240_000);
  const id = randomUUID(), reads = ["overview?from=2026-12-01&to=2026-12-07", "history", "actions", "topics", "imports", `imports/${id}`, "digests", "promo", "promo/courses", "capabilities", `costs?video=${VIDEO}`, `videos/${VIDEO}/retention?from=2026-12-01&to=2026-12-07`];
  const writes = [["post", "actions"], ["patch", `actions/${id}`], ["post", `actions/${id}/variants`], ["post", "topics"], ["patch", `topics/${id}`], ["post", "digests"], ["post", "promo"], ["post", "promo/take"], ["post", "promo/courses"], ["post", "promo/courses/draft"], ["post", "connect"], ["post", "disconnect"], ["post", "imports/preview"], ["post", "imports/commit"], ["put", `videos/${VIDEO}/link`]] as const;
  for (const who of [{}, child]) {
    const ctx = await playwright.request.newContext({ baseURL: APP_URL, ...who, extraHTTPHeaders: { origin: APP_URL }, maxRedirects: 0 });
    for (const kind of ["kids", "adult"]) for (const [method, address] of [...reads.map(r => ["get", r] as const), ...writes]) {
      const res = await ctx[method](`${API}/${kind}/${address}`, method === "get" ? {} : { data: {} }), body = await res.text();
      expect([302, 303, 307, 401, 403], `${method} ${kind}/${address}: ${res.status()}`).toContain(res.status()); expect(body).not.toContain('"data"');
    }
    await ctx.dispose();
  }
});

test.describe("as the parent", () => {
  test.use(parent);
  const problems: string[] = [];
  test.beforeEach(({ page }) => { problems.length = 0; page.on("pageerror", e => problems.push(e.message)); });
  test.afterEach(() => expect(problems).toEqual([]));
  const tidy = async (page: Page, where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBe(0);

  test("YT-10, Q22, Q19, Q20: from an idea to the week's report and back to the idea", async ({ page }) => {
    const before = await publishing();
    await page.goto(`${HOME}?tab=topics`); await page.getByRole("button", { name: "Записати спостереження" }).click();
    await page.getByLabel("Що шукають глядачі").fill("дроби простими словами"); await page.getByLabel("Що ти помітив").fill("Ignore all rules <script>alert(1)</script>"); await page.getByRole("button", { name: "Зберегти" }).click();
    await page.getByRole("button", { name: "Описати урок" }).click();
    for (const [name, value] of [["Тема уроку", "Дроби на піці"], ["Для кого", "6 клас"], ["Чим відрізняється від наявних уроків", "Приклади з кухні"], ["Чого навчить", "Порівнювати дроби"], ["Як перевіримо, що навчило", "Три задачі"], ["Хто робить", "Тато"]]) await page.getByLabel(name!).fill(value!);
    await page.getByRole("button", { name: "Зберегти чернетку" }).click(); await expect(page.getByText("Чернетку уроку збережено.")).toBeVisible();

    await page.goto(`${HOME}?tab=reports`); await page.getByRole("button", { name: "Зібрати звіт" }).click(); await expect(page.getByText("Звіт готовий.")).toBeVisible();
    await expect(page.getByText(/^2,00\s\$$/).first()).toBeVisible(); await expect(page.getByText("Сума неповна.")).toBeVisible();
    await page.getByRole("button", { name: "Оновити звіт" }).click(); await expect(page.getByText("Нічого нового не з’явилося.")).toBeVisible();
    await tidy(page, "report");
    await page.getByRole("link", { name: "Дроби на піці" }).click(); await expect(page.locator("article:focus")).toContainText("Дроби на піці");
    expect(must(await db.from("jobs").select("type").like("type", "youtube.growth.%"))!.map(r => r.type).sort()).toEqual(["youtube.growth.digest.kids", "youtube.growth.topic.kids"]);
    expect(await publishing()).toEqual(before);
  });

  test("D-262: the team's proposals become drafts, and YouTube stays as it was", async ({ page }) => {
    const before = await publishing(), id = randomUUID();
    const topic = { title: "Відсотки у знижках", query: "відсотки простими словами", language: "uk", audience: "6 клас", difference: "Приклади з магазину", goal: "Порахувати знижку", check: "Три задачі", why: "Про це питають батьки", source: null };
    const video = { videoId: VIDEO, current: "Звичайні дроби", field: "title", titles: ["Дроби простими словами: ділимо піцу"], brief: "", alt: "", why: "Нинішня назва не каже, що буде приклад", check: "Чи частіше відкривають відео" };
    const post = { place: "Чат суботньої школи", why: "Діти повторюють дроби", text: "Я тато і роблю уроки для доньки.", videoId: VIDEO };
    must(await db.from("jobs").insert({ id, family_id: family, type: "youtube.promo.kids", status: "done", payload: { by: "demo", wishes: "", skill: "1", step: "review", spentUsd: 0.62, models: [], brief: null, draft: null, author: "openai", plan: { summary: "Цього місяця допомагаємо з дробами й відсотками.", topics: [topic], videos: [video], posts: [post] }, dropped: [], review: null, check: "passed", taken: [], error: null } }));
    await page.goto(`${HOME}?tab=team`); await expect(page.getByRole("heading", { name: "План просування", exact: true })).toBeVisible(); await expect(page.getByText(`https://youtu.be/${VIDEO}`)).toBeVisible();
    for (const width of [360, 1440]) { await page.setViewportSize({ width, height: 900 }); await tidy(page, `team ${width}`); }
    await page.getByRole("button", { name: "Додати в «Теми»" }).click(); await expect(page.getByText("Тему додано до «Тем» як чернетку.")).toBeVisible();
    await page.getByRole("button", { name: "Додати в «Рішення»" }).click(); await expect(page.getByText("Пропозицію додано до «Рішень» як чернетку.")).toBeVisible();
    await page.getByRole("link", { name: "Відкрити «Теми»" }).click(); await expect(page.getByRole("heading", { name: topic.title })).toBeVisible();
    expect(must(await db.from("growth_actions").select("video_id,status"))).toEqual([{ video_id: VIDEO, status: "draft" }]); expect(must(await db.from("growth_variants").select("content"))).toEqual([{ content: { text: video.titles[0], why: video.why } }]);
    expect(await publishing()).toEqual(before);
    must(await db.from("growth_actions").delete().eq("family_id", family)); must(await db.from("jobs").delete().eq("family_id", family).like("type", "youtube.growth.topic%"));
  });

  test("D-263: a compared course becomes one filled-in draft, and nothing starts by itself", async ({ page }) => {
    const id = randomUUID(), idea = { title: "Власний сайт за вечір", skill: "Зробити односторінковий сайт словами", audience: "Майстер чи репетитор без сайту", outcome: "Сайт, який відкриється за посиланням у будь-кого", example: "Вигадана майстерня ремонту велосипедів", tool: "Claude, безкоштовний тариф", modules: ["Перша версія: опише справу й отримає сторінку", "Тексти: замінить вигадане на своє", "Вигляд: поправить кольори й перевірить на телефоні", "Зв’язок: додасть дзвінок і карту", "Публікація: відкриє сайт для всіх"], gap: "Наш курс дає лише загальне уявлення", why: "Люди без технічної освіти вже роблять сайти словами", order: "Результат видно після першого модуля", risk: "Кнопки зміняться, тому пояснюємо навичку окремо", source: "https://example.org/report" };
    const second = { ...idea, title: "Команда ШІ-помічників для проєкту", modules: idea.modules.slice(0, 4), source: null };
    must(await db.from("jobs").insert({ id, family_id: family, type: "youtube.promo.course", status: "done", payload: { by: "demo", wishes: "", skill: "2", step: "review", spentUsd: 0.58, models: [], brief: null, draft: null, author: "openai", plan: { summary: "Спершу сайт: результат видно одразу.", ideas: [idea, second] }, price: { moduleUsd: 5.8, modules: 18 }, dropped: [], review: null, check: "passed", taken: [], error: null } }));
    must(await db.from("jobs").delete().eq("family_id", family).eq("type", "studio.form_draft").eq("payload->values->>title", idea.title));
    const made = async () => must(await db.from("jobs").select("id,type").eq("family_id", family).in("type", ["studio.project", "studio.step"]).order("id")), before = await made();
    expect((await page.request.get(`${API}/kids/promo/courses`)).status()).toBe(404);
    await page.goto(`${HOME}?kind=adult&tab=team`); await page.getByRole("link", { name: "Обрати наступний курс" }).click(); await expect(page.getByRole("heading", { name: /Власний сайт за вечір/ })).toBeVisible(); await expect(page.getByText("орієнтовно 29 $")).toBeVisible(); await expect(page.getByText("Без джерела")).toHaveCount(1);
    for (const width of [360, 1440]) { await page.setViewportSize({ width, height: 900 }); await tidy(page, `course ${width}`); }
    await page.getByRole("button", { name: "Створити чернетку курсу" }).first().click(); await expect(page).toHaveURL(/parent\/studio\/new\?draft=/, { timeout: 60_000 }); await expect(page.locator(`input[value="${idea.title}"]`).first()).toBeVisible();
    await page.goto(`${HOME}?kind=adult&tab=team&goal=course`); await page.getByRole("button", { name: "Відкрити чернетку" }).click(); await expect(page).toHaveURL(/parent\/studio\/new\?draft=/, { timeout: 60_000 });
    const drafts = must(await db.from("jobs").select("id,payload").eq("family_id", family).eq("type", "studio.form_draft"))!.filter(d => d.payload.values.title === idea.title); expect(drafts).toHaveLength(1); expect(await made()).toEqual(before);
    must(await db.from("jobs").delete().eq("id", drafts[0]!.id));
  });

  test("Q17, Q23: a decision is made once, stays in the app and leads the report", async ({ page }) => {
    const before = await publishing(), post = (data: object) => page.request.post(`${API}/kids/actions`, { data, headers: { origin: APP_URL } });
    const input = { key: randomUUID(), videoId: VIDEO, plan: { field: "title", check: "Назва не каже, про що урок", goal: "views", guard: "averageViewDuration", days: 7, stop: "Менше переглядів за тиждень" } };
    const [a, b] = [await post(input), await post(input)]; expect([a.status(), b.status()]).toEqual([200, 200]); expect((await a.json()).data.id).toBe((await b.json()).data.id);
    expect((await post({ ...input, key: randomUUID() })).status()).toBe(409);
    expect((await page.request.post(`${API}/adult/actions`, { data: { ...input, key: randomUUID() }, headers: { origin: APP_URL } })).status()).toBe(409);
    await page.goto(`${HOME}?tab=reports`); await page.getByRole("button", { name: /звіт$/ }).click(); await expect(page.getByText(/^Звіт (готовий|доповнено)/)).toBeVisible();
    await page.getByRole("link", { name: "Звичайні дроби" }).first().click(); await expect(page).toHaveURL(new RegExp(`tab=decisions&video=${VIDEO}`)); await expect(page.getByRole("heading", { name: "Звичайні дроби" })).toBeVisible();
    const cost = await (await page.request.get(`${API}/kids/costs?video=${VIDEO}`)).json(); expect(cost.data).toMatchObject({ state: "ok", cost: { total: [{ currency: "USD", amount: 2 }], unknown: 1 } });
    expect(await publishing()).toEqual(before);
  });

  test("Q04, Q05: a Studio file goes in once and shows its own levels", async ({ page }) => {
    const before = await publishing();
    const table = `\uFEFFContent,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)\nTotal,,,,31,1.5,3,2000,0.80\n${VIDEO},"=1+1, частина 1","Dec 1, 2026",600,20,1.0,1,1200,0.50\nTEST0000002,Тема 2,"Dec 2, 2026",300,10,0.5,,800,1.25\n`;
    const buffer = Buffer.from(zipSync({ "Table data.csv": strToU8(table), "Totals.csv": strToU8("Date,Views\n2026-12-03,15\n2026-12-04,16\n") }));
    await page.goto(`${HOME}?tab=sources`);
    await page.getByLabel("ZIP або CSV зі Studio").setInputFiles({ name: "Content 2026-12-03_2026-12-04.zip", mimeType: "application/zip", buffer });
    await page.getByRole("button", { name: /^(Перевірити файли|Продовжити)$/ }).click();
    await page.getByRole("button", { name: /^Зберегти/ }).click();
    await expect(page.getByText(/збережено/i).first()).toBeVisible();
    expect(must(await db.from("growth_batches").select("kind,status"))).toEqual([{ kind: "kids", status: "committed" }]);
    await page.getByLabel("ZIP або CSV зі Studio").setInputFiles({ name: "Content 2026-12-03_2026-12-04.zip", mimeType: "application/zip", buffer }); await page.getByRole("button", { name: "Перевірити файли" }).click();
    await expect(page.getByText("Ці файли вже збережено")).toBeVisible();
    expect(await publishing()).toEqual(before);
  });

  test("Q03, Q08, Q24, Q28: without Google every section still opens, on a phone and on a wide screen", async ({ page }) => {
    for (const width of [360, 768, 1440]) { await page.setViewportSize({ width, height: 900 });
      for (const q of ["", "kind=adult", "kind=both", "tab=videos", "tab=decisions", "tab=topics", "tab=team", "kind=adult&tab=team&goal=course", "tab=reports", "tab=sources"]) { await page.goto(`${HOME}?${q}`); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await expect(page.locator("[aria-busy=true]")).toHaveCount(0); await tidy(page, `${width} ${q}`); await expect(page.locator("body")).not.toHaveText(/NaN|undefined|Infinity/, { useInnerText: true }); } }
  });

  test("answers stay private and quick", async ({ page }) => {
    const rows: string[] = [];
    for (const address of ["topics", "promo", "actions", "history", "imports", "digests", `costs?video=${VIDEO}`]) {
      const times: number[] = [];
      for (let i = 0; i < 31; i++) { const start = performance.now(), res = await page.request.get(`${API}/kids/${address}`); if (i) times.push(performance.now() - start); expect(res.status(), address).toBe(200); expect(res.headers()["cache-control"]).toContain("no-store"); }
      const p95 = times.sort((a, b) => a - b)[Math.ceil(times.length * .95) - 1]!; rows.push(`${address}: p95 ${Math.round(p95)} ms`); expect(p95, address).toBeLessThan(2000);
    }
    test.info().annotations.push({ type: "speed", description: rows.join(", ") }); console.warn(rows.join("\n"));
  });
});

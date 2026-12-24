// YTGC T3: node docs/design/youtube-growth/check.cjs [screenshot dir]. Offline, synthetic data only.
const { chromium } = require("playwright"), path = require("path"), assert = require("assert");
const page0 = "file://" + path.join(__dirname, "index.html"), out = process.argv[2];
const STATES = ["ok", "none", "empty", "partial", "slow", "auth", "quota", "wrong", "version", "tablet", "off"];
const ROUTES = ["kids/overview", "adult/overview", "both/overview", "kids/videos", "adult/videos", "kids/video/k1", "kids/decisions/k1", "adult/sources"];
(async () => {
  const browser = await chromium.launch(); const errors = [], requests = []; let screens = 0;
  const open = async (width, height = 900, scale = 1) => { const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale }); p.on("pageerror", e => errors.push(e.message)); p.on("request", r => { if (!r.url().startsWith("file:")) requests.push(r.url()); }); return p; };
  const set = (p, id, v) => p.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event("change")); }, [id, v]);
  const ready = p => p.waitForFunction(() => !document.querySelector("[aria-busy]"));
  // Q24: no horizontal overflow. 720 = 1440 px at 200%, 180 = 360 px at 200%.
  await Promise.all([180, 360, 720, 768, 1440].map(async w => {
    const p = await open(w); await p.goto(page0);
    for (const step of ["1", "2"]) { await set(p, "d-step", step); for (const s of STATES) { await set(p, "d-state", s); for (const r of ROUTES) {
      await p.evaluate(h => { location.hash = "#/" + h; }, r); await p.evaluate(() => { seq++; loading = false; draw(); }); screens++;
      const bad = await p.evaluate(() => { const d = document.documentElement; return { over: d.scrollWidth - d.clientWidth, small: [...document.querySelectorAll("main button,main select,main .seg a,main .tabs a")].filter(e => e.getBoundingClientRect().height < 44).map(e => e.id || e.textContent), unnamed: [...document.querySelectorAll("main button,main a")].filter(e => !e.textContent.trim()).length, nolabel: [...document.querySelectorAll("main select,main input,main textarea")].filter(e => !e.labels.length).length }; });
      assert.deepEqual(bad, { over: 0, small: [], unnamed: 0, nolabel: 0 }, `${w} ${step} ${s} ${r}: ${JSON.stringify(bad)}`);
    } } }
  }));
  const p = await open(1440); await p.goto(page0); await ready(p);
  // Q08: a late kids answer never replaces adult; the channel change drops video, format, subject, language.
  await set(p, "d-step", "2"); await p.goto(page0 + "#/kids/videos?fmt=short&sub=Математика&lang=uk&p=7"); await set(p, "d-step", "2"); await ready(p);
  await p.click("#refresh"); await p.click("#ch-adult"); await p.waitForTimeout(700);
  assert.equal(await p.evaluate(() => location.hash), "#/adult/videos?p=7"); assert.match(await p.innerText("main"), /Модуль 1/); assert.doesNotMatch(await p.innerText("main"), /Площа круга/);
  await p.goto(page0 + "#/adult/video/k1"); await ready(p); assert.match(await p.innerText("main"), /Такого відео на цьому каналі немає/);
  // Q08: one source missing, the other panel still works, no sum of channels.
  await p.goto(page0 + "#/both/overview"); await set(p, "d-state", "none"); await ready(p);
  assert.match(await p.innerText('section[aria-label="Дитячий канал"]'), /Перегляди/); assert.match(await p.innerText('section[aria-label="Дорослі курси"]'), /Немає джерела/);
  // Failures never look like zeros.
  await p.goto(page0 + "#/kids/overview"); for (const s of ["slow", "auth", "quota", "wrong", "none"]) { await set(p, "d-state", s); await ready(p); assert.equal(await p.locator(".kpi").count(), 0, s); }
  await set(p, "d-state", "partial"); await ready(p); assert.equal(await p.locator("tbody tr", { hasText: "немає даних" }).count(), 2);
  // Back keeps the list, its filter and the focus.
  await set(p, "d-state", "ok"); await set(p, "d-step", "2"); await p.goto(page0 + "#/kids/videos?fmt=long"); await ready(p); await set(p, "d-step", "2"); await ready(p);
  await p.focus("#v-k5"); await p.keyboard.press("Enter"); await p.waitForSelector("#back"); await p.keyboard.press("Tab"); await p.focus("#back"); await p.keyboard.press("Enter"); await p.waitForSelector("#v-k5");
  assert.equal(await p.evaluate(() => document.activeElement.id), "v-k5"); assert.match(p.url(), /fmt=long/);
  // Overview to decision with a version conflict; the text survives, nothing goes to YouTube.
  await set(p, "d-state", "version"); await p.goto(page0 + "#/kids/decisions/k1"); await ready(p); await set(p, "d-step", "2"); await set(p, "d-state", "version"); await ready(p);
  await p.click("#form button[type=submit]"); assert.match(await p.innerText("#g-err"), /Запиши/);
  await p.fill("#g-idea", "Моя ідея"); await p.click("#form button[type=submit]"); assert.match(await p.innerText("#form-msg"), /іншій вкладці/); assert.equal(await p.inputValue("#g-idea"), "Моя ідея");
  await p.click("#c-mine"); await p.waitForSelector("text=На YouTube не застосовано");
  // Keyboard: chart, dialog, Escape returns the focus; revoke needs a second confirmation.
  await p.goto(page0 + "#/kids/overview"); await ready(p); await p.focus("#svg-kids"); await p.keyboard.press("ArrowLeft"); assert.match(await p.innerText("#tip-kids"), /20 груд.*переглядів/);
  assert.notEqual(await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none");
  await p.goto(page0 + "#/kids/sources"); await ready(p); await p.focus("#b-rev"); await p.keyboard.press("Enter"); await p.click("#dlg-yes"); assert.match(await p.innerText("#dlg-err"), /позначку/);
  await p.keyboard.press("Escape"); assert.equal(await p.evaluate(() => document.activeElement.id), "b-rev");
  await p.click("#b-off"); await p.click("#dlg-yes"); assert.match(await p.innerText("main"), /Публікація уроків працює/);
  // Contrast of every visible text in both themes (WCAG AA).
  for (const theme of ["light", "dark"]) for (const r of ROUTES) { await p.goto(page0 + "#/" + r); await set(p, "d-step", "2"); await set(p, "d-theme", theme); await ready(p);
    const low = await p.evaluate(() => { const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); const paint = l => { c.clearRect(0, 0, 1, 1); for (const x of l) { c.fillStyle = x; c.fillRect(0, 0, 1, 1); } return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }; const lum = a => a.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0); const bad = [];
      for (const e of document.querySelectorAll("body *")) { if (!e.checkVisibility() || e.closest(":disabled,.vh,svg") || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue; const bgs = []; for (let x = e; x; x = x.parentElement) bgs.unshift(getComputedStyle(x).backgroundColor); const b = lum(paint(bgs)), f = lum(paint([...bgs, getComputedStyle(e).color])); const k = (Math.max(b, f) + .05) / (Math.min(b, f) + .05); if (k < 4.5) bad.push(e.textContent.trim().slice(0, 30) + " " + k.toFixed(2)); } return bad; });
    assert.deepEqual(low, [], theme + " " + r); }
  if (out) { for (const [name, w, h, r, s, step] of [["kids-phone", 360, 780, "kids/overview", "ok", "1"], ["adult-phone-videos", 360, 780, "adult/videos", "ok", "2"], ["both-phone", 360, 780, "both/overview", "none", "1"], ["kids-desktop", 1440, 900, "kids/overview", "ok", "1"], ["adult-desktop-videos", 1440, 900, "adult/videos", "ok", "2"], ["both-desktop", 1440, 900, "both/overview", "ok", "1"], ["partial-desktop", 1440, 900, "kids/overview", "partial", "1"], ["conflict-desktop", 1440, 900, "kids/overview", "wrong", "1"]]) {
    const q = await open(w, h, 2); await q.goto(page0 + "#/" + r); await set(q, "d-step", step); await set(q, "d-state", s); await ready(q); await q.screenshot({ path: path.join(out, name + ".png"), fullPage: true }); } }
  assert.deepEqual(errors, []); assert.deepEqual(requests, []); console.log(`OK: ${screens} screens, no overflow, no page errors, no network requests`); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });

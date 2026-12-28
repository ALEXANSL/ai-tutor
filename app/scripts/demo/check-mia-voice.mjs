// Runs exactly the script embedded in the downloadable page. No browser, network or packages.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { strict as assert } from "node:assert";
import { test } from "node:test";

const html = readFileSync(new URL("../../../docs/demo/mia-voice.html", import.meta.url), "utf8");
const script = html.match(/<script>\n([\s\S]*)<\/script>/)?.[1];
assert.ok(script, "Expected embedded demo script");
assert.ok(html.includes("connect-src 'none'"), "Network must be blocked");
const context = { performance, setTimeout, clearTimeout, AbortController, Response, ReadableStream, TextEncoder, TextDecoder };
runInNewContext(script, context);
const { scenarios, voiceScenario, memoryScenario } = context.miaDemo;
const find = (result, name) => result.events.find(e => e.type === name);
const metrics = ({ soundMs, firstMs, micGapMs, requests, overlap, saved }) => ({ soundMs, firstMs, micGapMs, requests, overlap, records: saved.length });
const run = mode => voiceScenario(scenarios[mode], new AbortController().signal);

test("fast stream opens before final packet without a waiting cue", async () => {
  const r = await run("fast");
  assert.equal(r.firstBeforeFinal, true);
  assert.equal(find(r, "cue-start"), undefined);
  assert.equal(r.overlap, false);
  assert.equal(r.requests, 1);
  assert.equal(r.saved.length, 1);
  assert.ok(find(r, "mic"));
  console.log("fast", metrics(r));
});
test("slow stream finishes the waiting cue before the first phrase", async () => {
  const r = await run("slow");
  assert.ok(find(r, "cue-start"));
  assert.ok(find(r, "first-start").ms >= find(r, "cue-end").ms);
  assert.equal(r.overlap, false);
  assert.equal(r.saved.length, 1);
  assert.ok(find(r, "mic"));
  console.log("slow", metrics(r));
});
test("broken stream finishes its first phrase and reports the interruption", async () => {
  const r = await run("broken");
  assert.ok(find(r, "rest-start").message.includes("обірвався"));
  assert.ok(find(r, "rest-start").ms >= find(r, "first-end").ms);
  assert.equal(r.saved.length, 1);
  assert.equal(r.overlap, false);
  console.log("broken", metrics(r));
});
test("timeout preserves a phrase that began before the 20 s deadline", async () => {
  const r = await run("timeout");
  assert.ok(find(r, "first-start").ms < 20000);
  assert.ok(find(r, "first-end").ms >= find(r, "network-stop").ms);
  assert.ok(find(r, "network-stop"));
  assert.ok(find(r, "rest-start").message.includes("обірвався"));
  assert.equal(r.overlap, false);
  assert.equal(r.saved.length, 1);
  console.log("timeout", metrics(r));
});
test("interrupt saves the audible opening once and resumes simulated microphone", async () => {
  const controller = new AbortController();
  const r = await voiceScenario(scenarios.fast, controller.signal, row => {
    if (row.type === "first-start") setTimeout(() => controller.abort("interrupt"), 100);
  });
  assert.ok(find(r, "first-stop"));
  assert.ok(find(r, "mic"));
  assert.equal(r.saved.length, 1);
  assert.equal(r.overlap, false);
  console.log("interrupt", metrics(r));
});
test("stop during a cue does not restart the microphone or save the cue", async () => {
  const controller = new AbortController();
  const r = await voiceScenario(scenarios.slow, controller.signal, row => {
    if (row.type === "cue-start") setTimeout(() => controller.abort("stop"), 100);
  });
  assert.ok(find(r, "cue-stop"));
  assert.ok(find(r, "closed"));
  assert.equal(find(r, "mic"), undefined);
  assert.equal(r.saved.length, 0);
  assert.equal(r.overlap, false);
  console.log("stop", metrics(r));
});
test("all eight synthetic social/course/memory examples pass", () => {
  const evidence = memoryScenario();
  assert.equal(evidence.length, 8);
  assert.ok(evidence.every(row => row.passed));
});

test("page controls render memory evidence and the selected voice scenario", async () => {
  const element = () => ({
    textContent: "", disabled: false, value: "fast", children: [],
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren() { this.children = []; },
  });
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement: element,
    createTextNode: text => text,
  };
  runInNewContext(script, { ...context, document });
  const el = id => document.getElementById(id);
  el("memory").onclick();
  assert.match(el("result").textContent, /8\/8/);
  assert.equal(el("timeline").children.length, 8);
  const fullRun = el("run").onclick();
  assert.equal(el("interrupt").disabled, false);
  await fullRun;
  assert.equal(el("run").disabled, false);
  assert.equal(el("status").textContent, "Слухає (імітація)");
  assert.match(el("result").textContent, /0 реальних/);
  assert.match(el("result").textContent, /Накладання: Немає/);
});

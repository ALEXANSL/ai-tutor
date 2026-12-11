/* global chrome */
import { collectEsSchool } from "./collector.mjs";
import { syncRange, syncDue } from "./auto.mjs";

const APP = "https://ai-tutor-8zmb.vercel.app";
const APP_ORIGINS = ["https://aitutorua.com", APP];
const DIARY = "https://diary.eschool-ua.com/";

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  let trusted = false;
  try { const url = new URL(sender.url || sender.tab?.url || ""); trusted = APP_ORIGINS.includes(url.origin) && url.pathname === "/parent/school"; } catch { /* Ignore other senders. */ }
  if (!trusted || !["eschool.read", "eschool.clear", "eschool.pair"].includes(message?.type)) return false;
  (async () => {
    if (message.type === "eschool.pair") {
      if (typeof message.token !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(message.token)) { reply({ ok: false }); return; }
      await chrome.storage.local.set({ autoToken: message.token, autoLastOk: 0, autoLastTry: 0 });
      await ensureAlarm(); reply({ ok: true });
      void autoSync("paired");
      return;
    }
    const { eschoolPacket: value } = await chrome.storage.session.get("eschoolPacket");
    if (message.type === "eschool.clear") { if (value?.packet?.packetId === message.packetId) await chrome.storage.session.remove("eschoolPacket"); reply({ cleared: true }); return; }
    if (!value || value.expiresAt < Date.now()) { await chrome.storage.session.remove("eschoolPacket"); reply({ packet: null }); return; }
    reply({ packet: value.packet });
  })().catch(() => reply({ packet: null, ok: false }));
  return true;
});

/* D-157: daily automatic sync. Every two hours (and whenever the diary is opened) the helper
 * checks whether a day has passed since the last successful sync; if so it reads this week and
 * the next one from the diary with the parent's own browser session and sends them to the tutor. */
async function ensureAlarm() {
  if (!(await chrome.alarms.get("eschool-auto"))) await chrome.alarms.create("eschool-auto", { delayInMinutes: 2, periodInMinutes: 120 });
}
chrome.runtime.onInstalled.addListener(() => { void ensureAlarm(); });
chrome.runtime.onStartup.addListener(() => { void ensureAlarm(); });
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === "eschool-auto") void autoSync("alarm"); });
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === "complete" && tab.url?.startsWith(DIARY)) void autoSync("diary", tabId);
});

let running = false;
async function badge(text, title) {
  await chrome.action.setBadgeText({ text }).catch(() => undefined);
  if (text) await chrome.action.setBadgeBackgroundColor({ color: "#d14b3a" }).catch(() => undefined);
  await chrome.action.setTitle({ title: title || "Прочитати щоденник" }).catch(() => undefined);
}

function waitForLoad(tabId, ms) {
  return new Promise(resolve => {
    const done = () => { chrome.tabs.onUpdated.removeListener(listener); clearTimeout(timer); resolve(); };
    const listener = (id, change) => { if (id === tabId && change.status === "complete") done(); };
    const timer = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function autoSync(reason, openTabId) {
  if (running) return;
  const state = await chrome.storage.local.get(["autoToken", "autoLastOk", "autoLastTry"]);
  if (!state.autoToken || !syncDue(Date.now(), state.autoLastOk || 0, state.autoLastTry || 0, reason)) return;
  running = true;
  let created = null;
  try {
    await chrome.storage.local.set({ autoLastTry: Date.now() });
    let tabId = openTabId;
    if (!tabId) {
      const [open] = await chrome.tabs.query({ url: `${DIARY}*` });
      if (open?.id) tabId = open.id;
      else {
        created = await chrome.tabs.create({ url: DIARY, active: false });
        tabId = created.id;
        await waitForLoad(tabId, 45000);
        await new Promise(resolve => setTimeout(resolve, 4000));
      }
    }
    const { start, end } = syncRange(new Date());
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: collectEsSchool, args: [start, end] });
    const packet = result?.result;
    if (!packet || packet.error || packet.schemaVersion !== 1) {
      const error = String(packet?.error || "ESCHOOL-READ");
      if (/ESCHOOL-LOGIN/.test(error)) await badge("!", "Увійди в щоденник — помічник синхронізує його сам");
      else await badge("!", `Автосинхронізація не вдалася: ${error.slice(0, 120)}`);
      return;
    }
    const response = await fetch(`${APP}/api/eschool/sync`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${state.autoToken}` }, body: JSON.stringify(packet), cache: "no-store" });
    if (response.status === 401) { await chrome.storage.local.remove("autoToken"); await badge("!", "Під’єднай помічник ще раз у репетиторі: Єдина школа → Увімкнути автосинхронізацію"); return; }
    if (!response.ok) { const body = await response.json().catch(() => ({})); await badge("!", `Репетитор не прийняв дані: ${String(body.error || response.status).slice(0, 120)}`); return; }
    await chrome.storage.local.set({ autoLastOk: Date.now() });
    await badge("", "");
  } catch (error) {
    await badge("!", `Автосинхронізація не вдалася: ${String(error?.message || error).slice(0, 120)}`);
  } finally {
    if (created?.id) await chrome.tabs.remove(created.id).catch(() => undefined);
    running = false;
  }
}

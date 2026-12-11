/* global chrome */
// The tutor is served on its own domain and on the original Vercel address; both are trusted.
const APP_ORIGINS = ["https://aitutorua.com", "https://ai-tutor-8zmb.vercel.app"];
window.addEventListener("message", event => {
  if (event.source !== window || !APP_ORIGINS.includes(event.origin) || location.pathname !== "/parent/school") return;
  const data = event.data;
  if (!data || typeof data.nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(data.nonce)) return;
  if (data.type === "AI_TUTOR_ESCHOOL_PAIR") {
    // D-157: the device token for the daily automatic sync (never the diary password).
    if (typeof data.token !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(data.token)) return;
    chrome.runtime.sendMessage({ type: "eschool.pair", token: data.token }, response => {
      if (chrome.runtime.lastError) return;
      window.postMessage({ type: "AI_TUTOR_ESCHOOL_PAIRED", nonce: data.nonce, ok: !!response?.ok }, event.origin);
    });
    return;
  }
  if (!["AI_TUTOR_ESCHOOL_READ", "AI_TUTOR_ESCHOOL_CLEAR"].includes(data.type)) return;
  chrome.runtime.sendMessage({ type: data.type === "AI_TUTOR_ESCHOOL_READ" ? "eschool.read" : "eschool.clear", packetId: data.packetId }, response => {
    if (chrome.runtime.lastError) return;
    window.postMessage({ type: "AI_TUTOR_ESCHOOL_RESULT", nonce: data.nonce, packet: response?.packet ?? null }, event.origin);
  });
});

/* global chrome */
window.addEventListener("message", event => {
  if (event.source !== window || event.origin !== "https://ai-tutor-8zmb.vercel.app" || location.pathname !== "/parent/school") return;
  const data = event.data;
  if (!data || typeof data.nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(data.nonce)) return;
  if (data.type === "AI_TUTOR_ESCHOOL_PAIR") {
    // D-157: the device token for the daily automatic sync (never the diary password).
    if (typeof data.token !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(data.token)) return;
    chrome.runtime.sendMessage({ type: "eschool.pair", token: data.token }, response => {
      if (chrome.runtime.lastError) return;
      window.postMessage({ type: "AI_TUTOR_ESCHOOL_PAIRED", nonce: data.nonce, ok: !!response?.ok }, "https://ai-tutor-8zmb.vercel.app");
    });
    return;
  }
  if (!["AI_TUTOR_ESCHOOL_READ", "AI_TUTOR_ESCHOOL_CLEAR"].includes(data.type)) return;
  chrome.runtime.sendMessage({ type: data.type === "AI_TUTOR_ESCHOOL_READ" ? "eschool.read" : "eschool.clear", packetId: data.packetId }, response => {
    if (chrome.runtime.lastError) return;
    window.postMessage({ type: "AI_TUTOR_ESCHOOL_RESULT", nonce: data.nonce, packet: response?.packet ?? null }, "https://ai-tutor-8zmb.vercel.app");
  });
});

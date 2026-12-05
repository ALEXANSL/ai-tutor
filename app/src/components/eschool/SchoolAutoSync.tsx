"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { pairSchoolDeviceAction, unpairSchoolDeviceAction } from "@/app/actions/auto-prep";
import { parentButton } from "@/app/parent/ui";

export interface SchoolDeviceStatus { pairedAt: string; lastSyncAt: string | null; lastCount: number | null; lastError: string | null; lastErrorAt: string | null }
const when = (value: string) => new Date(value).toLocaleString("uk-UA", { timeZone: "Europe/Kiev", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** D-157: hand the Chrome helper a device token, so it syncs the diary once a day by itself. */
export function SchoolAutoSync({ device }: { device: SchoolDeviceStatus | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const nonce = useRef(""); const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== "AI_TUTOR_ESCHOOL_PAIRED" || !nonce.current || event.data.nonce !== nonce.current) return;
      if (timer.current) clearTimeout(timer.current); nonce.current = ""; setPending(false);
      if (event.data.ok) { setNotice("Готово. Помічник сам читатиме щоденник раз на день, коли Chrome відкритий і ви увійшли в щоденник."); router.refresh(); }
      else setError("Помічник не прийняв ключ. Онови помічник і спробуй ще раз.");
    };
    window.addEventListener("message", receive); return () => { window.removeEventListener("message", receive); if (timer.current) clearTimeout(timer.current); };
  }, [router]);
  async function pair() {
    if (pending) return; setPending(true); setError(""); setNotice("");
    const result = await pairSchoolDeviceAction();
    if (result.status === "error") { setError(result.message); setPending(false); return; }
    nonce.current = crypto.randomUUID();
    window.postMessage({ type: "AI_TUTOR_ESCHOOL_PAIR", nonce: nonce.current, token: result.token }, window.location.origin);
    timer.current = setTimeout(() => { nonce.current = ""; setPending(false); setError("Помічник не відповів. Встанови або онови помічник до версії 0.2 (інструкція нижче), онови цю сторінку й натисни ще раз."); }, 5000);
  }
  async function unpair() {
    if (pending) return; setPending(true); setError("");
    try { const result = await unpairSchoolDeviceAction(); if (result.status === "error") setError(result.message); else { setNotice("Автосинхронізацію вимкнено."); router.refresh(); } }
    finally { setPending(false); }
  }
  return <div className="rounded-xl border border-p-line p-4">
    <h3 className="font-bold">Щоденна автосинхронізація</h3>
    {device ? <div className="mt-1 space-y-1 text-sm">
      <p>{device.lastSyncAt ? `Увімкнено. Остання автосинхронізація: ${when(device.lastSyncAt)}${device.lastCount !== null ? `, записів: ${device.lastCount}` : ""}.` : "Увімкнено. Помічник ще не надсилав даних: відкрийте Chrome і увійдіть у щоденник."}</p>
      {device.lastError && device.lastErrorAt && <p className="text-p-danger">Остання спроба {when(device.lastErrorAt)} не вдалася: {device.lastError}</p>}
    </div> : <p className="mt-1 text-sm text-p-muted">Помічник у Chrome на комп’ютері може сам читати поточний і наступний тиждень раз на день і надсилати сюди, без кнопок. Пароль від щоденника він не бачить і нікуди не передає.</p>}
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={pending} onClick={() => { void pair(); }} className={parentButton}>{device ? "Під’єднати помічник ще раз" : "Увімкнути автосинхронізацію"}</button>{device && <button type="button" disabled={pending} onClick={() => { void unpair(); }} className="min-h-11 rounded-xl border border-p-line px-3 text-sm">Вимкнути</button>}</div>
    {error && <p role="alert" className="mt-2 text-sm text-p-danger">{error}</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-p-primary">{notice}</p>}
  </div>;
}

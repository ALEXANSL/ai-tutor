"use client";
import { useEffect, useRef, useState } from "react";
import type { ConnectionView, DisconnectReceipt, GrowthError } from "@/lib/youtube-growth/contracts";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { CHANNEL_NAME } from "@/lib/youtube-growth/view";
import { Note, button, card, dangerButton, mainButton } from "../ui";
import { StudioFiles } from "../imports/StudioFiles";
import { ConnectionNote } from "./Connection";

type Mode = DisconnectReceipt["mode"];
const ASK: Record<Mode, { title: string; lines: string[]; yes: string }> = {
  off: { title: "Вимкнути аналітику?", yes: "Вимкнути", lines: ["Застосунок забуде ключ до статистики цього каналу.", "Публікація уроків і Google Drive працюватимуть далі. Підключити аналітику знову можна будь-коли."] },
  revoke: { title: "Відкликати доступ Google?", yes: "Відкликати все", lines: ["Google забере в застосунку всі дозволи, які дав цей акаунт, а не лише аналітику.", "Зупиняться також викладання уроків на YouTube і Google Drive, якщо їх підключено цим акаунтом. Їх доведеться підключати заново.", "Якщо потрібно прибрати лише статистику, обери «Вимкнути аналітику»."] },
};
const receiptText = (r: DisconnectReceipt) => r.mode === "off" ? "Аналітику вимкнено, ключ стерто. Дозволи в Google лишилися, публікація працює."
  : r.revokedAtGoogle ? "Google забрав у застосунку всі дозволи цього акаунта, ключ аналітики стерто." : "Ключ аналітики стерто. Google уже не знав цього ключа, тож перевір дозволи на сторінці свого акаунта Google.";

export function Sources({ connection, when, onChanged }: { connection: ConnectionView; when: (iso: string) => string; onChanged: () => void }) {
  const [ask, setAsk] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<DisconnectReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null), result = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ask && !dialog.current?.open) dialog.current?.showModal(); }, [ask]);
  // The buttons are gone after a success, so the focus goes to what happened.
  useEffect(() => { if (receipt) result.current?.focus(); }, [receipt]);

  async function run(mode: Mode) {
    if (busy || !connection.version) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/parent/youtube-growth/${connection.kind}/disconnect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode, version: connection.version, ...(mode === "revoke" ? { confirmed: true } : {}) }) });
      const body = await res.json() as { data: DisconnectReceipt } | { error: GrowthError };
      if ("data" in body) setReceipt(body.data); else setError(body.error.message);
      onChanged();
    } catch { setError("Немає зв’язку із застосунком. Ключ міг лишитися: онови сторінку й перевір."); }
    finally { setBusy(false); dialog.current?.close(); }
  }

  return <div className="grid grid-cols-1 gap-4 break-words">
    <div ref={result} tabIndex={-1} role="status" className="outline-none">{receipt && <Note tone="ok" title="Готово">{receiptText(receipt)}</Note>}</div>
    {error && <div role="alert"><Note tone="bad" title="Не вдалося">{error}</Note></div>}
    <section className={`${card} grid grid-cols-1 gap-3`}>
      <h2 className="text-lg font-bold">YouTube Analytics · {connection.channelTitle ?? CHANNEL_NAME[connection.kind]}</h2>
      {connection.state === "connected" ? <p>✓ Підключено{connection.verifiedAt && ` ${when(connection.verifiedAt)}`}.</p> : <ConnectionNote connection={connection} />}
      <p className="text-sm text-p-muted">Дозвіл лише на читання статистики й списку відео. Прочитане наживо не зберігається в застосунку й не передається моделям ШІ.</p>
      {connection.version && (connection.canManage ? <div className="flex flex-wrap gap-3">
        <button type="button" className={button} onClick={() => setAsk("off")}>Вимкнути аналітику</button>
        <button type="button" className={dangerButton} onClick={() => setAsk("revoke")}>Відкликати доступ Google</button>
      </div> : <p className="text-sm">Підключити чи вимкнути аналітику можна, увійшовши своїм акаунтом Google, не з режиму тата.</p>)}
    </section>
    {GROWTH_FLAGS.imports && <StudioFiles kind={connection.kind} canManage={connection.canManage} when={when} />}
    <section className={card}>
      <h2 className="mb-2 text-lg font-bold">Поки недоступно</h2>
      <ul className="grid list-disc gap-2 pl-5 text-sm">
        <li><b>Покази й CTR обкладинок наживо.</b> Перевіряємо, чи Google віддає їх застосунку. Поки дивись у YouTube Studio{GROWTH_FLAGS.imports && " або додай файл звідти"}.</li>
        {!GROWTH_FLAGS.imports && <li><b>Файли зі Studio.</b> Запасний шлях, наступний етап.</li>}
        <li><b>Крива утримання.</b> Пізніше.</li>
      </ul>
    </section>
    {ask && <dialog ref={dialog} aria-labelledby="growth-ask" onClose={() => setAsk(null)} onCancel={e => { if (busy) e.preventDefault(); }} className="m-auto w-[calc(100%_-_2rem)] max-w-lg rounded-2xl border border-p-line bg-p-surface p-5 text-p-text backdrop:bg-black/60">
      <h2 id="growth-ask" className="text-xl font-bold">{ASK[ask].title}</h2>
      {ASK[ask].lines.map(line => <p key={line} className="mt-3 text-sm leading-relaxed">{line}</p>)}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" autoFocus disabled={busy} className={button} onClick={() => dialog.current?.close()}>Скасувати</button>
        <button type="button" disabled={busy} className={ask === "revoke" ? dangerButton : mainButton} onClick={() => void run(ask)}>{busy ? "Зачекай…" : ASK[ask].yes}</button>
      </div>
    </dialog>}
  </div>;
}

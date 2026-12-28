"use client";
import { useState } from "react";
import { overview } from "@/lib/mia-session";
import { readVoice } from "@/app/actions/mia-archive";

type Rows = Awaited<ReturnType<typeof readVoice>>;
export function VoiceArchive({ resume }: { resume: (turns: Rows) => void }) {
  const [rows, setRows] = useState<Rows>([]);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  async function load(offset: number) {
    setBusy(true);
    setError(false);
    try {
      const page = await readVoice(offset);
      setRows(prev => offset ? [...prev, ...page] : page);
      setMore(page.length === 25);
    } catch { setError(true); } finally { setBusy(false); }
  }
  const sessions = [...new Set(rows.map(t => t.session))];
  return <details className="text-sm" onToggle={e => { if (e.currentTarget.open) void load(0); }}>
    <summary className="cursor-pointer py-3">Архів голосових чатів</summary>
    {error && <p role="alert">Архів недоступний.</p>}
    {busy ? <p>Завантажую…</p> : !error && !rows.length && <p>Збережених розмов поки немає.</p>}
    {sessions.map(id => {
      const turns = rows.filter(t => t.session === id).reverse();
      const summary = overview(turns);
      const last = turns[turns.length - 1]!;
      return <details key={id} className="my-2 wrap-anywhere">
        <summary className="cursor-pointer py-2">{new Date(last.at).toLocaleString("uk-UA")} · {summary.title} · {summary.topics}</summary>
        <p className="mb-2">Коротко · {summary.synopsis}</p>
        {turns.map(t => <div key={t.id} className="mb-3"><time dateTime={t.at}>{new Date(t.at).toLocaleString("uk-UA")}</time>
          <p><b>Ти</b> · {t.question}</p><p><b>Асистент</b> · {t.answer}</p></div>)}
        <button type="button" className="min-h-11 font-bold" onClick={() => resume(turns)}>Продовжити розмову</button>
      </details>;
    })}
    {more && <button type="button" className="min-h-11" disabled={busy} onClick={() => void load(rows.length)}>Старіші репліки</button>}
  </details>;
}

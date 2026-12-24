"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Panel } from "@/app/parent/ui";
import type { ApprovalStatus, MemoryResult } from "@/server/jarvis/memory";

export type Evidence = MemoryResult["items"][number];
export type EvidenceSource = {
  roomId: string;
  label: string;
  state: "current" | "stale" | "unavailable";
  checkedAt?: string;
  /** Only addresses inside the parent cabinet are rendered as links. */
  href?: string;
};
/** Built on the server after requireParentAccess(). An empty result and a failed read are different states. */
export type EvidenceView =
  | { kind: "failed" }
  | { kind: "ready"; memory: MemoryResult; sources: readonly EvidenceSource[] };

const KIND: Record<Evidence["kind"], string> = {
  decision: "Рішення", approval: "Запит на погодження", question: "Відкрите питання", proposal: "Пропозиція",
};
const STATUS: Record<ApprovalStatus, string> = {
  pending: "Чекає на тебе", approved: "Погоджено", returned: "Повернуто на доопрацювання", deferred: "Відкладено",
};
const AUTHOR: Record<Evidence["author"], string> = { owner: "ти", agent: "ШІ-агент" };
const idOf = (e: Evidence) => JSON.stringify([e.itemId, e.revision]);

function when(iso: string | undefined, timeZone: string) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(at);
}

/** Shows records only; `actions` lets the page add what the parent may do with an opened one. */
export function EvidencePanel({ view, timeZone, actions }: {
  view: EvidenceView; timeZone: string; actions?: (record: Evidence, close: () => void) => React.ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const memory = view.kind === "ready" ? view.memory : null;
  const sources = view.kind === "ready" ? view.sources : [];
  // Only unanswered requests wait for the parent; answered ones are evidence.
  const approvals = (memory?.approvals ?? []).filter(e => e.approval === "pending");
  const evidence = (memory?.items ?? []).filter(e => e.approval !== "pending");
  // Looked up again on every render: a record that is no longer readable closes itself.
  const open = selected ? [...approvals, ...evidence].find(e => idOf(e) === selected) : undefined;
  const isOpen = Boolean(open);
  useEffect(() => {
    const node = dialog.current;
    if (isOpen && node && !node.open) node.showModal();
    if (!isOpen && node?.open) node.close();
  }, [isOpen]);

  if (view.kind === "ready" && view.memory.status === "private") {
    return <Panel title="Пам’ять справи"><p role="status">Це приватна розмова. Пам’ять у ній не використовується.</p></Panel>;
  }
  if (view.kind === "failed" || view.memory.status !== "ready") {
    return <Panel title="Пам’ять справи"><p role="alert">Не вдалося прочитати пам’ять. Запити на погодження могли залишитися непоказаними. Онови сторінку.</p></Panel>;
  }

  const missing = sources.filter(s => s.state === "unavailable");
  const stale = sources.filter(s => s.state === "stale");
  const conflicts = view.memory.conflicts.length;
  const { unavailable } = view.memory;
  const complete = !missing.length && !stale.length && !conflicts && !unavailable;
  const source = open && sources.find(s => s.roomId === open.roomId);
  const names = (list: readonly EvidenceSource[]) => list.map(s => {
    const at = when(s.checkedAt, timeZone);
    return at ? `${s.label} (дані на ${at})` : s.label;
  }).join("; ");
  const list = (rows: readonly Evidence[]) => (
    <ul>
      {rows.map(e => (
        <li key={idOf(e)} className="border-t border-p-line first:border-t-0">
          <button type="button" aria-haspopup="dialog" onClick={() => setSelected(idOf(e))} className="block min-h-11 w-full py-3 text-left hover:text-p-primary">
            <span className="line-clamp-3 font-semibold wrap-anywhere">{e.text}</span>
            <span className="mt-1 block text-[13px] text-p-muted">{KIND[e.kind]}{e.approval && e.approval !== "pending" ? ` · ${STATUS[e.approval]}` : ""} · {AUTHOR[e.author]} · {when(e.at, timeZone)}</span>
            {e.approval === "pending" && <span className="mt-1 inline-flex min-h-11 items-center font-bold text-p-primary">Переглянути й відповісти →</span>}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {!complete && (
        <div role="status" className="mb-4 space-y-1 rounded-2xl border border-p-warn bg-p-surface px-5 py-4 text-[15px] wrap-anywhere">
          <p className="font-bold">⚠ Показано не все</p>
          {missing.length > 0 && <p>Недоступні джерела: {names(missing)}.</p>}
          {stale.length > 0 && <p>Давно не оновлювались: {names(stale)}.</p>}
          {unavailable > 0 && <p>Записів, які зараз не вдається показати: {unavailable}. Серед них може бути запит на погодження.</p>}
          {conflicts > 0 && <p>Записів із суперечливими версіями: {conflicts}. Їх приховано, доки не з’явиться нова версія.</p>}
        </div>
      )}
      <div className="grid items-start gap-x-4 min-[1100px]:grid-cols-2">
        <Panel title={`На погодження: ${approvals.length}`}>
          <p className="mb-2 text-[13px] text-p-muted">Відповідь стосується лише показаної версії.</p>
          {approvals.length ? list(approvals) : <p>{complete ? "Немає запитів, які чекають на тебе." : "У доступних джерелах запитів немає."}</p>}
        </Panel>
        <Panel title={`Рішення й докази: ${evidence.length}`}>
          {evidence.length ? list(evidence) : <p>{complete ? "У цій справі ще немає записів." : "У доступних джерелах записів немає."}</p>}
        </Panel>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setSelected(null)}
        onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-p-line bg-p-surface text-p-text backdrop:bg-black/60 min-[820px]:my-0 min-[820px]:mr-0 min-[820px]:ml-auto min-[820px]:h-dvh min-[820px]:max-h-none min-[820px]:w-[440px] min-[820px]:rounded-none"
      >
        {open && (
          <div className="p-5">
            <header className="mb-3 flex items-start justify-between gap-3">
              <h2 id={titleId} className="pt-2 text-[18px] font-bold">{KIND[open.kind]}</h2>
              <button type="button" aria-label="Закрити" onClick={() => dialog.current?.close()} className="min-h-11 min-w-11 rounded-xl border border-p-line">✕</button>
            </header>
            <p className="text-[15px] whitespace-pre-wrap wrap-anywhere">{open.text}</p>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-p-line pt-4 text-[15px] [&_dd]:wrap-anywhere [&_dt]:text-p-muted">
              {open.approval && <><dt>Стан</dt><dd>{STATUS[open.approval]}</dd></>}
              <dt>Автор</dt><dd>{AUTHOR[open.author]}</dd>
              <dt>Коли</dt><dd>{when(open.at, timeZone)}</dd>
              <dt>Версія запису</dt><dd>{open.revision}</dd>
              <dt>Джерело</dt><dd>{source?.label ?? "Назва джерела недоступна"}</dd>
              <dt>Версія джерела</dt><dd>{open.sourceVersion}</dd>
            </dl>
            {source?.href?.startsWith("/parent/") && source.state !== "unavailable" && (
              <Link href={source.href} className="mt-3 inline-flex min-h-11 items-center font-bold text-p-primary">Відкрити джерело →</Link>
            )}
            {actions?.(open, () => setSelected(null))}
          </div>
        )}
      </dialog>
    </>
  );
}

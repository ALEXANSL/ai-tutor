"use client";

import { useState } from "react";
import { strToU8, zipSync } from "fflate";
import {
  addBrainstormMaterialsAction, backlogPreviewAction, planPrsAction, publishBacklogAction, removeBrainstormMaterialAction, reviewPrAction, setAutoReviewAction, setBrainstormLibraryAction,
  type BrainstormResult,
} from "@/app/actions/brainstorm";
import { parentButton } from "@/app/parent/ui";
import { AGENT_LABEL, devPlanMarkdown, displayTitle, money, type BrainstormSession } from "@/lib/brainstorm";
import type { PrReview } from "@/lib/brainstorm-review";
import { MAX_ATTACHMENTS, materialsCostPerRound, planJson, taskPackFiles, type PackPlan } from "@/lib/brainstorm-materials";
import { MaterialsPicker } from "./MaterialsPicker";

const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const SOURCE_ICON = { file: "📎", library: "📚", search: "🔎" } as const;

/** D-177: what the AIs read besides the discussion — Alex's files, library items, the library overview. */
export function MaterialsPanel({ s, onSaved }: { s: BrainstormSession; onSaved: (s: BrainstormSession) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = s.attachments ?? [];
  const apply = (r: BrainstormResult & { errors?: string[] }) => {
    if (r.status === "ok") { onSaved(r.session); setError(r.errors?.length ? `Не вдалося прочитати: ${r.errors.join("; ")}` : null); return; }
    setError(r.message);
  };
  const perRound = materialsCostPerRound(list, s.libraryIndex);
  return (
    <details className="rounded-2xl border border-p-line bg-p-surface px-5 py-3" open={list.length > 0 && s.round === 0}>
      <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold">
        Матеріали для ШІ: {list.length ? `${list.length}` : "немає"}{s.libraryIndex ? " · бібліотека застосунку" : ""}
      </summary>
      <div className="mt-2 space-y-3">
        {list.length ? (
          <ul className="space-y-1.5">
            {list.map(a => (
              <li key={a.id} className="flex items-start justify-between gap-2 text-[14px]">
                <span>
                  {SOURCE_ICON[a.source]} <b>{a.name}</b>
                  <span className="text-[12px] text-p-muted"> · {Math.round(a.chars / 1000) || "<1"} тис. знаків{a.truncated ? " (довгий: ШІ бачать початок)" : ""}{a.afterRound ? ` · з раунду ${a.afterRound + 1}` : ""}{a.note ? ` · ${a.note}` : ""}{a.costUsd ? ` · ${money(a.costUsd)}` : ""}</span>
                </span>
                <button type="button" className="min-h-11 shrink-0 px-2 text-[13px] font-bold text-p-muted disabled:opacity-60" disabled={busy} aria-label={`Прибрати ${a.name}`}
                  onClick={async () => { setBusy(true); apply(await removeBrainstormMaterialAction(s.id, a.id)); setBusy(false); }}>✕</button>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-p-muted">Додайте файли чи матеріали з бібліотеки: ШІ прочитають їх і спиратимуться на них з наступного раунду.</p>}
        <label className="flex min-h-11 items-start gap-2 text-[14px]">
          <input type="checkbox" className="mt-1 size-5" checked={!!s.libraryIndex} disabled={busy}
            onChange={async e => { setBusy(true); apply(await setBrainstormLibraryAction(s.id, e.target.checked)); setBusy(false); }} />
          <span>ШІ бачать, що вже є в застосунку (уроки, презентації, відео, книги)</span>
        </label>
        <MaterialsPicker disabled={busy || list.length >= MAX_ATTACHMENTS} onAdd={async m => {
          const r = await addBrainstormMaterialsAction(s.id, m);
          apply(r);
          return r.status === "error" ? r.message : undefined;
        }} />
        {perRound > 0.005 ? <p className="text-[12px] text-p-muted">Матеріали додають приблизно {money(perRound)} до кожного раунду (їх читають усі три ШІ).</p> : null}
        {error ? <p role="alert" className="text-[13px] font-bold text-p-danger">{error}</p> : null}
      </div>
    </details>
  );
}

function save(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function packPlan(s: BrainstormSession): PackPlan {
  const p = s.devPlan!;
  return { goal: p.goal, tasks: p.tasks, needsAlex: p.needsAlex, notes: p.notes };
}

/** D-177: the plan as a ready package for Claude Code / Codex, and the public backlog on GitHub. */
export function TaskPackage({ s, onSaved }: { s: BrainstormSession; onSaved: (s: BrainstormSession) => void }) {
  const [preview, setPreview] = useState<Extract<Awaited<ReturnType<typeof backlogPreviewAction>>, { status: "ok" }> | null>(null);
  const [busy, setBusy] = useState<"preview" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tag = `${s.createdAt.slice(0, 10)}-${s.id.slice(0, 8)}`;
  const meta = { id: s.id, title: displayTitle(s) };
  return (
    <div className="mt-3 rounded-xl border border-p-line px-3 py-2.5" aria-label="Пакет завдань">
      <h4 className="text-[14px] font-bold">Готове завдання для Claude Code і Codex</h4>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={secondary} onClick={() => {
          const files = taskPackFiles(packPlan(s), { ...meta, planMarkdown: devPlanMarkdown(s, s.devPlan!) });
          save(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))) as BlobPart, `tasks-${tag}.zip`, "application/zip");
        }}>Завантажити пакет (ZIP)</button>
        <button type="button" className={secondary} onClick={() => save(planJson(packPlan(s), meta), `plan-${tag}.json`, "application/json")}>JSON</button>
        <button type="button" className={secondary} onClick={() => save(devPlanMarkdown(s, s.devPlan!), `plan-${tag}.md`, "text/markdown;charset=utf-8")}>MD</button>
      </div>

      <h4 className="mt-4 text-[14px] font-bold">Беклог на GitHub</h4>
      <p className="text-[13px] text-p-muted">Публікується лише список задач (без обговорення, ваших коментарів, матеріалів і витрат). Звідти Claude Code і Codex беруть свої задачі. Репозиторій відкритий для всіх.</p>
      {s.backlog ? (
        <p className="mt-1 text-[14px]">✓ Опубліковано {s.backlog.publishedAt.slice(0, 10)}: <a className="font-bold text-p-primary underline" href={s.backlog.url} target="_blank" rel="noreferrer">{s.backlog.path}</a>. Скажіть агенту: «Виконай свої задачі з {s.backlog.path}».</p>
      ) : null}
      {!preview ? (
        <button type="button" className={`${secondary} mt-2`} disabled={busy !== null} onClick={async () => {
          setBusy("preview"); setError(null);
          const r = await backlogPreviewAction(s.id);
          if (r.status === "ok") setPreview(r); else setError(r.message);
          setBusy(null);
        }}>{busy === "preview" ? "Готую…" : s.backlog ? "Оновити беклог на GitHub" : "Підготувати беклог для GitHub"}</button>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-[13px]">Ось що побачать усі. Файли: <code>{preview.preview.paths.md}</code> і <code>.json</code>.</p>
          {preview.preview.hidden.length ? <p className="rounded-lg bg-p-warn/15 px-3 py-1.5 text-[13px]">Приховано перед публікацією: {preview.preview.hidden.join(", ")}.</p> : null}
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-p-bg px-3 py-2 text-[12px]">{preview.preview.markdown}</pre>
          {preview.configured ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={parentButton} disabled={busy !== null} onClick={async () => {
                setBusy("publish"); setError(null);
                const r = await publishBacklogAction(s.id);
                if (r.status === "ok") { onSaved(r.session); setPreview(null); } else setError(r.message);
                setBusy(null);
              }}>{busy === "publish" ? "Публікую…" : "Опублікувати на GitHub"}</button>
              <button type="button" className={secondary} disabled={busy !== null} onClick={() => setPreview(null)}>Скасувати</button>
            </div>
          ) : (
            <div className="rounded-lg bg-p-warn/15 px-3 py-2 text-[13px]">
              <p className="font-bold">Публікацію ще не підключено: потрібен ключ GitHub (один раз).</p>
              <ol className="mt-1 list-decimal pl-5">
                <li>github.com → фото профілю → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.</li>
                <li>Repository access: Only select repositories → ai-tutor. Permissions → Contents: Read and write і Pull requests: Read and write. Generate, скопіюйте ключ.</li>
                <li>vercel.com → проєкт ai-tutor-8zmb → Settings → Environment Variables → Key: GITHUB_BACKLOG_TOKEN, Value: ключ, Environment: Production → Save.</li>
                <li>Deployments → останній → ⋯ → Redeploy. Потім натисніть «Підготувати беклог» ще раз.</li>
              </ol>
              <button type="button" className={`${secondary} mt-2`} onClick={() => setPreview(null)}>Закрити</button>
            </div>
          )}
        </div>
      )}
      {error ? <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{error}</p> : null}
    </div>
  );
}

const SEV = { blocker: "🔴", major: "🟠", minor: "⚪" } as const;

function ReviewDetails({ r }: { r: PrReview }) {
  return (
    <details className="mt-1 text-[13px]">
      <summary className="cursor-pointer">
        {r.state === "running" ? "⏳ Перевіряють…" : r.state === "error" ? `Не вдалося: ${r.error ?? ""}` : r.verdict === "approve" ? "✅ Можна зливати" : "✋ Потрібні виправлення"}
        <span className="text-p-muted"> · коміт {r.sha.slice(0, 7)} · {r.at.slice(0, 16).replace("T", " ")} UTC{r.costUsd ? ` · ${money(r.costUsd)}` : ""}</span>
      </summary>
      <div className="mt-1 space-y-2 pl-3">
        {r.reviews.map(rv => (
          <div key={rv.by}>
            <p><b>{AGENT_LABEL[rv.by]}:</b> {rv.verdict === "approve" ? "схвалює" : "просить змін"}. {rv.summary}</p>
            {rv.findings.length ? <ul className="pl-4">{rv.findings.map((f, i) => <li key={i}>{SEV[f.severity]} {f.where ? <code>{f.where}</code> : null} {f.problem} <i>→ {f.fix}</i></li>)}</ul> : null}
          </div>
        ))}
        {r.missed?.length ? <p className="text-p-muted">Не відповів: {r.missed.map(a => AGENT_LABEL[a]).join(", ")}.</p> : null}
        {r.commentUrl ? <a className="font-bold text-p-primary underline" href={r.commentUrl} target="_blank" rel="noreferrer">Коментар у PR</a> : <p className="text-p-muted">Коментар у PR не опубліковано (потрібен ключ GitHub з дозволом Pull requests).</p>}
      </div>
    </details>
  );
}

/** D-178: after development the three AIs check every PR of the plan; Alex only watches. */
export function CrossReview({ s, onSaved }: { s: BrainstormSession; onSaved: (s: BrainstormSession) => void }) {
  const [prs, setPrs] = useState<{ number: number; title: string; url: string; state: string }[] | null>(null);
  const [busy, setBusy] = useState<number | "list" | "auto" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plan = s.devPlan!;
  const reviews = s.prReviews ?? [];
  const latest = (pr: number) => [...reviews].reverse().find(r => r.pr === pr);
  const known = [...new Set([...(prs ?? []).map(p => p.number), ...reviews.map(r => r.pr)])].sort((a, b) => a - b);
  return (
    <div className="mt-3 rounded-xl border border-p-line px-3 py-2.5" aria-label="Перехресна перевірка">
      <h4 className="text-[14px] font-bold">Перехресна перевірка трьома ШІ</h4>
      <p className="text-[13px] text-p-muted">Кожен PR задачі з цього плану перевіряють Claude, ChatGPT і Gemini: чи виконано задачу, чи немає помилок, ризиків і простішого рішення. Висновок приходить коментарем у PR, і агент сам виправляє. Близько $0,25–0,40 за перевірку.</p>
      <label className="mt-1 flex min-h-11 items-start gap-2 text-[14px]">
        <input type="checkbox" className="mt-1 size-5" checked={plan.autoReview !== false} disabled={busy !== null}
          onChange={async e => { setBusy("auto"); const r = await setAutoReviewAction(s.id, e.target.checked); if (r.status === "ok") onSaved(r.session); else setError(r.message); setBusy(null); }} />
        <span>Перевіряти автоматично кожен новий PR і кожне оновлення</span>
      </label>
      {known.length ? (
        <ul className="mt-2 space-y-2">
          {known.map(n => {
            const p = prs?.find(x => x.number === n);
            const r = latest(n);
            return (
              <li key={n} className="rounded-lg bg-p-bg px-3 py-2 text-[14px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a className="font-bold underline" href={p?.url ?? `https://github.com/ALEXANSL/ai-tutor/pull/${n}`} target="_blank" rel="noreferrer">#{n} {p?.title ?? r?.title}</a>
                  {p?.state === "open" ? (
                    <button type="button" className={secondary} disabled={busy !== null} onClick={async () => {
                      setBusy(n); setError(null);
                      const res = await reviewPrAction(s.id, n);
                      if (res.status === "ok") onSaved(res.session); else setError(res.message);
                      setBusy(null);
                    }}>{busy === n ? "Перевіряють… (1–3 хв)" : r ? "Перевірити ще раз" : "Перевірити"}</button>
                  ) : p ? <span className="text-[12px] text-p-muted">{p.state === "merged" ? "злито" : "закрито"}</span> : null}
                </div>
                {r ? <ReviewDetails r={r} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <button type="button" className={`${secondary} mt-2`} disabled={busy !== null} onClick={async () => {
        setBusy("list"); setError(null);
        const r = await planPrsAction(s.id);
        if (r.status === "ok") { setPrs(r.prs); if (!r.prs.length) setError("PR цього плану ще немає: агенти ще не почали або назвали PR без [plan …]."); } else setError(r.message);
        setBusy(null);
      }}>{busy === "list" ? "Шукаю PR…" : "Показати PR цього плану"}</button>
      {error ? <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{error}</p> : null}
    </div>
  );
}

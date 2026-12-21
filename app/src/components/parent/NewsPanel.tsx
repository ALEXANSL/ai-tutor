import Link from "next/link";
import { approveNewsIssue, makeNewsIssueNow, saveNewsOptions } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";
import { PendingButton } from "@/components/parent/PendingButton";
import { NEWS_ISSUE_ESTIMATE_USD, newsCategoryLabels, newsStateLabels } from "@/lib/ai-news";
import type { NewsIssue } from "@/server/news/store";

/**
 * D-237: «Новини ШІ щотижня» on @AI-TUTOR-EDU. One switch; the issue is made by itself every Monday.
 * Every issue shows what was found, which items passed the check on their primary source (with the
 * links) and which were dropped and why, so the parent can see that nothing was invented.
 */
export function NewsPanel({ enabled, autoPublish, issues, videos, channelReady, when }: {
  enabled: boolean; autoPublish: boolean; issues: (NewsIssue & { id: string })[]; channelReady: boolean; when: (iso: string) => string;
  /** D-250: signed links to each issue's finished videos, by issue id and language. */
  videos: Record<string, Partial<Record<"uk" | "en", string>>>;
}) {
  return <div id="ai-news" className="flex scroll-mt-4 flex-col gap-4 text-sm">
    <p className="text-[13px] leading-relaxed text-p-muted">Щопонеділка ШІ сам шукає топ новин штучного інтелекту за минулий тиждень (нові моделі й версії, функції, плагіни, наукові досягнення) лише в першоджерелах. Інша модель перевіряє кожну новину на сторінці джерела: без дослівної цитати з неї новина відкидається. Озвучений огляд розповідає лише перевірене, а перед викладанням його ще раз звіряють із джерелами. Сценарій і розкадровку пише найсильніша модель (GPT-6 Astra), інша модель звіряє кожне слово з джерелами. Відео — вертикальне, 60–90 секунд, з дикторкою, українською й англійською; йде на AI-TUTOR EDU у плейлисти «Новини ШІ щотижня» та «AI News Weekly», посилання на джерела — в описі. Орієнтовно ${NEWS_ISSUE_ESTIMATE_USD} за випуск.</p>
    <form action={saveNewsOptions} className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 font-bold"><input type="checkbox" name="enabled" defaultChecked={enabled} className="h-5 w-5" /> Робити випуск щотижня</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="autoPublish" defaultChecked={autoPublish} className="h-5 w-5" /> Викладати без мого «Опублікувати»</label>
      <PendingButton className="rounded-xl border-2 border-p-primary px-4 py-2 text-[14px] font-bold text-p-primary" pending="Зберігаю…" hint={null}>Зберегти</PendingButton>
    </form>
    <form action={makeNewsIssueNow}><PendingButton className={`${parentButton} self-start`} pending="Запускаю…">Зробити випуск зараз (останні 7 днів)</PendingButton></form>
    {!channelReady && <p className="text-[13px] font-bold text-p-danger">Канал AI-TUTOR-EDU не підключено: готовий випуск чекатиме, поки канал підключать вище.</p>}
    {issues.length ? <ul className="flex flex-col gap-3">{issues.map(issue => <li key={issue.id} className="rounded-2xl border border-p-line bg-p-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-bold">{issue.title}</span>
        <span className={issue.state === "held" || issue.state === "failed" ? "font-bold text-p-danger" : "text-p-muted"}>{newsStateLabels[issue.state]}</span>
      </div>
      <p className="mt-1 text-[13px] text-p-muted">Почато {when(issue.createdAt)}{issue.manual ? " вручну" : ""} · знайдено {issue.candidates?.length ?? 0}, перевірено {issue.checked ?? 0}, підтверджено {issue.verified.length} · ${issue.costUsd.toFixed(2)}</p>
      {issue.error && <p className="mt-1 text-[13px]">{issue.error}</p>}
      {Object.keys(videos[issue.id] ?? {}).length > 0 && <div className="mt-3 flex flex-wrap gap-4">
        {(["uk", "en"] as const).map(lang => videos[issue.id]?.[lang] && <figure key={lang} className="flex flex-col gap-1">
          <video src={videos[issue.id]![lang]} controls preload="metadata" playsInline className="h-[420px] w-[236px] rounded-xl bg-black" />
          <figcaption className="text-[12px] text-p-muted">{lang === "uk" ? "Українською" : "Англійською"} · {issue.reels?.[lang]?.video?.seconds ?? "?"} с{issue.reels?.[lang]?.videoId ? <> · <a href={`https://youtu.be/${issue.reels[lang]!.videoId}`} target="_blank" rel="noreferrer" className="font-bold text-p-primary">YouTube ↗</a></> : null}</figcaption>
        </figure>)}
      </div>}
      {issue.state === "review" && <form action={approveNewsIssue} className="mt-3"><input type="hidden" name="id" value={issue.id} /><PendingButton className={parentButton} pending="Викладаю…">Опублікувати на YouTube</PendingButton></form>}
      {issue.final && <p className="mt-1 text-[13px]">Фінальна перевірка ({issue.final.round}): {issue.final.verdict === "pass" ? "пройдена" : "знайшла проблеми"}. {issue.final.report}</p>}
      <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
        {issue.deckId && <Link href={`/parent/studio/presentations/${issue.deckId}`} className="font-bold text-p-primary">Відкрити презентацію випуску</Link>}
        {issue.videoId && <a href={`https://youtu.be/${issue.videoId}`} target="_blank" rel="noreferrer" className="font-bold text-p-primary">Дивитися на YouTube ↗</a>}
      </div>
      {issue.verified.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-[13px] font-bold">Перевірені новини ({issue.verified.length})</summary>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-[13px]">{issue.verified.map(item => <li key={item.sourceUrl}>
          <span className="font-bold">{item.headline}</span> <span className="text-p-muted">({newsCategoryLabels[item.category]}, {item.publishedDate})</span>
          <p>{item.facts}</p>
          <p className="text-p-muted">Цитата з джерела: «{item.quotes[0]}»</p>
          <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-p-primary underline">{item.sourceName} ↗</a>
        </li>)}</ol>
      </details>}
      {issue.dropped.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-[13px] font-bold">Відкинуті перевіркою ({issue.dropped.length})</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">{issue.dropped.map(item => <li key={item.sourceUrl + item.headline}>
          {item.headline} — <span className="text-p-muted">{item.reason}</span> <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline">джерело ↗</a>
        </li>)}</ul>
      </details>}
    </li>)}</ul> : <p className="text-[13px] text-p-muted">Випусків ще не було.</p>}
  </div>;
}

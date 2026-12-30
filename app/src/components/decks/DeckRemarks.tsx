import { acceptDeckRemarks, auditDeck, fixDeckRemarks, retryDeck, waiveDeckRemarks } from "@/app/actions/narrated-decks";
import { parentButton } from "@/app/parent/ui";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { gateView, narrationHash, remarkKey, type GateIssue } from "@/lib/release-gate";
import { PendingButton as SubmitButton } from "@/components/parent/PendingButton";

const WHERE: Record<GateIssue["where"], string> = { narration: "голос", screen: "екран", picture: "картинка" };
const remark = (issue: GateIssue) => <><b>Слайд {issue.slide}, {WHERE[issue.where]}.</b> {issue.problem}</>;
const slidesWord = (n: number) => n % 10 === 1 && n % 100 !== 11 ? "слайд" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "слайди" : "слайдів";

/**
 * D-265 (Alex 2026-12-30): the reviewer's remarks on the lesson page, with what can be done about
 * them. Critical ones are fixed by the agents and keep the lesson from YouTube; for the small ones the
 * parent ticks what to fix or accepts them.
 */
export function DeckRemarks({ id, deck }: { id: string; deck: NarratedDeck }) {
  const gate = deck.gate;
  // A ready lesson checked before the gate existed: the YouTube reviewer's remarks, and an honest note about them.
  if (!gate?.rounds.length) {
    const old = deck.youtube?.quality;
    if (deck.state !== "ready" || deck.digest || deck.generated?.course?.news) return null;
    return <section aria-label="Зауваження рецензента" className="space-y-2 rounded-xl border border-p-line p-4">
      <h2 className="text-lg font-bold">Зауваження рецензента</h2>
      {old?.issues.length ? <>
        <p className="text-sm">Це перевірка за старими правилами: рецензент не бачив дошки, креслень і карток, тому частина зауважень може бути хибною.</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">{old.issues.map((issue, i) => <li key={i}>Слайд {issue.slide}{issue.severity === "critical" ? " (критичне)" : ""}: {issue.problem}</li>)}</ul>
      </> : <p className="text-sm">За новими правилами цей урок ще не перевіряли.</p>}
      <form action={auditDeck.bind(null, id)}><SubmitButton hint={null} className={parentButton} pending="Запускаємо…">Перевірити урок</SubmitButton></form>
      <p className="text-sm text-p-muted">Приблизно $0,2. Сам урок при цьому не змінюється.</p>
    </section>;
  }
  const view = gateView(gate, deck.state === "ready" ? narrationHash(deck.slides) : undefined)!;
  const working = deck.state === "processing", held = deck.state === "error" && gate.status === "held", ready = deck.state === "ready";
  const touched = new Set([...view.critical, ...view.minor].map(issue => issue.slide)).size;
  const title = working ? (gate.status === "passed" || gate.status === "pictures" ? "Рецензент прийняв текст уроку" : "Рецензент і редактор доопрацьовують урок")
    : view.blocked ? "Є критичні зауваження рецензента" : gate.status === "waived" ? "Ти позначив зауваження як хибні" : view.minor.length ? "Критичних зауважень немає, є дрібні" : "Рецензент прийняв урок без зауважень";
  const last = view.rounds.at(-1)!;
  return <section aria-label="Зауваження рецензента" className={`space-y-3 rounded-xl border p-4 ${view.blocked && !working ? "border-p-danger" : "border-p-line"}`}>
    <h2 className="text-lg font-bold">{title}</h2>
    {last.summary && <p>{last.summary}</p>}
    {!!gate.facts?.done && <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2">Факти уроку з джерелами ({gate.facts.confirmed.length})</summary>
      {gate.facts.issues.length > 0 && <p>Без надійного джерела або хибних було {gate.facts.issues.length}: редактор їх виправив або прибрав.</p>}
      <ul className="list-disc space-y-1 pl-5">{gate.facts.confirmed.map((fact, i) => <li key={i}>{fact.claim} {fact.source === "web"
        ? <a className="underline" href={/^https?:\/\//u.test(fact.evidence) ? fact.evidence : undefined} target="_blank" rel="noreferrer">Джерело</a>
        : <span className="text-p-muted">Матеріал уроку: «{fact.evidence}»</span>}</li>)}</ul></details>}
    {deck.slides.some(slide => slide.voiceIssues?.length) && <div className="text-sm"><h3 className="font-bold">Варто послухати голос</h3>
      <ul className="list-disc pl-5">{deck.slides.map((slide, i) => slide.voiceIssues?.length ? <li key={i}>Слайд {i + 1}: {slide.voiceIssues.join("; ")}</li> : null)}</ul></div>}
    {!!gate.cut?.length && <div><h3 className="font-bold">Прибрано з уроку</h3>
      <p className="text-sm">Помилку на цих слайдах не вдалося виправити за дві спроби, тому слайди прибрано, а решта уроку готова.</p>
      <ul className="list-disc space-y-1 pl-5">{gate.cut.map((slide, i) => <li key={i}><b>{slide.heading}.</b> {slide.problem}</li>)}</ul></div>}
    {view.outdated && ready && <div className="space-y-2"><p className="text-sm">Після цієї перевірки текст уроку змінився.</p>
      <form action={auditDeck.bind(null, id)}><SubmitButton hint={null} className={parentButton} pending="Запускаємо…">Перевірити ще раз</SubmitButton></form></div>}
    <form action={fixDeckRemarks.bind(null, id)} className="space-y-3">
      {view.critical.length > 0 && <div><h3 className="font-bold">{working ? "Зараз виправляють" : "Критичні"}</h3>
        <ul className="list-disc space-y-1 pl-5">{view.critical.map(issue => <li key={remarkKey(issue)}>{remark(issue)}</li>)}</ul></div>}
      {view.blocked && view.low.length > 0 && <p>Низька оцінка: {view.low.join("; ")}.</p>}
      {view.minor.length > 0 && <fieldset className="space-y-1"><legend className="font-bold">{ready ? "Дрібні: познач, що виправити" : "Дрібні"}</legend>
        {view.minor.map(issue => ready
          ? <label key={remarkKey(issue)} className="flex min-h-11 items-start gap-3 py-1"><input type="checkbox" name="remark" value={remarkKey(issue)} className="mt-1 h-5 w-5 shrink-0" /><span>{remark(issue)}</span></label>
          : <p key={remarkKey(issue)}>{remark(issue)}</p>)}</fieldset>}
      {ready && deck.generated?.plan && (view.blocked || view.minor.length > 0) && <div className="space-y-1">
        <SubmitButton hint={null} className={`${parentButton} w-full sm:w-auto`} pending="Запускаємо виправлення…">{view.blocked ? "Виправити зауваження" : "Виправити позначені"}</SubmitButton>
        <p className="text-sm text-p-muted">{view.blocked ? "Критичні виправляться всі, дрібні — лише позначені. " : ""}Змінюються й озвучуються лише слайди із зауваженнями ({touched} {slidesWord(touched)}). Орієнтовно $0,5–1. Поки йде робота, попередня версія збережена.</p>
      </div>}
    </form>
    {ready && !view.blocked && view.minor.length > 0 && <form action={acceptDeckRemarks.bind(null, id)}><SubmitButton hint={null} className={parentButton} pending="Зберігаємо…">Прийняти як є</SubmitButton></form>}
    {ready && gate.accepted && <p className="text-sm">Дрібні зауваження прийнято як є.</p>}
    {held && <form action={retryDeck.bind(null, id)}><SubmitButton hint={null} className={parentButton} pending="Запускаємо…">Доопрацювати ще раз</SubmitButton></form>}
    {!working && view.blocked && <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2">Рецензент помиляється?</summary>
      <p>Якщо зауваження хибні, урок {held ? "озвучиться" : "можна буде викласти"} таким, як є.</p>
      <form action={waiveDeckRemarks.bind(null, id)} className="mt-2"><SubmitButton hint={null} className={parentButton} pending="Зберігаємо…">Зауваження хибні, лишити як є</SubmitButton></form></details>}
    {view.rounds.length > 1 && <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2">Усі перевірки ({view.rounds.length})</summary>
      <ol className="space-y-2">{view.rounds.map((round, i) => <li key={round.at + i}><p className="font-semibold">Перевірка {i + 1}{round.stage === "pictures" ? ", картинки" : ""}: {round.issues.length ? `зауважень ${round.issues.length}, критичних ${round.issues.filter(issue => issue.severity === "critical").length}` : "без зауважень"}</p>
        {round.issues.length > 0 && <ul className="list-disc pl-5">{round.issues.map((issue, n) => <li key={n}>{remark(issue)}</li>)}</ul>}</li>)}</ol></details>}
  </section>;
}

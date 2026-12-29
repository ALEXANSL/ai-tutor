"use client";

import { teamQuestion, teamFor } from "@/lib/brainstorm-team";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  continueBrainstormAction, deleteBrainstormAction, planDevelopmentAction, finishBrainstormAction, pauseBrainstormAction, recordDecisionAction, runBrainstormRoundAction, seenBrainstormAction,
  type BrainstormResult,
  linkDiscussionAction,
} from "@/app/actions/brainstorm";
import { parentButton } from "@/app/parent/ui";
import { Sheet } from "@/components/parent/Sheet";
import { Composer, Icon, joined } from "@/components/parent/jarvis/Composer";
import { JarvisFace, type JarvisMood } from "@/components/parent/jarvis/JarvisFace";
import { useStored } from "@/components/parent/jarvis/useStored";
import { useDictation, useSpeech } from "@/components/parent/jarvis/useVoice";
import { AGENTS, AGENT_LABEL, MAX_DECISION_LENGTH, currentDecisions, devPlanMarkdown, devPlanPath, displayTitle, exportPath, planAnswer, roundsLabel, sessionMarkdown, turnErrorReason, type BrainstormSession } from "@/lib/brainstorm";
import { chatItems, roundDelay, roundPrice, spokenGist, type ChatItem } from "@/lib/jarvis-chat";
import { CatalogHeader } from "./CatalogHeader";
import { RoundsPicker } from "../jarvis/RoundsPicker";
import { PlanBubble } from "./PlanBubble";
import { MaterialsPanel } from "./RoomMaterials";
import { COLOR, MessageCard, Rich, SummaryList } from "./RoomMessages";
import { CopyButton, download, secondary } from "./RoomPlan";

/** What JARVIS already takes into account here; null when it could not be read. */
export type RoomKnown = { decisions: string[]; open: number } | null;
type Busy = "finish" | "continue" | "pause" | "plan" | "decision" | null;
const headButton = "flex size-11 flex-none items-center justify-center rounded-xl border border-p-line";

/**
 * D-152: the live discussion, shown as a conversation with JARVIS. While the session runs, the page
 * asks the server for one round at a time.
 */
export function BrainstormRoom({ initial, known, back = "/parent/brainstorm" }: { initial: BrainstormSession; known: RoomKnown; back?: string }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [fresh, setFresh] = useState(initial);
  // Read again on the server (after an answer to the plan, a decision): the newer version wins.
  if (fresh !== initial) { setFresh(initial); if (initial.updatedAt > s.updatedAt) setS(initial); }
  const [thinking, setThinking] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState(initial.roundsPerCycle);
  const [sheet, setSheet] = useState<"menu" | "files" | "memory" | null>(null);
  const [draft, setDraft] = useStored(`jarvis-draft-${s.id}`, !s.private);
  // The exact words sent during a round. Kept like the draft: closing the page does not lose them.
  const [queued, setQueued] = useStored(`jarvis-queued-${s.id}`, !s.private);
  const [aloud, setAloud] = useStored("jarvis-aloud");
  const speech = useSpeech();
  const voice = useDictation(said => setDraft(d => joined(d, said)));
  const inFlight = useRef(false);
  // A new revision (rename, pause) cancels polling, not the current room's audio.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const retryRevision = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  const team = teamFor(teamQuestion(s));
  const running = s.state === "running";
  const preflight = s.state === "paused" && s.round === 0 && s.note?.startsWith("Підготовка до раунду ·") === true;

  const apply = (r: BrainstormResult) => {
    if (r.status === "ok") { setS(r.session); setError(null); return r.session; }
    setError(r.message);
    return null;
  };
  /** JARVIS finished something he was asked for: say the gist if the parent wants to hear it. */
  const settled = (next: BrainstormSession | null) => { if (next && aloud && !voice.listening) { const gist = spokenGist(next); if (gist) speech.say(gist); } };
  // A round takes minutes: when it ends, the switch as it is then decides, not as it was at the start.
  const latest = useRef({ settled, queued });
  useEffect(() => { latest.current = { settled, queued }; });
  const act = async (kind: Exclude<Busy, null>, run: () => Promise<BrainstormResult>) => {
    setBusy(kind);
    try { return apply(await run()); } catch { setError("Зв’язок із сервером перервався. Спробуй ще раз."); return null; } finally { setBusy(null); }
  };

  useEffect(() => {
    if (s.state !== "running" || inFlight.current || error) return;
    const delay = roundDelay(s, retryRevision.current, Date.now());
    const timer = setTimeout(async () => {
      inFlight.current = true;
      setThinking(true);
      try {
        const next = apply(await runBrainstormRoundAction(s.id));
        retryRevision.current = next && next.round === s.round && next.state === "running" ? next.updatedAt : null;
        if (next && mounted.current && !latest.current.queued) latest.current.settled(next);
      } catch {
        setError("Зв’язок із сервером перервався.");
      } finally {
        inFlight.current = false;
        setThinking(false);
        // A newer revision may have rendered while inFlight was true.
        // Re-evaluate its state now that the guard has been released.
        setTick(t => t + 1);
      }
    }, delay);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.state, s.round, s.updatedAt, error, tick]);

  // Opened: what stopped while the parent was away no longer waits for him.
  useEffect(() => { if (s.awaits) void seenBrainstormAction(s.id).catch(() => undefined); }, [s.awaits, s.id, s.updatedAt]);

  const goOn = async (text: string, hypotheses = false) => {
    speech.stop();
    return act("continue", () => continueBrainstormAction(s.id, text, rounds, hypotheses));
  };
  const toDraft = (text: string) => setDraft(d => (d.trim() ? `${text}\n${d}` : text));
  const send = async () => {
    const text = draft;
    setDraft("");
    if (!running && !thinking) { if (!(await goOn(text, preflight))) toDraft(text); return; }
    // Written during a round: it goes out once the round is saved, so the AIs surely read it.
    setQueued(text);
    if (running && !(await act("pause", () => pauseBrainstormAction(s.id)))) { setQueued(""); toDraft(text); }
  };
  useEffect(() => {
    if (!queued || running || thinking || busy) return;
    const timer = setTimeout(async () => { setQueued(""); if (!(await goOn(queued))) toDraft(queued); }, 0);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, running, thinking, busy]);

  // A conversation opens and grows at its end.
  const length = `${s.messages.length}-${s.state}-${s.devPlan?.createdAt ?? ""}-${Boolean(s.summary)}-${Boolean(queued)}-${busy === "plan"}`;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [length]);

  const mood: JarvisMood = voice.listening ? "listening" : speech.speaking ? "speaking" : running || busy === "plan" || busy === "finish" ? "thinking" : "idle";
  const spoke = s.messages.some(m => m.speaker !== "alex" && !m.error);
  const [low, high] = roundPrice(s);
  const verdict = s.summary?.verdict.trim() ?? "";
  const decided = currentDecisions(s).some(d => d.text === verdict || d.versions?.[0]?.text === verdict);
  const gist = spokenGist(s);

  // What this one goes on with. At the start it stays by the field, where a wrong guess is noticed; later it moves to the top.
  const continues = s.basedOn && !s.private && <div className="flex flex-wrap items-center gap-x-4 text-[14px]">
      <p className="wrap-anywhere">Продовжую <Link href={`/parent/brainstorm/${s.basedOn.id}`} className="inline-flex min-h-11 items-center font-bold text-p-primary">«{s.basedOn.title}»</Link></p>
      <button type="button" disabled={busy !== null} className="min-h-11 font-bold underline disabled:opacity-50" onClick={async () => {
        setBusy("decision"); setError(null);
        const r = await linkDiscussionAction(s.id, null).catch(() => ({ status: "error" as const, message: "Зв’язок перервався. Спробуй ще раз." }));
        setBusy(null);
        if (r.status === "ok") { setS(cur => ({ ...cur, basedOn: undefined })); router.refresh(); } else setError(r.message);
      }}>Це окрема справа</button>
    </div>;

  return (
    <div className="mx-auto -mb-16 flex min-h-[calc(100dvh-8.5rem)] max-w-3xl flex-col">
      <header className="sticky top-14 z-20 -mx-4 mb-3 flex items-center gap-3 bg-p-bg px-4 py-2 min-[820px]:top-0 min-[820px]:mx-0 min-[820px]:px-0">
        <Link href={back} aria-label={back.startsWith("/parent#") ? "До головної" : "Усі розмови"} className={headButton}><Icon d="M15 5l-7 7 7 7" /></Link>
        <JarvisFace mood={mood} motion={speech.motion} />
        <span className="ml-auto flex gap-2">
          {speech.available && <button type="button" aria-pressed={aloud === "1"} aria-label="Відповідати вголос" className={`${headButton} ${aloud ? "border-p-primary bg-p-primary text-white" : ""}`}
            onClick={() => { if (aloud) { setAloud(""); speech.stop(); } else { setAloud("1"); speech.say(gist || "Відповідатиму вголос."); } }}>
            <Icon d="M4 10v4h4l5 4V6l-5 4H4ZM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" />
          </button>}
          <button type="button" aria-label="Меню розмови" aria-haspopup="dialog" className={headButton} onClick={() => setSheet("menu")}><Icon d="M5 12h.01M12 12h.01M19 12h.01" /></button>
        </span>
      </header>
      <details className="mb-3 rounded-2xl bg-p-surface p-3">
        <summary className="cursor-pointer font-bold">Команда й навички · {team.team.length}</summary>
        {team.team.map(t=><p key={t.role}>{AGENT_LABEL[t.owner]} · {t.role} · {t.skill} v{t.version}</p>)}
      </details>
      <h1 className="mb-4 text-[20px] font-bold wrap-anywhere">{displayTitle(s) || "Розмова"}</h1>

      <div className="flex-1 space-y-3" role="log" aria-label="Розмова">
        {s.round > 1 && continues}
        {chatItems(s).map(item => <Item key={item.key} item={item} />)}

        {s.summary && <Bubble label={s.state === "consensus" ? "Згоди досягнуто" : "Висновок"}>
          <p className="whitespace-pre-wrap"><Rich text={s.summary.verdict} /></p>
          <SummaryList title="Наступні кроки" items={s.summary.nextSteps} ordered />
          {(s.summary.agreed.length > 0 || s.summary.disagreements.length > 0) && <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Про що домовились і де розійшлись</summary>
            <SummaryList title="З чим погодились усі" items={s.summary.agreed} />
            <SummaryList title="Де лишились розбіжності" items={s.summary.disagreements} />
          </details>}
          {!running && <div className="mt-3 flex flex-wrap gap-2">
            {!s.devPlan && <button type="button" className={parentButton} disabled={busy !== null} onClick={async () => settled(await act("plan", () => planDevelopmentAction(s.id)))}>Склади план і починай</button>}
            {!s.private && verdict.length > 2 && verdict.length <= MAX_DECISION_LENGTH && (decided
              ? <span className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-success">✓ Твоє рішення</span>
              : <button type="button" className={secondary} disabled={busy !== null} onClick={async () => {
                setBusy("decision"); setError(null);
                const r = await recordDecisionAction(s.id, { id: crypto.randomUUID(), text: verdict, from: `${s.id}-1-verdict-01` }).catch(() => ({ status: "error" as const, message: "Зв’язок перервався. Спробуй ще раз." }));
                setBusy(null);
                if (r.status === "ok") router.refresh(); else setError(r.message);
              }}>Прийняти як рішення</button>)}
          </div>}
          {!running && !s.devPlan && <p className="mt-2 text-[13px] text-p-muted">План розробки коштує приблизно $0,15–0,40.</p>}
        </Bubble>}

        {s.devPlan && <Bubble label="План" id="plan">
          <PlanBubble s={s} onSaved={setS} onAnswered={() => router.refresh()} />
          {s.summary && !running && planAnswer(s)?.status !== "approved" && <button type="button" className={`${secondary} mt-2`} disabled={busy !== null} onClick={async () => settled(await act("plan", () => planDevelopmentAction(s.id)))}>Скласти план заново</button>}
        </Bubble>}

        {!running && !s.summary && spoke && <Bubble label="Спільної думки ще немає">
          <p>{roundsLabel(s.round)} позаду. Напиши, що думаєш ти, або дозволь обговорювати далі.</p>
          <div className="mt-3"><RoundsPicker name="rounds-more" legend="Скільки ще раундів" value={rounds} onChange={setRounds} /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={busy !== null} onClick={() => void goOn("")}>Ще {roundsLabel(rounds)}</button>
            <button type="button" className={secondary} disabled={busy !== null} onClick={async () => settled(await act("finish", () => finishBrainstormAction(s.id)))}>{busy === "finish" ? "Підсумовую…" : "Підсумуй"}</button>
          </div>
        </Bubble>}
        {!running && !spoke && s.round > 0 && <button type="button" className={secondary} disabled={busy !== null} onClick={() => void goOn("")}>Спробувати ще раз</button>}

        {running && !error && <div className="flex flex-wrap items-center gap-3 px-1 text-[14px] text-p-muted">
          <p role="status">{AGENTS.map(a => AGENT_LABEL[a]).join(", ")} думають. Раунд {s.round + 1} із {Math.max(s.pauseAt, s.round + 1)}, до півтори хвилини.{s.goesOn ? " Сторінку можна закрити: закінчу сам і чекатиму на тебе." : ""}</p>
          {!queued && <button type="button" className={secondary} disabled={busy === "pause"} onClick={() => void act("pause", () => pauseBrainstormAction(s.id))}>Пауза</button>}
        </div>}
        {!running && thinking && <p role="status" className="px-1 text-[14px] text-p-muted">Закінчую цей раунд і зупиняюсь.</p>}
        {queued && <div className="ml-auto w-fit max-w-[85%] text-right">
          <p className="rounded-2xl rounded-tr-md bg-p-primary px-4 py-3 text-left text-[15px] whitespace-pre-wrap text-white opacity-70 wrap-anywhere">{queued}</p>
          <p role="status" className="mt-1 text-[13px] text-p-muted">Надішлю, щойно завершиться цей раунд.</p>
        </div>}
        {busy === "plan" && <p role="status" className="px-1 text-[14px] text-p-muted">Складаю план. Це 1–3 хвилини, не закривай сторінку.</p>}
        {s.hypotheses && <p className="rounded-xl bg-p-surface px-4 py-3 text-sm">Режим гіпотез: непідтверджені висновки не є рекомендаціями.</p>}
        {preflight && <div className="space-y-3 rounded-2xl border border-p-line p-4">
          <p className="font-bold">Можемо продовжити з тим, що є</p>
          <p>Без достатніх джерел ШІ позначатимуть припущення як гіпотези. Ця перевірка не викликала моделей.</p>
          <RoundsPicker name="rounds-preflight" legend="Скільки раундів обговорити" value={rounds} onChange={setRounds} />
          <button className={parentButton} type="button" disabled={busy !== null} onClick={() => void goOn("", true)}>Обговорити з тим, що є · {roundsLabel(rounds)}</button>
          <p className="text-sm text-p-muted">Кнопка або надсилання повідомлення запускає обрану кількість платних раундів у межах звичайного бюджету. Режим гіпотез зберігається для наступних раундів.</p>
          <div className="flex flex-wrap gap-2">
            <button className={secondary} type="button" disabled={busy !== null} onClick={() => setSheet("files")}>Додати дані</button>
            <button className={secondary} type="button" disabled={busy !== null} onClick={() => void goOn("")}>Перевірити додані матеріали</button>
          </div>
          <details className="text-sm text-p-muted">
            <summary className="cursor-pointer font-bold">Формат порівняння попиту для TXT або CSV</summary>
            <p className="break-words">Попит;Тема;РРРР-ММ-ДД;Попередній;Останній;URL</p>
            <p>Можна використовувати дату ДД.ММ.РРРР і пробіли між тисячами. Новини — з дозволеної бібліотеки за 14 днів.</p>
          </details>
        </div>}
        {s.note && <p role="status" className="rounded-xl bg-p-warn/15 px-4 py-3 text-[14px]">{s.note}</p>}
        {error && <div role="alert" className="rounded-xl bg-p-danger/15 px-4 py-3 text-[14px]">{error}{" "}
          <button type="button" className="min-h-11 font-bold underline" onClick={() => setError(null)}>{running ? "Спробувати ще раз" : "Зрозуміло"}</button>
        </div>}
        <div ref={end} className="scroll-mb-48" />
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-p-line bg-p-bg px-4 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] min-[820px]:mx-0 min-[820px]:px-0">
        {s.round <= 1 && continues}
        {!s.private && <button type="button" aria-haspopup="dialog" onClick={() => setSheet("memory")} className="flex min-h-11 w-full items-center text-left text-[13px] font-bold text-p-muted">
          {known ? `Враховано рішень: ${known.decisions.length}${known.open ? ` · відкритих питань: ${known.open}` : ""}` : "Не вдалося прочитати пам’ять"} ›
        </button>}
        {s.private && <p className="flex min-h-11 items-center text-[13px] font-bold text-p-muted">Приватна розмова без пам’яті</p>}
        <Composer text={draft} onText={setDraft} onSend={() => void send()} disabled={busy !== null || queued !== "" || (preflight && thinking)} sending={false} voice={voice}
          placeholder={preflight ? "Напиши або скажи, як продовжити" : "Напиши повідомлення"}
          before={<button type="button" aria-label="Додати файли" aria-haspopup="dialog" onClick={() => setSheet("files")} className="flex size-12 flex-none items-center justify-center rounded-full border border-p-line"><Icon d="M12 5v14M5 12h14" /></button>} />
        <p className="mt-1.5 text-[12px] text-p-muted">
          {preflight && "Надіслати = дозволити обговорення гіпотез. "}
          {`Відповідь: до ${rounds} раундів, приблизно ${low === high ? `$${low.toFixed(2).replace(".", ",")}` : "$0,10–0,25"} за кожен.`}
        </p>
      </div>

      <Sheet open={sheet === "memory"} title="Що я враховую" onClose={() => setSheet(null)}>
        {known?.decisions.length ? <ul className="list-disc space-y-2 pl-5 text-[15px]">{known.decisions.map((d, i) => <li key={i} className="wrap-anywhere">{d}</li>)}</ul>
          : <p>{known ? "Твоїх рішень у цій справі ще немає." : "Не вдалося прочитати пам’ять. Онови сторінку."}</p>}
        <Link href={`/parent/brainstorm/${s.id}/memory`} className="mt-4 inline-flex min-h-11 items-center font-bold text-p-primary">Уся пам’ять справи, завдання й нагадування →</Link>
      </Sheet>
      <Sheet open={sheet === "files"} title="Файли й матеріали" onClose={() => setSheet(null)}>
        <MaterialsPanel s={s} onSaved={setS} expanded />
      </Sheet>
      <Sheet open={sheet === "menu"} title="Розмова" onClose={() => setSheet(null)}>
        <div className="space-y-4">
          <CatalogHeader s={s} onSaved={setS} />
          <RoundsPicker name="rounds-menu" value={rounds} onChange={setRounds} />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={() => sessionMarkdown(s)} label="Скопіювати розмову" />
            <button type="button" className={secondary} onClick={() => download(sessionMarkdown(s), exportPath(s))}>Завантажити розмову</button>
            {s.devPlan && <button type="button" className={secondary} onClick={() => download(devPlanMarkdown(s, s.devPlan!), devPlanPath(s))}>Завантажити план</button>}
            {s.summary && !s.private && <Link href={`/parent/brainstorm?from=${s.id}#new`} className={secondary}>Нова розмова на основі цієї</Link>}
          </div>
          <p className="text-[13px] text-p-muted">Розмова й матеріали зберігаються лише в цьому закритому кабінеті.</p>
          <DeleteRoom id={s.id} disabled={running} />
        </div>
      </Sheet>
    </div>
  );
}

function DeleteRoom({ id, disabled }: { id: string; disabled: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" disabled={disabled} onClick={() => setSure(true)} className="min-h-11 text-[14px] font-bold text-p-danger disabled:opacity-50">Видалити розмову…</button>;
  return (
    <form action={deleteBrainstormAction.bind(null, id)} className="space-y-2 rounded-xl border border-p-line p-4">
      <p className="text-[15px]">Розмова, її рішення й план зникнуть назавжди.</p>
      <div className="flex gap-2">
        <button type="submit" className={`${secondary} text-p-danger`}>Так, видалити</button>
        <button type="button" className={secondary} onClick={() => setSure(false)}>Ні</button>
      </div>
    </form>
  );
}

function Bubble({ label, id, children }: { label: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-label={label} className="rounded-2xl rounded-tl-md border border-p-line bg-p-surface px-4 py-3.5 text-[15px] wrap-anywhere min-[820px]:mr-12">
      <p className="mb-1.5 text-[13px] font-bold text-p-muted">{label}</p>
      {children}
    </section>
  );
}

function Item({ item }: { item: ChatItem }) {
  if (item.kind === "me") return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-md bg-p-primary px-4 py-3 text-[15px] whitespace-pre-wrap text-white wrap-anywhere">{item.text}</p>;
  if (item.kind === "past") return <Bubble label="Попередній висновок"><p className="whitespace-pre-wrap"><Rich text={item.verdict} /></p></Bubble>;
  return (
    <Bubble label={`Раунд ${item.round}`}>
      <ul className="space-y-2.5">
        {item.turns.map((m, i) => (
          <li key={i} className={`border-l-4 pl-3 ${COLOR[m.speaker]}`}>
            <b className="text-[14px]">{AGENT_LABEL[m.speaker]}</b>{m.agree && <span className="text-[13px] font-bold text-p-success"> · згоден</span>}
            <span className="block text-[15px]">{m.error ? <span className="text-p-muted">Не відповів: {turnErrorReason(m.error)}.</span> : <Rich text={m.position || m.text.slice(0, 240)} />}</span>
          </li>
        ))}
      </ul>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Читати повністю</summary>
        <div className="space-y-3">{item.turns.map((m, i) => <MessageCard key={i} m={m} />)}</div>
      </details>
    </Bubble>
  );
}

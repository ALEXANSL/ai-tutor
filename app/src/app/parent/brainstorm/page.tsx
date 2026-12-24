import { RoomFocus } from "../RoomFocus";
import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listSessions, loadSession } from "@/server/brainstorm/service";
import { DEEP_SEARCH_LIMIT, searchableFragments } from "@/server/brainstorm/search";
import { FRAGMENT_LABEL, bestFragments, excerpt } from "@/lib/brainstorm-search";
import { searchWithDays } from "@/lib/jarvis-search";
import { during } from "@/lib/jarvis-when";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { NewBrainstormForm } from "@/components/parent/brainstorm/NewBrainstormForm";
import { STATE_LABEL } from "@/components/parent/brainstorm/labels";
import {
  TOPICS, TOPIC_LABEL, catalogCounts, displayTitle, filterCatalog, groupByMonth, isArchived, money, topicOf,
  type BrainstormState, type CatalogView, type Topic,
} from "@/lib/brainstorm";
import { PageTitle, Panel, parentButton, parentInput } from "../ui";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const VIEWS: { key: CatalogView; label: string }[] = [
  { key: "active", label: "Поточні" },
  { key: "archive", label: "Архів" },
  { key: "all", label: "Усі" },
];
const chip = "inline-flex min-h-9 items-center rounded-full border px-3 text-[13px] font-bold";
const dateUk = (iso: string, timeZone: string) => new Date(iso).toLocaleDateString("uk-UA", { day: "numeric", month: "short", timeZone });

/**
 * D-152 / D-168: «Мозковий штурм ШІ». One page = the catalogue: current discussions, the archive
 * (finished ones go there by themselves), search, topics. A new discussion opens from the top button.
 */
export default async function BrainstormPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { familyId } = await requireParentAccess();
  const raw = await searchParams;
  const view = (VIEWS.some(v => v.key === one(raw.view)) ? one(raw.view) : "active") as CatalogView;
  const q = one(raw.q).trim().slice(0, 200);
  const topic = TOPICS.includes(one(raw.topic) as Topic) ? one(raw.topic) : "";
  const fromId = /^[0-9a-f-]{36}$/i.test(one(raw.from)) ? one(raw.from) : "";

  const [items, timeZone, content] = await Promise.all([
    listSessions(familyId).catch(() => []), getFamilyTimezone(forFamily(familyId)),
    q ? searchableFragments(familyId).catch(() => null) : null,
  ]);
  const said = content?.byRoom;
  const earlier = fromId ? await loadSession(familyId, fromId).catch(() => null) : null;
  const from = earlier?.private ? null : earlier;
  const showForm = one(raw.new) === "1" || Boolean(from) || items.length === 0;
  const counts = catalogCounts(items);
  const inView = filterCatalog(items, { view });
  const now = new Date();
  const found = searchWithDays(filterCatalog(items, { view, topic }), q, said, now, timeZone);
  const inside = found.when && during(found.when, timeZone);
  /** Why a discussion was found: its best words, or what was said on the asked days. */
  const why = (id: string) => {
    const all = said?.get(id) ?? [], then = inside ? all.filter(f => !f.at || inside(f.at)) : all;
    return found.words ? bestFragments(then, found.words) : then.filter(f => f.at).slice(0, 2);
  };
  const list = found.items;
  // An answer often sits in the archive, so an open tab never hides that it exists.
  const everywhere = q && view !== "all" ? searchWithDays(filterCatalog(items, { view: "all", topic }), q, said, now, timeZone) : null;
  // Near matches here never hide an exact one elsewhere.
  const elsewhere = !everywhere ? 0 : (found.close && !everywhere.close) || (found.missed && !everywhere.missed) ? everywhere.items.length : Math.max(0, everywhere.items.length - list.length);
  const topicsHere = TOPICS.filter(t => inView.some(i => topicOf(i) === t));
  const href = (p: { view?: string; q?: string; topic?: string }) => {
    const u = new URLSearchParams();
    const v = p.view ?? view, qq = p.q ?? q, t = p.topic ?? topic;
    if (v !== "active") u.set("view", v);
    if (qq) u.set("q", qq);
    if (t) u.set("topic", t);
    const s = u.toString();
    return `/parent/brainstorm${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <RoomFocus />
      <PageTitle action={showForm ? null : <Link href="/parent/brainstorm?new=1#new" className={parentButton}>＋ Нове обговорення</Link>}>
        Мозковий штурм ШІ
      </PageTitle>

      {showForm ? (
        <Panel id="new" title={from ? "Нове обговорення на основі попереднього" : "Нове обговорення"}>
          {from ? (
            <p className="mb-3 rounded-xl bg-p-bg px-3 py-2 text-[13px]">
              ШІ почнуть із висновку обговорення <b>«{displayTitle(from)}»</b>. Попереднє лишиться в архіві без змін.
            </p>
          ) : (
            <p className="mb-3 text-[13px] text-p-muted">
              Кожне питання — окреме обговорення зі своєю історією. Claude, ChatGPT і Gemini обговорюють його раундами; після кожних N раундів — пауза для твоєї відповіді, а якщо всі троє дійшли згоди раніше, обговорення зупиняється саме. Завершені обговорення самі переходять в Архів. Орієнтовно $0,10–0,25 за раунд; ліміт однієї сесії — $3.
            </p>
          )}
          <NewBrainstormForm fromId={from?.id} />
          {items.length > 0 ? <Link href={href({})} className="mt-3 inline-block text-[13px] font-bold text-p-muted">Скасувати</Link> : null}
        </Panel>
      ) : null}

      {items.length > 0 ? (
        <Panel>
          <nav aria-label="Розділи" className="mb-3 flex flex-wrap gap-2">
            {VIEWS.map(v => (
              <Link key={v.key} href={href({ view: v.key, topic: "" })} aria-current={v.key === view ? "page" : undefined}
                className={`${chip} ${v.key === view ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>
                {v.label} · {counts[v.key]}
              </Link>
            ))}
          </nav>

          <form action="/parent/brainstorm" method="get" role="search" className="mb-3 flex flex-wrap gap-2">
            {view !== "active" ? <input type="hidden" name="view" value={view} /> : null}
            {topic ? <input type="hidden" name="topic" value={topic} /> : null}
            <input name="q" type="search" defaultValue={q} placeholder="Спитай звичайними словами: що вирішили про озвучення?" aria-label="Пошук обговорень" className={`${parentInput} min-w-0 flex-1`} />
            <button type="submit" className={parentButton}>Знайти</button>
          </form>

          {topicsHere.length > 1 || topic ? (
            <div aria-label="Теми" className="mb-4 flex flex-wrap gap-1.5">
              <Link href={href({ topic: "" })} className={`${chip} ${!topic ? "border-p-primary text-p-primary" : "border-p-line text-p-muted"}`}>Усі теми</Link>
              {topicsHere.map(t => (
                <Link key={t} href={href({ topic: t })} className={`${chip} ${topic === t ? "border-p-primary text-p-primary" : "border-p-line text-p-muted"}`}>
                  {TOPIC_LABEL[t]} · {inView.filter(i => topicOf(i) === t).length}
                </Link>
              ))}
            </div>
          ) : null}

          {q && !content ? <p role="status" className="mb-3 text-sm font-bold">⚠ Зміст обговорень зараз недоступний, тож пошук іде лише за назвою, питанням і висновком.</p> : null}
          {content?.limited ? <p className="mb-3 text-sm text-p-muted">У коментарях і домовленостях шукаємо серед {DEEP_SEARCH_LIMIT} найновіших обговорень.</p> : null}
          {elsewhere > 0 ? <p className="mb-3 text-sm"><Link href={href({ view: "all" })} className="inline-flex min-h-11 items-center font-bold text-p-primary">Ще знайдено в інших розділах: {elsewhere} →</Link></p> : null}

          {found.when ? <p role="status" className="mb-3 text-sm text-p-muted">Розмови за: {found.when.label} ({[...new Set([found.when.from, found.when.to])].map(d => dateUk(d, "UTC")).join(" – ")}).</p> : null}
          {found.missed ? <p role="status" className="mb-3 text-sm text-p-muted">За цей час ({found.missed}) нічого немає.{list.length ? " Ось що є за інші дні." : ""}</p> : null}
          {found.close ? <p role="status" className="mb-3 text-sm text-p-muted">Точного збігу немає. Ось найближче.</p> : null}
          {list.length === 0 ? (
            <p className="py-3 text-sm text-p-muted">
              {q || topic
                ? <>Нічого не знайдено. <Link href={href({ q: "", topic: "" })} className="font-bold text-p-primary">Скинути пошук</Link></>
                : view === "active"
                  ? <>Немає поточних обговорень. Завершені — у розділі <Link href={href({ view: "archive" })} className="font-bold text-p-primary">Архів</Link>.</>
                  : "Тут поки порожньо."}
            </p>
          ) : (
            (q ? [{ label: found.close ? "Найближче за змістом" : found.when && !found.words ? "Від найновіших" : "Найкращі збіги", items: list }] : groupByMonth(list)).map(g => (
              <section key={g.label} aria-label={g.label} className="mb-2">
                <h2 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-p-muted">{g.label}</h2>
                <ul className="divide-y divide-p-line">
                  {g.items.map(s => (
                    <li key={s.id}>
                      <Link id={`room-${s.id}`} href={{ pathname: `/parent/brainstorm/${s.id}`, query: { origin: "catalog", view, q, topic } }} className="block scroll-mt-20 py-3">
                        <span className="block text-[15px] font-semibold">{displayTitle(s)}</span>
                        <span className="mt-0.5 block text-[12px] text-p-muted">
                          {TOPIC_LABEL[topicOf(s)]} · {STATE_LABEL[s.state as BrainstormState] ?? s.state}
                          {view === "all" && isArchived(s) ? " · в архіві" : ""} · {dateUk(s.updatedAt, timeZone)} · раундів: {s.round} · {money(s.costUsd)}
                        </span>
                        {q ? why(s.id).map((f, i) => (
                          <span key={i} className="mt-1 block border-l-2 border-p-primary pl-2 text-[13px] wrap-anywhere"><b>{FRAGMENT_LABEL[f.kind]}{f.at ? `, ${dateUk(f.at, timeZone)}` : ""}:</b> {excerpt(f.text, found.words)}</span>
                        )) : null}
                        {!q && s.verdict ? <span className="mt-1 line-clamp-2 block text-[13px]">{s.verdict.replace(/\*\*/g, "")}</span> : null}
                        {s.tags?.length ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {s.tags.map(t => <span key={t} className="rounded-full bg-p-bg px-2 py-0.5 text-[11px] text-p-muted">#{t}</span>)}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </Panel>
      ) : null}
    </>
  );
}

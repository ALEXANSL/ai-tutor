import type { Kind } from "./youtube-growth/contracts";

export type ChannelScope = Kind | "both";
/** `summary`, `top` and `traffic` are Google's statistics. `uploads` is our own record of the upload queue. */
export type ChannelFocus = "summary" | "top" | "traffic" | "uploads";
export type ChannelAsk = { scope: ChannelScope; span: "7" | "28" | "90"; focus: ChannelFocus };
/** What the last report was about, and which parts were already told for the same channel and period. */
export type ChannelTalk = ChannelAsk & {
  told: ChannelFocus[];
  /** How many times in a row Mia had to ask back or could not read the numbers. */
  stuck?: number;
};
/** `clarify`: which question to ask back. `same` means the very same numbers were asked for again. */
export type ChannelTurn = { ask: ChannelAsk; talk: ChannelTalk; intro: string } | { clarify: "part" | "same"; talk: ChannelTalk };

const CLARIFY_ORDER: ChannelFocus[] = ["summary", "top", "traffic"];
export const CLARIFY = "Скажи, що саме розповісти: перегляди й підписників, найкращі відео, звідки приходять глядачі чи завантаження?";
/** Asked back once, then Mia offers the screen, and after that only a short reminder: the same words are never read out in a circle. */
export function askBack(kind: "part" | "same", { focus, span, scope, stuck = 0 }: ChannelTalk): string {
  if (stuck > 2) return "Скажи «так», і відкрию екран, або назви інший період.";
  if (stuck > 1) return "Схоже, потрібне щось інше. " + (focus === "uploads" ? "Уся черга є на екрані «YouTube»." : "Усі показники є на екрані «Центр росту YouTube».") + " Відкрити?";
  if (kind === "part") return CLARIFY;
  if (focus === "uploads") return "Про завантаження щойно розповіла. Якщо потрібні перегляди, скажи «статистика». Або скажи «повтори».";
  const what = { summary: "перегляди й підписників", top: "найкращі відео", traffic: "джерела глядачів" }[focus];
  return `Щойно розповіла про ${what} за ${span} днів. Узяти ${span === "7" ? "місяць" : "тиждень"}${scope === "both" ? " чи лише один канал" : ""}? Або скажи «повтори».`;
}

const channelWord = /канал|youtube|ют[ую]б/u;
const statWord = /статист|аналітик|перегляд|підписник|підписк|показник|скільки (?:людей|глядачів)/u;
const viewed = /скільки (?:людей|глядачів)[^.]*(?:подив|перегля|дивил)/u;
const reportWord = /звіт/u;
/** Statistics of something else in the app: the child's study, money, courses. */
const otherSubject = /навчан|учн|оцін|успішн|домашн|розклад|витрат|грош|коштує|доларі|модел/u;
/** Advice and creation go to the talk or to the three AIs, not to the numbers. */
const advice = /(?:^|\s)(?:чому|навіщо|порад\p{L}*|ідеї?|чи варто|обговор\p{L}*)(?!\p{L})|як (?:нам |мені |можна )?(?:краще )?(?:збільш|покращ|підня|набра|залуч|розкру|просува|отрима)/u;
const change = /(?:^|\s)(?:додай|виправ|зміни|онови|перероби|розроби|прибери|видали)/u;
const make = /(?:^|\s)(?:створи|зроби|напиши|підготуй|придумай|запиши)/u;
const made = /ролик|відео|урок|курс|сценар|шортс|обкладин|опис|пост(?!\p{L})/u;

const topWord = /найкращ|найпопулярн|популярн|(?:^|\s)топ|(?:які|яке|яких|якому) (?:саме )?відео|лідер/u;
const trafficWord = /звідки|джерел|трафік/u;
/** Clear without the word «канал»: our popular videos, or where the viewers come from. */
const ownVideos = /(?:найпопулярн|найкращ|популярн|топ)\p{L}*[^.]*(?:відео|ролик)|(?:відео|ролик)\p{L}*[^.]*(?:найпопулярн|найкращ|популярн)/u;
const viewers = /(?:звідки|джерел)[^.]*(?:глядач|перегляд|трафік)/u;
const uploadWord = /черг|завантаж|опублікован|публікац|вийшло|останн\p{L}* (?:відео|урок|ролик)/u;
const again = /повтори|ще раз|не почу|не розчу/u;
/** How to answer, not what: a repeat only when nothing else was asked («озвуч», «текстом»). */
const manner = /озвуч|прочитай|вголос|голосом|текстом|письмово/u;
const more = /детальніш|докладніш|подробиц|що ще|ще щось|розкажи більше|далі/u;
const missed = /не те(?!\p{L})|не про те|не зрозумі|(?:просив|питав|мав на увазі) (?:про )?(?:інше|не)/u;

function scopeIn(s: string): ChannelScope | undefined {
  const kids = /дитяч|дітей|учн/u.test(s), adult = /доросл|edu(?!\p{L})/u.test(s);
  if (/обидв|обох|(?:^|\s)всі|(?:^|\s)усі/u.test(s) || (kids && adult)) return "both";
  return kids ? "kids" : adult ? "adult" : undefined;
}

function spanIn(s: string): { span: ChannelAsk["span"]; note?: string } | undefined {
  if (/сьогодні|вчора|за добу/u.test(s)) return { span: "7", note: "За окремі останні дні Google ще не має повних даних, тому беру тиждень. " };
  if (/(?:весь|увесь) час|(?:^|\s)(?:за|цей|весь) рік|з початку/u.test(s)) return { span: "90", note: "Найдовший доступний період — 90 днів. " };
  if (/квартал|90|дев.яносто|(?:3|три|трьох) місяц/u.test(s)) return { span: "90" };
  if (/тижн|тижд|(?:^|\s)(?:7|сім) дн/u.test(s)) return { span: "7" };
  if (/місяц|28|30|тридцять/u.test(s)) return { span: "28" };
}

const focusIn = (s: string): ChannelFocus | undefined =>
  topWord.test(s) ? "top" : trafficWord.test(s) ? "traffic" : statWord.test(s) ? "summary" : uploadWord.test(s) ? "uploads" : undefined;

const words = (s: string) => s.split(/\s+/u).filter(Boolean).length;

/**
 * Reads a question about the YouTube channels. `last` is what was told a moment ago, so «а за тиждень?» continues it
 * and the same question asked again never gets the same answer.
 */
export function channelTurn(input: string, last?: ChannelTalk): ChannelTurn | undefined {
  const s = input.toLocaleLowerCase("uk").replace(/[’ʼ]/gu, "'").replace(/\s+/gu, " ")
    .replace(/справи сьогодні/gu, "справи").replace(/[.!?]+$/u, "").trim();
  if (advice.test(s) || change.test(s) || (make.test(s) && made.test(s) && !reportWord.test(s))) return;
  const channels = channelWord.test(s), named = focusIn(s), scope = scopeIn(s), period = spanIn(s);
  const state = /стан канал|справи|як там|що (?:там|з|на|нового)|огляд|підсум/u.test(s) && !make.test(s);
  const fresh = !otherSubject.test(s) && (
    channels ? reportWord.test(s) || state || named !== undefined
      : /статист|аналітик/u.test(s) || viewed.test(s) || viewers.test(s) || (ownVideos.test(s) && !/(?:^|\s)(?:про|для|на тему)\s/u.test(s)) || (/перегляд|підписник/u.test(s) && /скільки|покажи|назви|розкажи|кількість|звіт/u.test(s)));
  if (last && missed.test(s) && !named && words(s) <= 12) return { clarify: "part", talk: { ...last, stuck: (last.stuck ?? 0) + 1 } };
  const short = words(s) <= 8 && !otherSubject.test(s) && !make.test(s);
  const wantsMore = more.test(s), repeat = again.test(s) || (manner.test(s) && !fresh);
  if (!fresh && !(last && short && (named || scope || period || wantsMore || repeat || reportWord.test(s)))) return;

  const ask: ChannelAsk = {
    scope: scope ?? (last && !fresh ? last.scope : channels && /каналів|канали|каналах/u.test(s) ? "both" : last?.scope ?? "both"),
    span: period?.span ?? last?.span ?? "28",
    focus: named ?? (last && !fresh ? last.focus : "summary"),
  };
  const same = last && last.scope === ask.scope && last.span === ask.span;
  let intro = period?.note ?? "";
  // «Звіт» or «статистика» can mean any part, so asking again brings the next one. A part named exactly is never swapped for another.
  const exact = named === "top" || named === "uploads" || named === "traffic" || (named === "summary" && !reportWord.test(s) && !/статист|аналітик/u.test(s));
  const back = (kind: "part" | "same"): ChannelTurn => ({ clarify: kind, talk: { ...last!, stuck: (last!.stuck ?? 0) + 1 } });
  if (same && !repeat && exact && last.focus === ask.focus && last.told.includes(ask.focus)) return back("same");
  if (same && !repeat && !exact && last.told.includes(ask.focus)) {
    const next = CLARIFY_ORDER.find(focus => !last.told.includes(focus));
    if (!next) return back("part");
    ask.focus = next;
    if (last.told.length) intro += "Додам те, чого ще не казала. ";
  }
  const told = same ? [...new Set([...last.told, ask.focus])] : [ask.focus];
  return { ask, talk: { ...ask, told }, intro };
}

/** Google's numbers are read live and never stored (D-255), so the archive and the model get only the fact of the answer. */
export function archivedReport(ask: ChannelAsk): string {
  if (ask.focus === "uploads") return "Розповіла про чергу й завантаження на YouTube.";
  const what = { summary: "статистику", top: "найпопулярніші відео", traffic: "джерела глядачів" }[ask.focus];
  return `Розповіла ${what} YouTube за ${ask.span} днів. Чисел не зберігаю: запитай ще раз, і прочитаю свіжі.`;
}

/** Once per channel and period, so that the other parts can be found by voice. */
export const channelHint = ({ focus, told }: ChannelTalk) =>
  focus === "summary" && told.length === 1 ? "\nМожу ще розповісти про найкращі відео або звідки приходять глядачі." : "";

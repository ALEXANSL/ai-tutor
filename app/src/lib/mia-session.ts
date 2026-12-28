import { socialIntent } from "./mia-presence";
import { courseQuestion, converse, type Turn } from "./mia-dialogue";
import { noteFrom } from "./voice-fields";

export type SessionTurn = Turn & { leaving?: boolean; farewell?: boolean; /** Asked aloud: hand the draft to the three AIs? */ offer?: boolean };

type Social = Exclude<ReturnType<typeof socialIntent>, "stop" | undefined>;

function chatTurn(previous: SessionTurn, reply: string): SessionTurn {
  return { state: previous.state, reply, ...(previous.course ? { course: true, draft: previous.draft } : {}) };
}

export function socialTurn(previous: SessionTurn, intent: Social, line: (kind: Social) => string): SessionTurn {
  if (intent === "bye" || intent === "night") return { ...chatTurn(previous, line(intent)), farewell: true };
  const field = previous.state.waiting;
  if (!field) return chatTurn(previous, line(intent));
  const reply = intent === "hello" ? "Привіт!" : intent === "smile" ? "Усміхаюся!" : line(intent);
  return chatTurn(previous, reply + " Повернімося до курсу. " + courseQuestion(field));
}

export function returnGreeting(previous: SessionTurn) {
  const field = previous.state.waiting;
  return "Знову вітаю!" + (field ? " " + courseQuestion(field) : "");
}

type Command = NonNullable<Turn["command"]>;
type Control = Extract<Command, { action: string }>;
type Decision = { next: SessionTurn; destination?: string; control?: Control; review?: boolean; discuss?: string };

export function confirmation(previous: SessionTurn, words: string): Decision | undefined {
  const phrase = words.trim().toLowerCase().replace(/[.!?]+$/u, "");
  const command = previous.command;
  if (previous.leaving && command && "href" in command) {
    if (phrase === "перейти без збереження") {
      return { destination: command.href, next: { state: {}, reply: "Переходжу до розділу." } };
    }
    if (/^(так|підтверджую|відкрий|ні|скасуй|залишайся)$/u.test(phrase)) {
      return { next: { state: {}, reply: "Залишаємось на сторінці." } };
    }
    return;
  }
  if (previous.offer && previous.draft) {
    if (/^(так|так,? передай|передай|підтверджую)$/u.test(phrase)) return { discuss: previous.draft, next: { state: {}, reply: "" } };
    if (/^(ні|не треба|не передавай|скасуй)$/u.test(phrase)) return { next: { state: {}, reply: "Добре, не передаю. Про що ще поговоримо?" } };
    if (/^(відкрий|покажи)( запит| завдання)?$/u.test(phrase)) return { review: true, next: { ...previous, reply: "Відкриваю запит." } };
    return;
  }
  if (!/^(так|підтверджую|відкрий)$/u.test(phrase)) return;
  if (command && "href" in command) {
    return { next: { ...previous, leaving: true,
      reply: "Незбережені зміни можуть зникнути. Скажи «перейти без збереження» або «залишайся»." } };
  }
  if (command) return { control: command, next: { state: {}, reply: "Застосовую. " + command.label + "." } };
  if (previous.course && previous.draft) return { review: true, next: { ...previous, reply: "Відкриваю заповнене завдання." } };
}

const team = /обговоріть|обговори (?:це |цю |ці )?.*(?:втрьох|команд|трьо)|мозков\p{L}* штурм|(?:передай|запитай|спитай|доручи|постав)\p{L}* .*(?:команді|команду|трьо[мх]|ші(?!\p{L}))/iu;

/** Only a phrase that no local rule understood goes to the model. Commands, courses, reports and requests to the three AIs stay local. */
export function needsModel(turn: SessionTurn) {
  return Boolean(turn.draft) && !turn.course && !turn.command && !turn.read && !turn.state.waiting && !team.test(turn.draft!);
}

/** In a voice talk nothing opens by itself: the price is said aloud and «так» is enough. */
export function offerDiscussion(turn: SessionTurn, usd: number): SessionTurn {
  if (!turn.draft || turn.course) return turn;
  if (turn.draft.length < 5) return { state: {}, reply: "Розкажи, будь ласка, трохи більше." };
  const cents = Math.round(usd * 100);
  const price = cents % 100 ? `${Math.floor(cents / 100)} долара ${cents % 100} центів`.replace(/^0 долара /u, "") : `${cents / 100} доларів`;
  return { ...turn, offer: true, reply: "Можу передати це на обговорення трьом ШІ. Це коштуватиме до " + price + ". Передати?" };
}

export function applyControl(command: Control, theme: (mode: "dark" | "light") => void) {
  const action = command.action;
  if (action === "dark" || action === "light") theme(action);
  else window.scrollTo({ top: action === "top" ? 0 : document.documentElement.scrollHeight });
}

type Row = { chat?: boolean; question: string; answer: string };
// Never replay effects, pending commands, permissions, or tool requests.
export function replay(rows: Row[], name: string): Turn {
  let previous: SessionTurn = { state: {}, reply: "" };
  for (const row of rows) {
    if (row.chat) { previous = chatTurn(previous, row.answer); continue; }
    if (!previous.state.waiting && noteFrom(row.question)) continue;
    previous = confirmation(previous, row.question)?.next ?? converse(previous.state, row.question, name);
  }
  return { state: previous.state, reply: rows.at(-1)?.answer ?? "",
    course: previous.course, draft: previous.course ? previous.draft : undefined };
}

// A local, extractive index. Do not claim a task was completed.
export function overview(rows: Row[]) {
  const meaningful = rows.filter(r => !socialIntent(r.question));
  const title = meaningful.find(r => !/^(так|підтверджую|відкрий|перейти без збереження)[.!?]?$/iu.test(r.question))?.question;
  const topics = new Set<string>();
  for (const { question } of rows) {
    if (/курс/iu.test(question)) topics.add("Курси");
    if (/канал|youtube|ютуб/iu.test(question)) topics.add("Канали");
    if (noteFrom(question)) topics.add("Коментарі");
    if (/дослід|знайди|пошук/iu.test(question)) topics.add("Дослідження");
    if (/код|розроб|баг/iu.test(question)) topics.add("Розробка");
  }
  const last = rows.at(-1)?.answer ?? "";
  const request = title;
  const result = [...meaningful].reverse().find(r => r.answer && !/^(Переходжу до розділу|Відкриваю заповнене завдання|Незбережені зміни)/u.test(r.answer))?.answer ?? last;
  const short = (s: string) => s.length > 140 ? s.slice(0, 139) + "…" : s;
  const synopsis = request ? "Запит «" + short(request) + "». " + short(result) : short(last);
  return { title: title?.slice(0, 70) || "Розмова", topics: [...topics].join(" · ") || "Розмова",
    synopsis };
}

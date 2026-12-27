import { findCommand } from "./jarvis-controls";

const questions = {
  topic: "Про що буде курс?",
  audience: "Для кого готуємо курс і що слухачі вже знають?",
  goal: "Що слухачі мають уміти після курсу?",
  count: "Скільки уроків заплануємо? Можна від 2 до 60.",
  style: "Як подати матеріал? Наприклад, через історії чи практичні завдання?",
};
type Field = keyof typeof questions;
type Brief = Partial<Record<Field, string>>;
type Scope = "kids" | "adult" | "both";
export type Dialogue = { brief?: Brief; waiting?: Field; report?: Scope };
export type Turn = {
  state: Dialogue; reply: string; speak?: boolean; read?: Scope; draft?: string;
  course?: boolean; command?: ReturnType<typeof findCommand>;
};

function course(brief: Brief): Turn {
  const waiting = (Object.keys(questions) as Field[]).find(k => !brief[k]);
  if (waiting) return { state: { brief, waiting }, reply: questions[waiting] };
  const draft = [
    "Сценарій курсу «" + brief.topic + "».", "Аудиторія: " + brief.audience + ".",
    "Результат: " + brief.goal + ".", brief.count + " уроків.",
    "Формат: " + brief.style + ".", "Для кожного уроку підготуй вступ, пояснення, приклад і практичне завдання.",
  ].join("\n");
  return { state: {}, reply: "Зібрала побажання. Переглянь завдання перед створенням курсу.", draft, course: true };
}

function countIn(text: string) {
  const digits = text.match(/(?:^|\s)(\d{1,2})(?:\s*(?:урок|занят)|$)/u)?.[1];
  return digits && +digits >= 2 && +digits <= 60 ? digits : undefined;
}

export function converse(state: Dialogue, input: string, name: string): Turn {
  const raw = input.trim();
  const s = raw.toLocaleLowerCase("uk").replace(/\s+/gu, " ").replace(/[.!?]+$/u, "");
  const plain = (reply: string): Turn => ({ state: {}, reply });
  if (/^(скасуй|стоп|забудь|почнемо спочатку|не треба|відміна)$/u.test(s)) return plain("Добре. Про що поговоримо?");
  const hello = /(?:^|\s|,)(привіт|вітаю|добрий (день|вечір|ранок)|як справи)/u.test(s);
  const intro = hello ? "Привіт! Я на зв’язку. " : "";
  const destination = s.match(/(?:^|[,!?.]\s*)(?:хочу (?:перейти (?:до|в|у)|подивитися|глянути)|давай (?:зайдемо (?:до|в|у)|глянемо)|де (?:в нас|у нас|моя)|мені (?:потрібна|потрібні|потрібен))\s+(.+?)$/u)?.[1];
  const command = findCommand(raw, name) ?? (destination ? findCommand(destination, name) : undefined);
  if (command && !state.waiting && !state.report && (!destination || "href" in command)) return { state, command, reply: "Ти про «" + command.label + "»?" };
  const writing = /письмов|текст|напиши|без голосу|не озвуч|не вголос/u.test(s);
  const speaking = !writing && /озвуч|вголос|голосом|усно|прочитай|розкажи/u.test(s);
  const asksCourse = /(?:^|\s)курс(?:у|а|ом|ів)?(?!\p{L})/u.test(s) && /сценар|створ|зроб|підгот|хочу|напиш|розроб|план/u.test(s);
  const channels = /канал|youtube|ют[ую]б/u.test(s);
  const asksReport = channels && /звіт|стан|справи|як там|що (там|з|на|нового)|огляд|підсум/u.test(s);
  const unsupported = /підписник|перегляд|дохід|аналітик|статист/u.test(s);
  if (unsupported && channels && !asksCourse) return plain("У мене є лише записи майстерні про завантаження. Для статистики потрібна аналітика YouTube.");
  if (!asksCourse && (asksReport || state.report && (writing || speaking || channels || /обидв|дитяч|доросл/u.test(s)))) {
    const kids = /дитяч|дітей|учн/u.test(s);
    const adult = /доросл|edu/u.test(s);
    const scope: Scope = kids !== adult ? kids ? "kids" : "adult" : asksReport || /обидв/u.test(s) ? "both" : state.report ?? "both";
    if (!writing && !speaking) return { state: { report: scope }, reply: intro + "Короткий звіт про канали озвучити чи написати?" };
    return { state: {}, read: scope, speak: speaking, reply: intro };
  }
  if (asksCourse && (!state.waiting || /новий курс|інший курс/u.test(s)) && !asksReport && !/не (пиши|створюй|треба|роби)/u.test(s)) {
    const brief: Brief = {};
    const topic = raw.match(/курс(?:у|а)?\s+(?:про|на тему|з|із)\s+(.+?)(?=\s+(?:для|на \d)|[.!?]*$)/iu)?.[1];
    if (topic && !/^\d/u.test(topic)) brief.topic = topic;
    const audience = raw.match(/для\s+([^,.!?]+?)(?=\s+(?:на \d|про )|[,.!?]|$)/iu)?.[1];
    if (audience) brief.audience = audience;
    if (/урок|занят/u.test(s)) brief.count = countIn(s);
    const turn = course(brief);
    return { ...turn, reply: intro + turn.reply };
  }
  if (state.waiting) {
    if (raw.length > 700) return { state, reply: "Сформулюй, будь ласка, коротше, до 700 символів." };
    const value = state.waiting === "count" ? countIn(s) : raw;
    if (!value) return { state, reply: questions[state.waiting] };
    return course({ ...state.brief, [state.waiting]: value });
  }
  if (state.report && /^(так|ага|добре|ок)$/u.test(s)) return { state, reply: "Як тобі зручніше отримати звіт — голосом чи текстом?" };
  if (hello && !s.replace(name.toLocaleLowerCase("uk"), "").replace(/привіт|вітаю|добрий (день|вечір|ранок)|як (?:у тебе )?справи|сьогодні|[,.!?\s]/gu, "")) {
    return plain(intro + "Готова до роботи. Як твій день?");
  }
  return { state: {}, reply: intro + "Можемо опрацювати це разом. Перевір запит перед передачею команді ШІ.", draft: raw };
}

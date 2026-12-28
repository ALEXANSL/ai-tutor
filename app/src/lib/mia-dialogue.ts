import { findCommand, findPlace, screenFor } from "./jarvis-controls";
import { askBack, channelTurn, type ChannelAsk, type ChannelTalk } from "./mia-channels";

const questions = {
  topic: "Про що буде курс?",
  audience: "Для кого готуємо курс і що слухачі вже знають?",
  goal: "Що слухачі мають уміти після курсу?",
  count: "Скільки уроків заплануємо? Можна від 2 до 60.",
  style: "Як подати матеріал? Наприклад, через історії чи практичні завдання?",
};
type Field = keyof typeof questions;
export function courseQuestion(field: Field) { return questions[field]; }
type Brief = Partial<Record<Field, string>>;
export type Dialogue = { brief?: Brief; waiting?: Field; report?: ChannelTalk };
export type Turn = {
  state: Dialogue; reply: string; speak?: boolean; read?: ChannelAsk; draft?: string;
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
  if (/\d\s*[-–—]\s*\d/u.test(text)) return;
  const word = text.replace(/[’ʼ]/gu, "'").replace(/\s+(?:урок|занят).*$/u, "");
  const units = "нуль один два три чотири п'ять шість сім вісім дев'ять десять одинадцять дванадцять тринадцять чотирнадцять п'ятнадцять шістнадцять сімнадцять вісімнадцять дев'ятнадцять".split(" ");
  const tens = ["двадцять", "тридцять", "сорок", "п'ятдесят", "шістдесят"];
  const [first, second, extra] = word.split(" ");
  const tensIndex = tens.indexOf(first!);
  const unit = second ? units.indexOf(second) : 0;
  if (tensIndex >= 0 && !extra && unit >= 0 && unit < 10) {
    const n = (tensIndex + 2) * 10 + unit;
    return n <= 60 ? String(n) : undefined;
  }
  if (units.indexOf(word) >= 2) return String(units.indexOf(word));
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
  if (state.waiting) {
    if (raw.length > 700) return { state, reply: "Сформулюй, будь ласка, коротше, до 700 символів." };
    const value = state.waiting === "count" ? countIn(s) : raw;
    if (!value) return { state, reply: state.waiting === "count" ? "Назви одне число від 2 до 60." : questions[state.waiting] };
    return course({ ...state.brief, [state.waiting]: value });
  }
  if (/^(дякую|спасибі)$/u.test(s)) return plain("Будь ласка!");
  if (/^(а )?що ти вмієш$/u.test(s)) return plain("Можу підготувати курс, звіт про канали або знайти потрібний розділ.");
  const destination = s.match(/(?:^|[,!?.]\s*)(?:хочу (?:перейти (?:до|в|у)|подивитися|глянути)|давай (?:зайдемо (?:до|в|у)|глянемо)|де (?:в нас|у нас|моя)|мені (?:потрібна|потрібні|потрібен))\s+(.+?)$/u)?.[1];
  const command = findCommand(raw, name) ?? (destination ? findCommand(destination, name) : undefined);
  if (command && !state.waiting && (!destination || "href" in command)) return { state, command, reply: "Ти про «" + command.label + "»?" };
  const place = findPlace(raw, name);
  if (place) return { state, command: place, reply: "Це розділ «" + place.label + "». " + place.about + " Відкрити?" };
  const writing = /письмов|текст|напиши|без голосу|не озвуч|не вголос/u.test(s);
  const speaking = !writing && /озвуч|вголос|голосом|усно|прочитай|розкажи/u.test(s);
  const asksCourse = /(?:^|\s)курс(?:у|а|ом|ів)?(?!\p{L})/u.test(s) &&
    /створи|зроби|підготуй|хочу|напиши|розроби|потрібен/u.test(s) &&
    !/зміни|додай|обговор|чи варто|виправ|перероби|не хочу/u.test(s);
  // Course publication belongs to the studio. An explicit channel report still wins.
  const publishedCourse = /курс/u.test(s) && /опублік|викладен|вже вийш|залит/u.test(s)
    && !/статистик|аналітик|перегляд|черг|завантаження|звіт/u.test(s);
  const channels = asksCourse || publishedCourse ? undefined : channelTurn(raw, state.report);
  if (channels) {
    if ("clarify" in channels) return { state: { report: channels.talk }, reply: intro + askBack(channels.clarify, channels.talk),
      ...(channels.talk.stuck! > 1 ? { command: screenFor(channels.talk.focus) } : {}) };
    return { state: { report: channels.talk }, read: channels.ask, speak: writing ? false : speaking || undefined, reply: intro + channels.intro };
  }
  if (asksCourse && !/не (пиши|створюй|треба|роби)/u.test(s)) {
    const brief: Brief = {};
    const topic = raw.match(/курс(?:у|а)?\s+(?:про|на тему|з|із)\s+(.+?)(?=\s+(?:для|на \d)|[.!?]*$)/iu)?.[1];
    if (topic && !/^\d/u.test(topic)) brief.topic = topic;
    const audience = raw.match(/для\s+([^,.!?]+?)(?=\s+(?:на \d|про )|[,.!?]|$)/iu)?.[1];
    if (audience) brief.audience = audience;
    if (/урок|занят/u.test(s)) brief.count = countIn(s);
    const turn = course(brief);
    return { ...turn, reply: intro + turn.reply };
  }
  if (hello && !s.replace(name.toLocaleLowerCase("uk"), "").replace(/привіт|вітаю|добрий (день|вечір|ранок)|як (?:у тебе )?справи|сьогодні|[,.!?\s]/gu, "")) {
    return plain(intro + "Готова до роботи. Як твій день?");
  }
  return { state: {}, reply: intro + "Можемо опрацювати це разом. Перевір запит перед передачею команді ШІ.", draft: raw };
}

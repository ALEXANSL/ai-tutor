// Short local lines use the same device voice as the rest of the conversation.
const lines = {
  hello: ["Привіт! Рада тебе чути.", "Привіт! Як у тебе справи?", "Вітаю! Про що поговоримо?"],
  welcomeBack: ["І тобі привіт! Як справи?", "Привіт! Як минув день?"],
  bye: ["До зустрічі! Було приємно поспілкуватися.", "Бувай! Рада була тебе чути.", "До зв’язку! Бережи себе."],
  night: ["На добраніч! Гарних снів.", "Добраніч! Відпочивай."],
  thanks: ["Будь ласка!", "Рада допомогти!"],
  smile: ["Ось так?", "Усміхаюся!"],
  think: ["Дай мені хвильку.", "Секундочку, я думаю.", "Хочу точніше відповісти."],
  archive: ["Шукаю в наших розмовах.", "Хвильку, переглядаю наші розмови."],
  report: ["Звіряю записи про канали.", "Секундочку, перевіряю дані каналів."],
};
export type WaitKind = "think" | "archive" | "report";
type Kind = keyof typeof lines;

export function socialIntent(input: string, name = "") {
  const parts = input.toLowerCase().replace(/[’ʼ]/gu, "'").replace(/[.,!?…:—–-]+/gu, " ").trim().split(/\s+/u);
  const names = ["мія", "міа", "міє", "джарвіс", "джарвісе", name.trim().toLowerCase()];
  if (names.includes(parts[0]!)) parts.shift();
  if (names.includes(parts.at(-1)!)) parts.pop();
  const phrase = parts.join(" ");
  if (/^(стоп|вимкни голосовий режим|заверши дзвінок|припини)$/u.test(phrase)) return "stop";
  if (/^(привіт|привітик|вітаю|добрий (день|ранок|вечір)|доброго (дня|ранку|вечора)|здоровенька була)$/u.test(phrase)) return "hello";
  if (/^(?:дякую )?(?:на добраніч|добраніч|солодких снів)$/u.test(phrase)) return "night";
  if (/^(?:дякую )?(?:бувай|до побачення|до зустрічі|до зв'язку|побачимось|побачимося|прощавай|закінчимо|на сьогодні все|гарного дня)$/u.test(phrase)) return "bye";
  if (/^(дякую|дуже дякую|спасибі|красно дякую)$/u.test(phrase)) return "thanks";
  if (/^(?:будь ласка )?(?:усміхнись|усміхнися|посміхнись|посміхнися)(?: будь ласка)?$/u.test(phrase)) return "smile";
}

export function createPresence() {
  const indexes = new Map<Kind, number>();
  let lastCue = -Infinity;
  function line(kind: Kind) {
    const variants = lines[kind];
    const index = indexes.get(kind) ?? 0;
    indexes.set(kind, (index + 1) % variants.length);
    return variants[index]!;
  }
  // A cue never starts another request, extends its deadline or enters memory.
  function wait(kind: WaitKind, active: () => boolean, say: (text: string, end: () => void) => void) {
    let ended = false;
    let release: (() => void) | undefined;
    let guard: ReturnType<typeof setTimeout> | undefined;
    let speaking: Promise<void> | undefined;
    const done = () => { clearTimeout(guard); release?.(); };
    const timer = setTimeout(() => {
      if (ended || !active() || Date.now() - lastCue < 15000) return;
      lastCue = Date.now();
      speaking = new Promise<void>(resolve => { release = resolve; });
      guard = setTimeout(done, 4000);
      say(line(kind), done);
    }, 1800);
    return {
      ready() { ended = true; clearTimeout(timer); return speaking; },
      cancel() { ended = true; clearTimeout(timer); done(); },
    };
  }
  return { line, wait };
}

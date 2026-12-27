/* global miaModules */
// Browser simulation. Timings and speech/mic signals are deliberately mocked.
// The eight bundled library modules are the actual app's pure logic.
const { createPresence, socialIntent } = miaModules["mia-presence"];
const { voicePlayback } = miaModules["mia-playback"];
const { receiveVoice } = miaModules["mia-stream"];
const { contextFor } = miaModules["mia-context"];
const { converse } = miaModules["mia-dialogue"];
const { socialTurn, replay, returnGreeting } = miaModules["mia-session"];

const scenarios = {
  fast: { firstAt: 300, finalAt: 700, speechMs: 1000 },
  slow: { firstAt: 2500, finalAt: 3300, speechMs: 1000 },
  broken: { firstAt: 300, finalAt: 700, speechMs: 1000, broken: true },
  timeout: { firstAt: 17000, finalAt: 21000, speechMs: 5000 },
};
const opening = "Для демонстрації оберімо тему про гори.";
const suffix = "Почнемо з простого прикладу.";
const question = "Розкажи про гори";
function mockedStream(network, options, log) {
  const encoder = new TextEncoder();
  let timers = [];
  let ended = false;
  const clear = () => timers.forEach(clearTimeout);
  return new Response(new ReadableStream({
    start(controller) {
      const finish = (aborted = false) => {
        if (ended) return;
        ended = true;
        clear();
        network.removeEventListener("abort", abort);
        if (aborted) controller.error(new Error("Mock network stopped"));
        else controller.close();
      };
      const abort = () => { log("network-stop", "Імітовану мережу зупинено"); finish(true); };
      const packet = event => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      if (network.aborted) { finish(true); return; }
      network.addEventListener("abort", abort, { once: true });
      timers = [
        setTimeout(() => { packet({ first: opening }); log("first-packet", "Перший пакет"); }, options.firstAt),
        setTimeout(() => {
          packet(options.broken ? { error: true } : { reply: opening + " " + suffix });
          log("final-packet", options.broken ? "Імітований обрив" : "Останній пакет");
          finish();
        }, options.finalAt),
      ];
    },
    cancel() { ended = true; clear(); },
  }), { headers: { "content-type": "application/x-ndjson" } });
}

async function voiceScenario(options, signal, onEvent = () => {}) {
  const start = performance.now();
  const events = [];
  const saved = [];
  const presence = createPresence();
  let speaking = false;
  let overlap = false;
  const log = (type, message) => {
    const row = { type, message, ms: Math.round(performance.now() - start) };
    events.push(row);
    onEvent(row);
  };
  const speak = (text, duration, type) => new Promise(resolve => {
    if (signal.aborted) { resolve(false); return; }
    overlap ||= speaking;
    speaking = true;
    log(type + "-start", text);
    const done = (ok) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      speaking = false;
      log(ok ? type + "-end" : type + "-stop", ok ? "Фразу завершено" : "Озвучення зупинено");
      resolve(ok);
    };
    const stop = () => done(false);
    const timer = setTimeout(() => done(true), duration);
    signal.addEventListener("abort", stop, { once: true });
  });
  const save = text => { saved.push(text); log("saved", "Запис у пам’яті демо: " + text); };
  log("question", "Ти: " + question + " · мікрофон закрито");
  const cue = presence.wait("think", () => !signal.aborted,
    (text, done) => { void speak(text, 1500, "cue").then(done); });
  const stopCue = () => cue.cancel();
  signal.addEventListener("abort", stopCue, { once: true });
  let result;
  try {
    result = await voicePlayback(signal, (network, emit) => {
      log("request", "Один імітований запит (0 реальних)");
      return receiveVoice(mockedStream(network, options, log), emit);
    }, async (first, started) => {
      await cue.ready();
      if (signal.aborted) return false;
      started();
      return speak(first, options.speechMs, "first");
    }, save);
    await cue.ready();
    if (!signal.aborted) {
      save(result.reply);
      if (result.rest) await speak(result.rest, 900, "rest");
    }
  } catch {
    await cue.ready();
    if (!signal.aborted) await speak("Не отримала відповідь. Я слухаю, можемо продовжити.", 900, "rest");
  } finally {
    cue.cancel();
    signal.removeEventListener("abort", stopCue);
  }
  if (!signal.aborted || signal.reason === "interrupt") {
    overlap ||= speaking;
    log("mic", "Мікрофон готовий (імітація)");
  } else log("closed", "Дзвінок завершено · мікрофон вимкнено");
  const first = events.find(e => e.type === "first-start");
  const firstSound = events.find(e => ["cue-start", "first-start", "rest-start"].includes(e.type));
  const final = events.find(e => e.type === "final-packet");
  const mic = events.find(e => e.type === "mic");
  const lastSpeech = events.findLast(e => /-(?:end|stop)$/.test(e.type));
  return {
    events, saved, overlap,
    requests: events.filter(e => e.type === "request").length,
    firstMs: first?.ms, soundMs: firstSound?.ms,
    micGapMs: mic && lastSpeech ? mic.ms - lastSpeech.ms : undefined,
    firstBeforeFinal: first && final ? first.ms < final.ms : undefined,
  };
}

function memoryScenario() {
  const session = "demo-new";
  const rows = [
    { session, question: "Хочу створити курс про гори", answer: "Для кого готуємо курс?" },
    { session: "demo-old", question: "Для демонстрації обрали тему планети", answer: "Домовилися про шість уроків." },
    { session: "demo-old", question: "Дякую", answer: "Будь ласка!" },
  ];
  const current = contextFor("Що я казав про гори?", rows, session);
  const old = contextFor("Що я казав про планети?", rows, session);
  const missing = contextFor("Що я казав про океан?", rows, session);
  let turn = converse({}, "Створи курс про гори", "Міа");
  const prompt = turn.reply;
  const presence = createPresence();
  const evidence = [];
  for (const words of ["Привіт!", "Дякую!", "Міа, посміхнись!"]) {
    turn = socialTurn(turn, socialIntent(words), presence.line);
    evidence.push({ question: words, reply: turn.reply, passed: turn.state.waiting === "audience" && turn.reply.endsWith(prompt) });
  }
  turn = socialTurn(turn, "bye", presence.line);
  evidence.push({ question: "Новий дзвінок після прощання", reply: returnGreeting(turn), passed: returnGreeting(turn).endsWith(prompt) });
  const course = ["Створи курс про гори", "Для дітей", "Назвати вершини", "шість", "Історії"]
    .map(question => ({ question, answer: "Демо" }));
  const restored = replay([...course, { chat: true, question: "Дякую", answer: "Будь ласка!" }], "Міа");
  evidence.push({ question: "Курс після подяки в архіві", reply: restored.draft ?? "Чернетку втрачено",
    passed: restored.course === true && restored.draft?.includes("6 уроків") && !restored.command });
  evidence.push(
    { question: "Що я казав про гори?", reply: current.quote ?? "Не знайдено", passed: current.current && current.quote === rows[0].question },
    { question: "Що я казав про планети?", reply: old.quote ?? "Не знайдено", passed: !old.current && old.quote === rows[1].question },
    { question: "Що я казав про океан?", reply: missing.quote ?? "Не знайдено", passed: missing.quote === undefined },
  );
  return evidence;
}

// Export for the local Node smoke check, without loading a browser or a service.
if (typeof document === "undefined") {
  globalThis.miaDemo = { scenarios, voiceScenario, memoryScenario };
} else {
  const el = id => document.getElementById(id);
  const transcript = el("timeline");
  let controller;
  const append = (label, message) => {
    const row = document.createElement("li");
    const time = document.createElement("strong");
    time.textContent = label + " ";
    row.append(time, document.createTextNode(message));
    transcript.append(row);
  };
  const busy = value => {
    el("run").disabled = value;
    el("memory").disabled = value;
    el("mode").disabled = value;
    el("interrupt").disabled = !value;
    el("stop").disabled = !value;
  };
  el("run").onclick = async () => {
    controller = new AbortController();
    transcript.replaceChildren();
    el("result").textContent = "Триває симуляція…";
    busy(true);
    try {
      const result = await voiceScenario(scenarios[el("mode").value], controller.signal, row => {
        append(row.ms + " мс", row.message);
        const status = row.type.endsWith("-start") ? "Говорить (імітація)" :
          row.type === "mic" ? "Слухає (імітація)" : row.type === "closed" ? "Завершено" :
          row.type === "question" || /-(?:end|stop)$/.test(row.type) ? "Задумалась (імітація)" : undefined;
        if (status) el("status").textContent = status;
      });
      const metric = value => value === undefined ? "—" : value + " мс";
      el("result").textContent = [
        "До першої озвученої репліки: " + metric(result.soundMs),
        "До першої змістовної фрази: " + metric(result.firstMs),
        "Від кінця озвучення до мікрофона: " + metric(result.micGapMs),
        "Накладання: " + (result.overlap ? "Є" : "Немає"),
        "Запитів: " + result.requests + " імітований / 0 реальних",
        "Збережених відповідей: " + result.saved.length,
      ].join("\n");
    } catch (error) {
      el("result").textContent = "Помилка демо: " + error.message;
    } finally { busy(false); }
  };
  el("interrupt").onclick = () => controller?.abort("interrupt");
  el("stop").onclick = () => controller?.abort("stop");
  el("memory").onclick = () => {
    transcript.replaceChildren();
    const evidence = memoryScenario();
    for (const row of evidence) append(row.passed ? "✓" : "✗", row.question + " → " + row.reply);
    el("result").textContent = evidence.filter(x => x.passed).length + "/" + evidence.length + " локальних сценаріїв пройдено.";
    el("status").textContent = "Локальна перевірка";
  };
}

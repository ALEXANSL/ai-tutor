import { asksWhatWasDecided, memoryLead, type Remembered } from "./jarvis-remember";
import { courseQuestion } from "./mia-dialogue";
import type { SessionTurn } from "./mia-session";

export type DecisionMemoryResult = { status: "ok"; found: Remembered[] } | { status: "unavailable" };

/** Strip addresses and conversational lead-ins, preserving the same name when it is the topic. */
export function decisionQuestion(words: string, name: string): string | undefined {
  let question = words.trim();
  const names = [name.trim(), "Міа", "Мія", "Міє", "Джарвіс", "Джарвісе"].filter(Boolean);
  let previous: string;
  do {
    previous = question;
    for (const alias of names) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const leading = new RegExp("^" + escaped + "[,!:\\s]+", "iu");
      const trailing = new RegExp(",\\s*" + escaped + "[.!?]*$", "iu");
      question = question.replace(leading, "").replace(trailing, "?").trim();
    }
    question = memoryLead(question);
  } while (question !== previous);
  // Intent detection can ignore a date, but the query retains it for the actual search.
  return asksWhatWasDecided(question) ? question : undefined;
}

export async function lookupDecisionMemory(question: string, read: (question: string) => Promise<DecisionMemoryResult>, timeout = 6500): Promise<DecisionMemoryResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(question),
      new Promise<DecisionMemoryResult>(resolve => { timer = setTimeout(() => resolve({ status: "unavailable" }), timeout); }),
    ]);
  } catch { return { status: "unavailable" }; }
  finally { clearTimeout(timer); }
}

export function decisionLabel(kind: Remembered["kind"]) {
  return kind === "decision" ? "Твоє рішення" : kind === "agreed" ? "Домовленість ШІ" : "Попереднє обговорення";
}

/** The full excerpt and link stay on screen; the voice gives one short, attributed result. */
export function decisionMemoryTurn(previous: SessionTurn, result: DecisionMemoryResult): SessionTurn {
  const found = result.status === "ok" ? result.found : [];
  const first = found[0];
  let reply: string;
  if (result.status === "unavailable") reply = "Спільна пам’ять зараз недоступна. Спробуй ще раз.";
  else if (!first) reply = "У доступних попередніх обговореннях не знайшла підтвердженого запису на цю тему.";
  else {
    const text = first.text.trim().replace(/\s+/g, " ");
    const cut = text.length > 180 ? text.slice(0, 179).replace(/\s+\S*$/u, "") + "…" : text;
    reply = decisionLabel(first.kind) + ": «" + cut + "». " + (found.length > 1 ? "Інші записи й джерела на екрані." : "Джерело на екрані.");
  }
  if (previous.state.waiting) reply += " Повернімося до курсу. " + courseQuestion(previous.state.waiting);
  return { state: previous.state, reply, ...(previous.draft !== undefined ? { draft: previous.draft, course: previous.course } : {}) };
}

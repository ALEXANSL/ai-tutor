import { VoiceLimitError } from "./mia-stream";

type Answer = { reply: string; rest: string };

// Network time and playback time are independent. Only explicit cancellation
// stops both. The first complete sentence is provisional until final delivery.
export async function voicePlayback(
  signal: AbortSignal,
  receive: (network: AbortSignal, first: (text: string) => void) => Promise<Answer>,
  play: (text: string, started: () => void) => Promise<boolean>,
  saveInterrupted: (first: string) => void,
  deadline = 20000,
): Promise<Answer> {
  const network = new AbortController();
  let first = "";
  let opening: Promise<boolean> | undefined;
  const cancel = () => {
    network.abort();
    if (first) saveInterrupted(first);
  };
  if (signal.aborted) throw new Error("Stopped");
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => network.abort(), deadline);
  try {
    let answer: Answer | undefined;
    try {
      answer = await receive(network.signal, text => {
        if (network.signal.aborted || opening) return;
        opening = play(text, () => { if (!signal.aborted) first = text; });
      });
    } catch (error) {
      if (error instanceof VoiceLimitError) throw error;
      // A failed stream may have delivered a complete spoken phrase.
    } finally { clearTimeout(timeout); }
    const played = opening ? await opening : false;
    if (signal.aborted) throw new Error("Stopped");
    if (answer) return opening && !played ? { reply: answer.reply, rest: answer.reply } : answer;
    if (first && played) {
      const rest = "Далі зв’язок обірвався. Продовжимо?";
      return { reply: first + " " + rest, rest };
    }
    throw new Error("No voice response");
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

import type { PlaybackReply, PlayedStretch } from "@/lib/lesson-hub/contracts";

export type Heard = Omit<PlayedStretch, "sequence"> & { started?: boolean };
/** `saved`: the server has everything, but without `owner` the place is another tab's; `waiting`: tried again with the next stretch; `stopped`: this page is out of date. */
export type SyncState = { status: "saved"; revision: number; owner: boolean } | { status: "waiting" } | { status: "stopped" };

const BATCH = 40, MAX_QUEUE = 400;
class Refused extends Error {}

/** Sends what was played, one message at a time and in order. Nothing is lost on a short break of
 * the network: unsent stretches wait, and one sent twice is counted once by the server. */
export function createPlaybackSync(deckId: string, contentVersion: string, onState: (state: SyncState) => void) {
  let sessionId = "", sequence = 0, busy = false, stopped = false, owner = true, revision = 0;
  let queue: PlayedStretch[] = [];
  /** Her last press here, until the server confirms that this tab has the place. Only the reply tells whether it still had it. */
  let claim = 0;

  async function post(body: object): Promise<PlaybackReply> {
    // keepalive: the last message still leaves when the page is being closed.
    const res = await fetch(`/api/presentations/${deckId}/progress`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentVersion, ...body }), keepalive: true });
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) throw new Refused();
    if (!res.ok) throw new Error(String(res.status));
    return await res.json() as PlaybackReply;
  }
  async function pump() {
    if (busy || stopped) return;
    busy = true;
    try {
      for (let opened = 0; queue.length;) {
        if (!sessionId) {
          if (opened++ > 1) throw new Error("no session");
          const reply = await post({ kind: "open" });
          if (reply.status !== "open") throw new Error("no session");
          sessionId = reply.sessionId; revision = reply.revision; owner = true;
          continue;
        }
        // Another tab has the place. What was heard before her press still belongs to the old session.
        const earlier = !owner && claim ? queue.filter(stretch => stretch.sequence < claim) : queue;
        if (!earlier.length) { sessionId = ""; continue; }
        const batch = earlier.slice(0, BATCH), tail = batch[batch.length - 1]!, last = tail.sequence;
        const reply = await post({ kind: "played", sessionId, stretches: batch });
        if (reply.status !== "ok") { sessionId = ""; continue; }
        owner = reply.current; revision = reply.revision;
        queue = queue.filter(stretch => stretch.sequence > last);
        if (claim && last >= claim) {
          if (owner) claim = 0;
          // Her press went to a session that had already lost the place: say it again in a new one, without playing it twice.
          else queue.unshift({ ...tail, fromMs: tail.toMs });
        }
      }
      onState({ status: "saved", revision, owner });
    } catch (error) {
      stopped = error instanceof Refused;
      onState({ status: stopped ? "stopped" : "waiting" });
    } finally { busy = false; }
  }
  return {
    push({ started, ...heard }: Heard) {
      if (stopped) return;
      queue.push({ ...heard, sequence: ++sequence });
      if (started) claim = sequence;
      if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
      void pump();
    },
    retry() { if (queue.length) void pump(); },
  };
}

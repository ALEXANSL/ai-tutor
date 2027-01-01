export type Mouth = "rest" | "wide" | "open" | "round" | "closed" | "narrow" | "teeth";

// Visual approximation between browser speech events, not a phoneme alignment.
export function mouthAt(letter: string): Mouth {
  if (!letter || !/[\p{L}\p{N}]/u.test(letter)) return "rest";
  if (/[мбпmbp]/iu.test(letter)) return "closed";
  if (/[оуюou]/iu.test(letter)) return "round";
  if (/[аяеєae]/iu.test(letter)) return "open";
  if (/[іїиiy]/iu.test(letter)) return "wide";
  if (/[фвfv]/iu.test(letter)) return "teeth";
  return "narrow";
}

/** Estimated viseme groups, not an alignment with an audio waveform.
 * Keep a vowel for its nucleus, group consonant runs, and keep lip closures
 * distinct. New audio boundary events supersede this estimate. */
export function speechBeat(text: string, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= text.length) return null;
  const first = text.charAt(index);
  const mouth = mouthAt(first);
  let end = index + 1;
  while (end < text.length && end - index < 4 && mouthAt(text.charAt(end)) === mouth) end++;
  const count = end - index;
  const pause = /[.,!?…:;]/.test(text.slice(index, end));
  const vowel = mouth === "open" || mouth === "round" || mouth === "wide";
  const duration = pause ? 175 : mouth === "rest" ? 65 :
    vowel ? 120 + (count - 1) * 45 : 85 + (count - 1) * 45;
  return { mouth, end, duration };
}

/** Only the face subscribes. A new boundary replaces the estimated timing. */
export function createMotion() {
  const listeners = new Set<() => void>();
  let current: Mouth = "rest";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paint = (next: Mouth) => {
    if (next === current) return;
    current = next;
    listeners.forEach(listener => listener());
  };
  const reset = () => {
    clearTimeout(timer);
    timer = undefined;
    paint("rest");
  };
  function follow(text: string, index: number) {
    clearTimeout(timer);
    let cursor = index;
    const step = () => {
      const beat = speechBeat(text, cursor);
      if (!beat) { reset(); return; }
      cursor = beat.end;
      paint(beat.mouth);
      timer = setTimeout(step, beat.duration);
    };
    step();
  }
  return {
    follow, reset,
    read: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
export type SpeechMotion = ReturnType<typeof createMotion>;

/** Bind to actual utterance playback, never to time spent queued in speak(). */
export function trackSpeech(motion: SpeechMotion, speaking: (active: boolean) => void, drained?: () => void) {
  let disposed = false;
  let active: SpeechSynthesisUtterance | null = null;
  function rest() {
    motion.reset();
    speaking(false);
  }
  function bind(u: SpeechSynthesisUtterance, last = false) {
    let paused = false;
    let finished = false;
    const begin = (index: number) => {
      if (disposed || finished) return;
      active = u;
      paused = false;
      speaking(true);
      motion.follow(u.text, index);
    };
    u.onstart = () => begin(0);
    u.onboundary = event => {
      if (!disposed && !finished && !paused && active === u) motion.follow(u.text, event.charIndex);
    };
    u.onpause = () => {
      if (disposed || active !== u) return;
      paused = true;
      rest();
    };
    u.onresume = e => { if (active === u && paused) begin(e.charIndex); };
    u.onerror = u.onend = () => {
      if (disposed || finished) return;
      finished = true;
      if (active === u) {
        active = null;
        if (!last) motion.reset();
      }
      if (last && !active) {
        rest();
        disposed = true;
        drained?.();
      }
    };
  }
  return {
    bind,
    dispose() {
      if (disposed) return;
      disposed = true;
      active = null;
      rest();
    },
  };
}


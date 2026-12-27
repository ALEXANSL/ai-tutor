export type Mouth = "rest" | "wide" | "open" | "round";

// Visual approximation between browser speech events, not a phoneme alignment.
export function mouthAt(letter: string): Mouth {
  if (!letter || /[мбпmbp\s.,!?…:;—-]/iu.test(letter)) return "rest";
  if (/[оуюou]/iu.test(letter)) return "round";
  if (/[аяеєae]/iu.test(letter)) return "open";
  return "wide";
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
      if (cursor < 0 || cursor >= text.length) { reset(); return; }
      const letter = text.charAt(cursor++);
      paint(mouthAt(letter));
      timer = setTimeout(step, /[.,!?…:;]/.test(letter) ? 145 : 78);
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

export type Gate = { paused: boolean; draft: string | null };
export const initialGate: Gate = { paused: false, draft: null };

// Commands occupy an entire recognition result. Never treat a quoted word inside a task as a control.
export function voiceGate(
  state: Gate,
  words: string,
  name = "",
): Gate | "text" | "close" | { send: string } {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[.,!?…:;—–-]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  let cmd = normalize(words);
  const who = [normalize(name), "міа", "мія", "джарвіс", "джарвісе"].find(
    (n) => n && cmd.startsWith(n + " "),
  );
  if (who) cmd = cmd.slice(who.length + 1);
  if (
    /^(?:закрий (?:вікно|джарвіс|джарвіса|чат)|заверш(?:и|ити) розмову)$/.test(
      cmd,
    )
  )
    return "close";
  if (
    /^(?:стоп|перейди (?:в|у) текст|заверш(?:и|ити) голосов(?:ий чат|у розмову)|вимкни мікрофон)$/.test(
      cmd,
    )
  )
    return "text";
  if (state.paused)
    return /^(?:продовжуй|продовжити|продовжи|віднови розмову)$/.test(cmd)
      ? { ...state, paused: false }
      : state;
  if (/^(?:пауза|помовч|постав на паузу)$/.test(cmd))
    return { ...state, paused: true };
  if (
    /^(?:дослухай до кінця|не опрацьовуй без моєї команди|почати диктування)$/.test(
      cmd,
    )
  )
    return { paused: false, draft: state.draft ?? "" };
  if (state.draft === null) return { send: words };
  if (who && /^(?:оброби|відправ|надішли завдання)$/.test(cmd))
    return state.draft ? { send: state.draft } : state;
  if (who && cmd === "скасуй диктування") return initialGate;
  return {
    ...state,
    draft: [state.draft, words.trim()].filter(Boolean).join(" "),
  };
}

/** A successful dictated submission must not be restored when the dialog reopens. */
export function acceptVoiceDraft(submitting: { current: string }, recovery?: { current: string }) {
  if (submitting.current && recovery) recovery.current = "";
  submitting.current = "";
}

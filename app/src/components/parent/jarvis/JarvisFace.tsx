import { AssistantName } from "./Name";

export type JarvisMood = "idle" | "listening" | "thinking" | "speaking";
const LABEL: Record<JarvisMood, string> = { idle: "на зв’язку", listening: "слухає", thinking: "думає", speaking: "говорить" };

/** Eyes and mouth differ in every mood, so it reads without motion too. */
const EYES: Record<JarvisMood, { ry: number; dx: number; dy: number }> = {
  idle: { ry: 5, dx: 0, dy: 0 }, listening: { ry: 6.5, dx: 0, dy: -1 }, thinking: { ry: 4, dx: 3, dy: -3.5 }, speaking: { ry: 5, dx: 0, dy: -1.5 },
};
const MOUTH: Record<Exclude<JarvisMood, "speaking">, string> = { idle: "M26 41q6 5 12 0", listening: "M28 42q4 2.5 8 0", thinking: "M29 42h6" };

/** Jarvis himself: drawn by code, so he is free and works offline. Moves only by CSS (globals.css, .jarvis-*). */
export function JarvisAvatar({ mood, className = "size-12" }: { mood: JarvisMood; className?: string }) {
  const { ry, dx, dy } = EYES[mood];
  return (
    <svg aria-hidden viewBox="0 0 64 64" data-mood={mood} className={`jarvis flex-none ${className}`}>
      <g className="jarvis-head">
        <path d="M32 11V6" stroke="#7fb2ff" strokeWidth="2.5" strokeLinecap="round" />
        <circle className="jarvis-light" cx="32" cy="5" r="3" fill={mood === "listening" ? "#ff8a65" : "#5ce1c6"} />
        <rect x="4" y="26" width="8" height="15" rx="4" fill="#2f6fed" /><rect x="52" y="26" width="8" height="15" rx="4" fill="#2f6fed" />
        <rect x="8" y="11" width="48" height="46" rx="19" fill="#2f6fed" />
        <rect x="13" y="17" width="38" height="33" rx="14" fill="#111c3a" />
        <g transform={`translate(${dx} ${dy})`} fill="#8fe9ff">
          <g className="jarvis-eyes"><ellipse cx="24" cy="31" rx="3.8" ry={ry} /><ellipse cx="40" cy="31" rx="3.8" ry={ry} /></g>
        </g>
        {mood === "speaking"
          ? <ellipse className="jarvis-mouth" cx="32" cy="42" rx="5" ry="3.6" fill="#8fe9ff" />
          : <path d={MOUTH[mood]} fill="none" stroke="#8fe9ff" strokeWidth="2.4" strokeLinecap="round" />}
      </g>
    </svg>
  );
}

export function JarvisFace({ mood }: { mood: JarvisMood }) {
  return (
    <span className="flex items-center gap-2.5">
      <JarvisAvatar mood={mood} />
      <span className="leading-tight"><b className="block text-[15px]"><AssistantName /></b><span role="status" className="text-[13px] text-p-muted">{LABEL[mood]}</span></span>
    </span>
  );
}

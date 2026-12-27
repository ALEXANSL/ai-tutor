import "./portrait.css";
import { AssistantName } from "./Name";

export type JarvisMood = "idle" | "listening" | "thinking" | "speaking";
const LABEL: Record<JarvisMood, string> = { idle: "на зв’язку", listening: "слухає", thinking: "думає", speaking: "говорить" };

/** Decorative local image. No load callback or decoding step in the voice path. */
export function JarvisAvatar({ mood, className = "size-12" }: { mood: JarvisMood; className?: string }) {
  return (
    <span aria-hidden="true" data-mood={mood} className={`ava-portrait flex-none ${className}`}>
      <span className="ava-signal" />
    </span>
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

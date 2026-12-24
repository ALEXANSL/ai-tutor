export type JarvisMood = "idle" | "listening" | "thinking" | "speaking";
const LABEL: Record<JarvisMood, string> = { idle: "на зв’язку", listening: "слухає", thinking: "думає", speaking: "говорить" };
const LOOK: Record<JarvisMood, string> = {
  idle: "", listening: "ring-4 ring-p-danger/40", thinking: "motion-safe:animate-pulse", speaking: "ring-4 ring-p-success/40 motion-safe:animate-pulse",
};

/** Where the avatar will live: it only needs the mood. For now, a plain mark. */
export function JarvisFace({ mood }: { mood: JarvisMood }) {
  return (
    <span className="flex items-center gap-2.5">
      <span aria-hidden className={`flex size-11 flex-none items-center justify-center rounded-full bg-p-primary text-[17px] font-bold text-white ${LOOK[mood]}`}>Д</span>
      <span className="leading-tight"><b className="block text-[15px]">Джарвіс</b><span role="status" className="text-[13px] text-p-muted">{LABEL[mood]}</span></span>
    </span>
  );
}

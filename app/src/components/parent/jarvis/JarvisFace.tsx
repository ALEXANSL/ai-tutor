"use client";

import { useState, useSyncExternalStore } from "react";
import type { SpeechMotion, Mouth } from "./speechMotion";
import { PortraitMotion } from "./PortraitMotion";
import "./portrait.css";
import { AssistantName } from "./Name";

export type JarvisMood = "idle" | "listening" | "thinking" | "speaking";
const LABEL: Record<JarvisMood, string> = { idle: "на зв’язку", listening: "слухає", thinking: "думає", speaking: "говорить" };

const rest = (): Mouth => "rest";
const noop = () => () => {};

/** The base portrait stays visible if local animation is unavailable. */
export function JarvisAvatar({ mood, className = "size-12", motion, greet, smile }: {
  mood: JarvisMood; className?: string; greet?: boolean; smile?: number; motion?: SpeechMotion;
}) {
  const mouth = useSyncExternalStore(motion?.subscribe ?? noop, motion?.read ?? rest, rest);
  return (
    <span aria-hidden="true" data-mood={mood} data-mouth={mood === "speaking" ? mouth : "rest"}
      className={`ava-portrait flex-none ${className}`}>
      {(motion || greet || smile || mood !== "idle") ? <PortraitMotion mood={mood}
        mouth={mood === "speaking" ? mouth : "rest"} greet={greet} smile={smile} /> : null}
      <span className="ava-signal" />
    </span>
  );
}

export function JarvisFace({ mood, motion }: { mood: JarvisMood; motion?: SpeechMotion }) {
  const [large, setLarge] = useState(false);
  return (
    <span className={`flex min-w-0 items-center gap-2.5 ${large ? "flex-col" : ""}`}>
      <button type="button" aria-pressed={large} aria-label="Великий портрет"
        className="flex max-w-full shrink-0 rounded-full" onClick={() => setLarge(value => !value)}>
        <JarvisAvatar mood={mood} motion={motion} className={large ? "aspect-square w-[min(36vw,22dvh,11rem)] max-w-full" : "size-12"} />
      </button>
      <span className="min-w-0 max-w-full leading-tight"><b className="block text-[15px]"><AssistantName /></b><span role="status" className="text-[13px] text-p-muted">{LABEL[mood]}</span></span>
    </span>
  );
}


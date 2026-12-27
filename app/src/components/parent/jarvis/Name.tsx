"use client";

import { createContext, useContext } from "react";
import { DEFAULT_NAME } from "@/lib/jarvis-name";

export const NameContext = createContext<string | null | undefined>(null);

export function NameProvider({ name, children }: { name: string | null | undefined; children: React.ReactNode }) {
  return <NameContext.Provider value={name}>{children}</NameContext.Provider>;
}

export function useJarvisName() {
  return useContext(NameContext) ?? DEFAULT_NAME;
}

export function AssistantName({ fallback = DEFAULT_NAME }: { fallback?: string }) {
  return <span className="break-words [overflow-wrap:anywhere]">{useContext(NameContext) ?? fallback}</span>;
}

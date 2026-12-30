"use client";

import { createContext, useContext } from "react";

const Availability = createContext(false);

export function MiaWebProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <Availability.Provider value={enabled}>{children}</Availability.Provider>;
}

export function useMiaWebEnabled() {
  return useContext(Availability);
}

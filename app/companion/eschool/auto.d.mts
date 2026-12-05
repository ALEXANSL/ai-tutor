export function syncRange(now: Date): { start: string; end: string };
export function syncDue(now: number, lastOk: number, lastTry: number, reason: "alarm" | "diary" | "paired"): boolean;

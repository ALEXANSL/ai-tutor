import type { BrainstormState } from "@/lib/brainstorm";

export const STATE_LABEL: Record<BrainstormState, string> = {
  running: "Йде обговорення",
  paused: "Пауза: чекає на твою відповідь",
  consensus: "Згоди досягнуто",
  finished: "Завершено",
  stopped: "Зупинено",
};

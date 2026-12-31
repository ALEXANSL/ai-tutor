import { handleCallback } from "@vercel/queue";
import { z } from "zod";
import { consumeDeck, MAX_REDELIVERY_SECONDS, WaitForDeck } from "@/server/decks/kick";

export const maxDuration = 300;
const message = z.object({ familyId: z.string().uuid(), id: z.string().uuid(), jobId: z.string().uuid() });
const consume = handleCallback(async raw => {
  await consumeDeck(message.parse(raw));
}, {
  visibilityTimeoutSeconds: 300,
  // A database that does not answer is asked less and less often, not every 30 seconds.
  retry: (error, metadata) => ({ afterSeconds: Math.min(MAX_REDELIVERY_SECONDS, error instanceof WaitForDeck ? error.seconds : 30 * 2 ** Math.min(5, Math.max(0, metadata.deliveryCount - 1))) }),
});

export function POST(request: Request) {
  return consume(request);
}

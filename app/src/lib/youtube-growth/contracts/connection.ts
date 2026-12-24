import { z } from "zod";
import { kindSchema } from "./report";

/** What the parent sees about the analytics key of one channel. Never the key itself. */
export const connectionStateSchema = z.enum([
  "off", // the center is switched off
  "no_channel", // the channel itself is not connected for publishing, so there is nothing to check against
  "not_connected",
  "connected",
  "needs_auth", // Google no longer accepts the key
  "wrong_channel", // the publishing channel was changed after analytics was connected
]);
export type ConnectionState = z.infer<typeof connectionStateSchema>;

export const connectionViewSchema = z.strictObject({
  kind: kindSchema, state: connectionStateSchema,
  channelTitle: z.string().nullable(), verifiedAt: z.iso.datetime().nullable(),
  /** New with every connection. A change made against an older one is refused. */
  version: z.uuid().nullable(),
  /** Only the parent's own Google session may connect, switch off or revoke. */
  canManage: z.boolean(),
}).refine(c => !(c.state === "connected" && c.version === null), "a connection needs a version");
export type ConnectionView = z.infer<typeof connectionViewSchema>;

/** `off` erases only the analytics key. `revoke` takes away everything Google allows this app, so it is confirmed on its own. */
export const disconnectInput = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("off"), version: z.uuid() }),
  z.strictObject({ mode: z.literal("revoke"), version: z.uuid(), confirmed: z.literal(true) }),
]);
export type DisconnectInput = z.infer<typeof disconnectInput>;

export const disconnectReceiptSchema = z.strictObject({
  kind: kindSchema, mode: z.enum(["off", "revoke"]), erasedAt: z.iso.datetime(),
  /** False when Google had already dropped the key, or it could not be read to be revoked. */
  revokedAtGoogle: z.boolean(),
});
export type DisconnectReceipt = z.infer<typeof disconnectReceiptSchema>;

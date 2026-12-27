export const DEFAULT_NAME = "Джарвіс";
export const NAME_LIMIT = 32;

/** A display label only. Never part of model instructions, permissions or routing. */
export function displayName(input: unknown): string | null {
  if (typeof input !== "string" || /[\p{Cc}\p{Cf}]/u.test(input)) return null;
  const value = input.normalize("NFC").trim().replace(/ +/g, " ");
  if (!value || value.length > NAME_LIMIT) return null;
  return /^\p{L}[\p{L}\p{M}\p{Nd} ’'ʼ-]*$/u.test(value) ? value : null;
}

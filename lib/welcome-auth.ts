import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWelcomeSignature(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string | undefined,
  now = Date.now(),
) {
  if (!secret || !timestamp || !signature || !/^\d{10,13}$/.test(timestamp) ||
      !/^[a-f\d]{64}$/i.test(signature)) return false;
  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || Math.abs(now - timestampMs) > 5 * 60 * 1000) return false;
  const expected = createHmac("sha256", secret)
    .update(`collected-welcome-v1\n${timestamp}\n${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

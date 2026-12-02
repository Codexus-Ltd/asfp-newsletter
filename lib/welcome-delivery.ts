import { randomUUID } from "node:crypto";
import {
  buildCollectedWelcome, COLLECTED_COMPANY_ID, COLLECTED_COMPANY_SLUG,
  COLLECTED_WELCOME_SENDER, type WelcomeCompany, type WelcomeEmailPayload,
  type WelcomeSubscriber,
} from "./welcome-email";

export type WelcomeStatus = "pending" | "processing" | "sent" | "failed" | "review" | "suppressed";

export type WelcomeRecord = {
  id: string;
  company_id: string;
  subscriber_id: number;
  status: WelcomeStatus;
  version: number;
  attempts: number;
  created_at: string;
  updated_at: string;
  first_attempt_at: string | null;
  last_attempt_at: string | null;
  lease_until: string | null;
  claim_token: string | null;
  sent_at: string | null;
  provider_message_id: string | null;
  last_error: string | null;
  payload: WelcomeEmailPayload | null;
};

export type WelcomeStore = {
  get: (companyId: string, subscriberId: number) => Promise<WelcomeRecord | null>;
  subscriber: (companyId: string, subscriberId: number) => Promise<WelcomeSubscriber | null>;
  company: (companyId: string) => Promise<WelcomeCompany | null>;
  compareAndSet: (record: WelcomeRecord, patch: Partial<WelcomeRecord>) => Promise<boolean>;
  finish: (record: WelcomeRecord, claimToken: string, patch: Partial<WelcomeRecord>) => Promise<boolean>;
};

export type WelcomeMailer = (payload: WelcomeEmailPayload, idempotencyKey: string) => Promise<{
  id?: string;
  error?: string;
}>;

export type WelcomeResult = {
  status: WelcomeStatus | "not_queued" | "not_ready";
  message?: string;
  resendId?: string;
};

// Resend retains its idempotency keys for 24 hours. Stop earlier so an ambiguous
// old attempt cannot silently become a second welcome after the provider expires it.
export const WELCOME_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
export const WELCOME_LEASE_MS = 2 * 60 * 1000;

export function canRetryWelcome(record: Pick<WelcomeRecord, "status" | "first_attempt_at" | "lease_until">, now = Date.now()) {
  if (!["pending", "failed", "processing"].includes(record.status)) return false;
  if (record.lease_until && Date.parse(record.lease_until) > now) return false;
  return !record.first_attempt_at || now - Date.parse(record.first_attempt_at) < WELCOME_RETRY_WINDOW_MS;
}

/** Sends only a durable, previously queued signup. It never creates subscriber rows. */
export async function deliverWelcome({
  companyId,
  subscriberId,
  store,
  send,
  newsletterBaseUrl,
  now = Date.now(),
}: {
  companyId: string;
  subscriberId: number;
  store: WelcomeStore;
  send: WelcomeMailer;
  newsletterBaseUrl: string;
  now?: number;
}): Promise<WelcomeResult> {
  if (companyId !== COLLECTED_COMPANY_ID) throw new Error("Welcome delivery is not enabled for this company.");
  const record = await store.get(companyId, subscriberId);
  if (!record) return { status: "not_queued" };
  if (record.status === "sent") return { status: "sent", resendId: record.provider_message_id || undefined };
  if (record.status === "review" || record.status === "suppressed") return { status: record.status };
  if (record.status === "processing" && record.lease_until && Date.parse(record.lease_until) > now) {
    return { status: "processing" };
  }

  const [subscriber, company] = await Promise.all([
    store.subscriber(companyId, subscriberId), store.company(companyId),
  ]);
  const updatedAt = new Date(now).toISOString();
  if (!subscriber || subscriber.company_id !== companyId || subscriber.active !== true || !subscriber.unsubscribe_token) {
    await store.compareAndSet(record, {
      status: "suppressed", version: record.version + 1, updated_at: updatedAt,
      last_error: "The subscriber is inactive or no longer eligible for a welcome email.",
      lease_until: null, claim_token: null,
    });
    return { status: "suppressed" };
  }
  if (!company?.active || company.slug !== COLLECTED_COMPANY_SLUG ||
      company.sender_email?.toLowerCase() !== COLLECTED_WELCOME_SENDER) {
    return { status: "not_ready", message: "The Collected Co. sending address is not enabled yet." };
  }
  if (record.first_attempt_at && now - Date.parse(record.first_attempt_at) >= WELCOME_RETRY_WINDOW_MS) {
    await store.compareAndSet(record, {
      status: "review", version: record.version + 1, updated_at: updatedAt,
      last_error: "The safe retry window has ended. Check the original attempt in Resend before any further send.",
      lease_until: null, claim_token: null,
    });
    return { status: "review" };
  }

  const payload = record.payload || buildCollectedWelcome(subscriber, company, newsletterBaseUrl);
  if (payload.to !== subscriber.email || payload.from !== `Collected Co. <${COLLECTED_WELCOME_SENDER}>`) {
    await store.compareAndSet(record, {
      status: "review", version: record.version + 1, updated_at: updatedAt,
      last_error: "The original recipient or sender has changed. Review this welcome before sending.",
      lease_until: null, claim_token: null,
    });
    return { status: "review" };
  }

  const claimToken = randomUUID();
  const claimed = await store.compareAndSet(record, {
    status: "processing", version: record.version + 1, claim_token: claimToken,
    attempts: record.attempts + 1, updated_at: updatedAt, last_attempt_at: updatedAt,
    first_attempt_at: record.first_attempt_at || updatedAt,
    lease_until: new Date(now + WELCOME_LEASE_MS).toISOString(), payload, last_error: null,
  });
  if (!claimed) return { status: "processing" };

  let result: Awaited<ReturnType<WelcomeMailer>>;
  try {
    result = await send(payload, `collected-welcome/${record.id}`);
  } catch {
    result = { error: "The email provider did not return a confirmed result. A safe retry is available." };
  }
  const sent = Boolean(result.id);
  const saved = await store.finish(record, claimToken, {
    status: sent ? "sent" : "failed", lease_until: null, claim_token: null,
    sent_at: sent ? new Date(now).toISOString() : null,
    provider_message_id: result.id || null,
    last_error: sent ? null : (result.error || "The email provider did not confirm acceptance.").slice(0,400),
    updated_at: new Date(now).toISOString(),
  });
  // A missing status write leaves the frozen payload and lease in place, so the
  // next attempt can reconcile using the same provider idempotency key.
  if (!saved) return { status: "processing", message: "The delivery result is awaiting confirmation." };
  return sent ? { status: "sent", resendId: result.id } : { status: "failed", message: result.error };
}

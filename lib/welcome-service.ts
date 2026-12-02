import { supabase } from "@/lib/supabase";
import { deliverWelcome, type WelcomeRecord, type WelcomeStore } from "./welcome-delivery";
import { serializeWelcomePayload, type WelcomeCompany, type WelcomeEmailPayload, type WelcomeSubscriber } from "./welcome-email";

const table = "newsletter_welcome_deliveries";

const store: WelcomeStore = {
  async get(companyId, subscriberId) {
    const { data, error } = await supabase.from(table).select("*")
      .eq("company_id", companyId).eq("subscriber_id", subscriberId).maybeSingle();
    if (error) throw new Error("Welcome delivery records could not be loaded.");
    return data as WelcomeRecord | null;
  },
  async subscriber(companyId, subscriberId) {
    const { data, error } = await supabase.from("subscribers")
      .select("id,company_id,name,email,active,unsubscribe_token")
      .eq("company_id", companyId).eq("id", subscriberId).maybeSingle();
    if (error) throw new Error("The welcome subscriber could not be loaded.");
    return data as WelcomeSubscriber | null;
  },
  async company(companyId) {
    const { data, error } = await supabase.from("companies")
      .select("id,slug,name,active,sender_email,reply_to_email,logo_url,website_url,company_address,footer_show_address,primary_colour,secondary_colour")
      .eq("id", companyId).maybeSingle();
    if (error) throw new Error("The welcome company could not be loaded.");
    return data as WelcomeCompany | null;
  },
  async compareAndSet(record, patch) {
    const { data, error } = await supabase.from(table).update(patch)
      .eq("id", record.id).eq("company_id", record.company_id)
      .eq("subscriber_id", record.subscriber_id).eq("version", record.version)
      .select("id").maybeSingle();
    if (error) throw new Error("The welcome delivery could not be reserved.");
    return Boolean(data);
  },
  async finish(record, claimToken, patch) {
    const { data, error } = await supabase.from(table).update(patch)
      .eq("id", record.id).eq("company_id", record.company_id)
      .eq("subscriber_id", record.subscriber_id).eq("claim_token", claimToken)
      .select("id").maybeSingle();
    return !error && Boolean(data);
  },
};

async function send(payload: WelcomeEmailPayload, idempotencyKey: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json", "Idempotency-Key": idempotencyKey,
    },
    body: serializeWelcomePayload(payload),
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json();
  if (!response.ok || typeof result.id !== "string") {
    return { error: `Resend did not accept the email (${response.status}${typeof result.name === "string" ? `: ${result.name.replace(/[^a-z_]/gi, "").slice(0,60)}` : ""}).` };
  }
  return { id: result.id as string };
}

export async function sendQueuedWelcome(companyId: string, subscriberId: number) {
  if (!process.env.RESEND_API_KEY) {
    return { status: "not_ready" as const, message: "The email provider is not configured." };
  }
  return deliverWelcome({
    companyId, subscriberId, store, send,
    newsletterBaseUrl: process.env.WEBSITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://codexus-newsletter.vercel.app",
  });
}

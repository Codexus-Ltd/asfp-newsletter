import { requireCompanyAccess } from "@/lib/tenant-auth";
import { supabase } from "@/lib/supabase";
import { canRetryWelcome, WELCOME_RETRY_WINDOW_MS, type WelcomeRecord } from "@/lib/welcome-delivery";
import { buildCollectedWelcome, COLLECTED_COMPANY_ID, COLLECTED_WELCOME_SENDER, type WelcomeCompany } from "@/lib/welcome-email";
import { sendQueuedWelcome } from "@/lib/welcome-service";

export const runtime = "nodejs";
export const maxDuration = 30;
const headers = { "Cache-Control": "no-store" };

async function requireWelcomeAdmin(slug: string) {
  const tenant = await requireCompanyAccess(slug);
  if (tenant.company.id !== COLLECTED_COMPANY_ID ||
      (!tenant.platformAdmin && tenant.role !== "company_admin")) {
    throw new Error("Company administrator access is required.");
  }
  return tenant;
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Welcome email records could not be loaded.";
  return Response.json({ error: message }, {
    status: message === "Authentication required." ? 401 : /access|company must|Company administrator/i.test(message) ? 403 : 500,
    headers,
  });
}

export async function GET(request: Request) {
  try {
    const tenant = await requireWelcomeAdmin(new URL(request.url).searchParams.get("companySlug") || "");
    const [{ data: rows, error }, { data: company, error: companyError }] = await Promise.all([
      supabase.from("newsletter_welcome_deliveries")
        .select("id,subscriber_id,status,attempts,first_attempt_at,last_attempt_at,lease_until,sent_at,last_error,created_at,provider_message_id,subscriber:subscribers(name,email,active)")
        .eq("company_id", tenant.company.id).order("created_at", { ascending: false }).limit(100),
      supabase.from("companies")
        .select("id,slug,name,active,sender_email,reply_to_email,logo_url,website_url,company_address,footer_show_address,primary_colour,secondary_colour")
        .eq("id", tenant.company.id).single(),
    ]);
    if (error || companyError) throw new Error("Welcome email records could not be loaded.");
    const preview = buildCollectedWelcome({
      id: 0, company_id: tenant.company.id, name: "there", email: "preview@example.invalid",
      active: true, unsubscribe_token: "preview-only",
    }, company as WelcomeCompany, process.env.WEBSITE_URL || "https://codexus-newsletter.vercel.app");
    return Response.json({
      rows: (rows || []).map((row) => {
        const needsReview = ["failed", "processing"].includes(row.status) && row.first_attempt_at &&
          Date.now() - Date.parse(row.first_attempt_at) >= WELCOME_RETRY_WINDOW_MS;
        return { ...row,
          status: needsReview ? "review" : row.status,
          last_error: needsReview ? "The safe retry window has ended. Check the original attempt in Resend before any further send." : row.last_error,
          canRetry: canRetryWelcome(row as unknown as WelcomeRecord),
        };
      }),
      configured: Boolean(process.env.RESEND_API_KEY && company.sender_email?.toLowerCase() === COLLECTED_WELCOME_SENDER),
      sender: COLLECTED_WELCOME_SENDER,
      replyTo: company.reply_to_email || "chantalcollected@gmail.com",
      previewHtml: preview.html,
      subject: preview.subject,
    }, { headers });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      return Response.json({ error: "Use the welcome email administration page." }, { status: 403, headers });
    }
    const body = await request.json();
    const tenant = await requireWelcomeAdmin(String(body.companySlug || ""));
    const subscriberId = Number(body.subscriberId);
    if (!Number.isSafeInteger(subscriberId) || subscriberId <= 0) {
      return Response.json({ error: "A valid welcome record is required." }, { status: 400, headers });
    }
    const result = await sendQueuedWelcome(tenant.company.id, subscriberId);
    return Response.json(result, { status: result.status === "failed" || result.status === "not_ready" ? 503 : 200, headers });
  } catch (error) { return errorResponse(error); }
}

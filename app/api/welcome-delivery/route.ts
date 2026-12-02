import { verifyWelcomeSignature } from "@/lib/welcome-auth";
import { COLLECTED_COMPANY_ID } from "@/lib/welcome-email";
import { sendQueuedWelcome } from "@/lib/welcome-service";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (Number(request.headers.get("content-length")) > 2048) {
    return Response.json({ error: "Request too large." }, { status: 413, headers });
  }
  const raw = await request.text();
  if (raw.length > 2048) return Response.json({ error: "Request too large." }, { status: 413, headers });
  if (!verifyWelcomeSignature(raw, request.headers.get("x-welcome-timestamp"),
    request.headers.get("x-welcome-signature"), process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return Response.json({ error: "Authentication required." }, { status: 401, headers });
  }
  let body;
  try { body = JSON.parse(raw); } catch {
    return Response.json({ error: "Invalid request." }, { status: 400, headers });
  }
  const subscriberId = Number(body.subscriberId);
  if (body.companyId !== COLLECTED_COMPANY_ID || !Number.isSafeInteger(subscriberId) || subscriberId <= 0) {
    return Response.json({ error: "Invalid welcome request." }, { status: 400, headers });
  }
  try {
    const result = await sendQueuedWelcome(COLLECTED_COMPANY_ID, subscriberId);
    return Response.json(result, { status: result.status === "failed" || result.status === "not_ready" ? 503 : 200, headers });
  } catch {
    return Response.json({ error: "Welcome delivery is pending. Subscription remains saved." }, { status: 503, headers });
  }
}

import { buildRecovery } from "@/lib/campaign-recovery";
import { requireAsfpAdmin, legacyApiError } from "@/lib/legacy-access";

export async function GET() {
  try {
    const tenant = await requireAsfpAdmin();
    const recovery = await buildRecovery(tenant.company.id);
    return Response.json({ success: true, subscribers: recovery.subscribers }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return legacyApiError(error);
  }
}

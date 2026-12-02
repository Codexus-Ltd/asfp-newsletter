import { requireCompanyAccess } from "@/lib/tenant-auth";

// The old recovery CSV and email template belong exclusively to ASFP.
export async function requireAsfpAdmin() {
  const tenant = await requireCompanyAccess("asfp");
  if (!tenant.platformAdmin && tenant.role !== "company_admin") {
    throw new Error("Administrator access is required.");
  }
  return tenant;
}

export function legacyApiError(error: unknown) {
  const message = error instanceof Error ? error.message : "Unable to complete the request.";
  const status = message === "Authentication required." ? 401
    : /access|required|Company could not be found/i.test(message) ? 403 : 500;
  return Response.json({ success: false, error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

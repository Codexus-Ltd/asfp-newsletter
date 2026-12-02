import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireCompanyAccess } from "@/lib/tenant-auth";
import { legacyApiError } from "@/lib/legacy-access";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ issueId: string }> }
) {
  try {
    const tenant = await requireCompanyAccess(new URL(request.url).searchParams.get("company") || "asfp");
    const { issueId } = await params;

    const { data, error } = await supabase
      .from("articles")
      .select("*")
      .eq("issue_id", Number(issueId))
      .eq("company_id", tenant.company.id)
      .order("id", { ascending: true });

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
        },
        {
          status: 500,
        }
      );
    }

    return NextResponse.json(data ?? []);

  } catch (error) {
    return legacyApiError(error);
  }
}

import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireCompanyAccess } from "@/lib/tenant-auth";
import { legacyApiError } from "@/lib/legacy-access";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const tenant = await requireCompanyAccess(new URL(request.url).searchParams.get("company") || "asfp");
    const { id } = await params;

    const { data, error } = await supabase
      .from("issues")
      .select("*")
      .eq("id", Number(id))
      .eq("company_id", tenant.company.id)
      .single();

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
        },
        {
          status: 404,
        }
      );
    }

    return NextResponse.json(data);

  } catch (error) {
    return legacyApiError(error);
  }
}

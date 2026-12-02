import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireCompanyAccess } from "@/lib/tenant-auth";
import { requireArticleEditor } from "@/lib/article-editor-auth";
import { legacyApiError } from "@/lib/legacy-access";

export async function GET(request: Request) {
  try {
    const tenant = await requireCompanyAccess(new URL(request.url).searchParams.get("company") || "asfp");
    const { data, error } = await supabase.from("sponsors").select("id,name,website,logo")
      .eq("company_id", tenant.company.id).order("name", { ascending: true });
    if (error) throw error;
    return NextResponse.json(data ?? [], { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return legacyApiError(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const tenant = await requireArticleEditor(String(body.companySlug || "asfp"));
    const name = String(body.name ?? "").trim();
    const website = String(body.website ?? "").trim();
    const logo = String(body.logo ?? "").trim();
    if (!name || name.length > 200 || website.length > 2048 || logo.length > 2048) {
      return NextResponse.json({ success: false, error: "A sponsor name and valid details are required." }, { status: 400 });
    }
    const { data, error } = await supabase.from("sponsors")
      .insert({ company_id: tenant.company.id, name, website, logo }).select("id").single();
    if (error) throw error;
    return NextResponse.json({ success: true, id: data.id });
  } catch (error) { return legacyApiError(error); }
}

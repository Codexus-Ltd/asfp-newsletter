import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const token = String(body.token ?? "").trim();
    const name = String(body.name ?? "").trim();
    const company = String(body.company ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!token || token.length > 200 || !name || name.length > 100 || company.length > 200 || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
      return NextResponse.json({ success: false, error: "A valid subscription link, name and email are required." }, { status: 400 });
    }
    const { data: subscriber, error: findError } = await supabase.from("subscribers")
      .select("id,company_id").eq("unsubscribe_token", token).maybeSingle();
    if (findError) throw findError;
    if (!subscriber) return NextResponse.json({ success: false, error: "This subscription link is invalid." }, { status: 404 });
    const { error } = await supabase.from("subscribers").update({ name, company, email })
      .eq("id", subscriber.id).eq("company_id", subscriber.company_id).eq("unsubscribe_token", token);
    if (error?.code === "23505") return NextResponse.json({ success: false, error: "That email is already registered for this company." }, { status: 409 });
    if (error) throw error;
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to save your details. Please try again." }, { status: 500 });
  }
}

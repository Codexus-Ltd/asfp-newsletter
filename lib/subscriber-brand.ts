import { supabase } from "@/lib/supabase";
import { applyWebsiteBrand } from "@/lib/website-brand.mjs";

export async function getSubscriberBrand(companyId: string) {
  const { data: company, error } = await supabase
    .from("companies")
    .select("id,name,slug,logo_url,primary_colour,secondary_colour,website_url,reply_to_email")
    .eq("id", companyId)
    .maybeSingle();

  if (error) throw new Error("Unable to load subscription details.");
  if (company) await applyWebsiteBrand(company);

  const asfp = company?.slug === "asfp";
  const collected = company?.slug === "collected-comforts";
  const colour = (value: unknown, fallback: string) =>
    /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : fallback;
  const safeUrl = (value: unknown) => {
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  };

  return {
    name: company?.name || "CODEXUS Mail",
    slug: company?.slug || "",
    asfp,
    collected,
    primary: colour(company?.primary_colour, asfp ? "#1E2D5A" : "#403f36"),
    accent: colour(company?.secondary_colour, asfp ? "#F52B3A" : "#6d745a"),
    background: collected ? "#faf9f6" : "#f1f5f9",
    logo: safeUrl(company?.logo_url) || (asfp ? "/AustraliaNewZealand-02.png" : null),
    website: safeUrl(company?.website_url),
    replyTo: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(company?.reply_to_email || "")
      ? company?.reply_to_email as string : null,
  };
}

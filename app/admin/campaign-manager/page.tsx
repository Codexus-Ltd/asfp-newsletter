import { redirect } from "next/navigation";

// Keep old bookmarks on the supported company-scoped campaign screen.
export default async function CampaignManagerPage({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const { company } = await searchParams;
  redirect(`/admin/email?company=${encodeURIComponent(company || "asfp")}`);
}

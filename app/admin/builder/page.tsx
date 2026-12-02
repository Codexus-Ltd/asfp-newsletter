import { redirect } from "next/navigation";

// Retain old bookmarks while using the builder that checks company membership.
export default async function BuilderPage({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const { company } = await searchParams;
  redirect(company ? `/admin/articles?company=${encodeURIComponent(company)}` : "/admin/articles");
}

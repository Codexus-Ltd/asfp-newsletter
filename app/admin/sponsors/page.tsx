import AdminSidebar from "@/components/AdminSidebar";
import SponsorsManager from "@/components/SponsorsManager";
import { requireCompanyAccess } from "@/lib/tenant-auth";
import { redirect } from "next/navigation";

export default async function SponsorsPage({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const { company } = await searchParams;
  const tenant = await requireCompanyAccess(company || "asfp").catch(() => null);
  if (!tenant) redirect("/admin");
  return <div className="flex">
    <AdminSidebar companies={[tenant.company]} currentCompany={tenant.company} platformAdmin={tenant.platformAdmin} />
    <main className="flex-1 bg-slate-100 p-10">
      <h1 className="text-4xl font-bold" style={{ color: tenant.company.primary_colour }}>Sponsors</h1>
      <p className="mt-2 text-slate-600">Manage sponsors for {tenant.company.name}.</p>
      <SponsorsManager key={tenant.company.id} companySlug={tenant.company.slug} />
    </main>
  </div>;
}

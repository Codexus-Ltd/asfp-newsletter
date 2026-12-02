import AdminSidebar from "@/components/AdminSidebar";
import WelcomeEmailsPanel from "@/components/WelcomeEmailsPanel";
import { requireCompanyAccess, type TenantAccess } from "@/lib/tenant-auth";
import { COLLECTED_COMPANY_ID, COLLECTED_COMPANY_SLUG } from "@/lib/welcome-email";
import { redirect } from "next/navigation";

export default async function WelcomeEmailsPage({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const params = await searchParams;
  let tenant: TenantAccess;
  try {
    tenant = await requireCompanyAccess(params.company || COLLECTED_COMPANY_SLUG);
  } catch (error) {
    if (error instanceof Error && error.message === "Authentication required.") redirect("/login");
    return <main className="p-10"><h1 className="text-2xl font-semibold">Company access required</h1><p className="mt-3">Sign in with an account that manages Collected Co. to view welcome emails.</p></main>;
  }
  if (tenant.company.id !== COLLECTED_COMPANY_ID || (!tenant.platformAdmin && tenant.role !== "company_admin")) {
    return <main className="p-10"><h1 className="text-2xl font-semibold">Company administrator access required</h1><p className="mt-3">Welcome email administration is available to Collected Co. administrators.</p></main>;
  }
  return <div className="flex min-h-screen">
    <AdminSidebar companies={[tenant.company]} currentCompany={tenant.company} platformAdmin={tenant.platformAdmin} />
    <main className="min-w-0 flex-1 bg-slate-100 p-6 sm:p-10"><h1 className="text-3xl font-bold text-slate-900">Welcome emails</h1><p className="mt-2 text-slate-600">Manage the first hello for new Collected Co. subscribers.</p><WelcomeEmailsPanel companySlug={tenant.company.slug} /></main>
  </div>;
}

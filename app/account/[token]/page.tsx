import { supabase } from "@/lib/supabase";
import { getSubscriberBrand } from "@/lib/subscriber-brand";
import { notFound } from "next/navigation";
import Link from "next/link";
import EditProfileCard from "@/components/EditProfileCard";

export const metadata = { title: "Your newsletter account | CODEXUS Mail", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AccountPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data: subscriber, error } = await supabase
    .from("subscribers")
    .select("id,name,company,email,active,company_id,unsubscribe_token")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (error) throw new Error("Unable to load subscription details.");
  if (!subscriber) notFound();

  const [brand, archive] = await Promise.all([
    getSubscriberBrand(subscriber.company_id),
    supabase.from("issues")
      .select("id,title,issue_number,month,year")
      .eq("company_id", subscriber.company_id)
      .or("published.eq.true,campaign_complete.eq.true")
      .order("id", { ascending: false }),
  ]);
  if (archive.error) throw new Error("Unable to load the newsletter archive.");

  return <main className="min-h-screen pb-10" style={{ background: brand.background }}>
    <header className="shadow-lg" style={{ background: brand.collected ? brand.background : brand.primary, color: brand.collected ? brand.primary : "#ffffff", borderBottom: `4px solid ${brand.accent}` }}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-8 px-6 py-8">
        {brand.logo && <img src={brand.logo} alt={brand.name} width={160} height={90} className="max-h-24 w-auto object-contain" />}
        <div>
          <h1 className="text-3xl sm:text-4xl" style={{ fontFamily: brand.collected ? "Georgia,serif" : undefined, fontWeight: brand.collected ? 400 : 700 }}>{brand.asfp ? "ASFP Member Portal" : `${brand.name} Newsletter Account`}</h1>
          <p className="mt-2">{brand.asfp ? "Australia & New Zealand Branch" : "Your subscription and previous editions"}</p>
        </div>
      </div>
    </header>
    <div className="mx-auto mt-10 max-w-6xl space-y-8 px-6">
      <section className="rounded-xl bg-white p-8 shadow">
        <h2 className="text-3xl font-bold" style={{ color: brand.primary }}>Welcome {subscriber.name}</h2>
        <p className="mt-3 text-slate-600">Manage your newsletter subscription and browse previous {brand.asfp ? "ASFP Industry Updates" : `${brand.name} newsletters`}.</p>
      </section>
      <section className="rounded-xl bg-white p-8 shadow">
        <h2 className="text-2xl font-bold" style={{ color: brand.primary }}>Subscription Status</h2>
        <div className="mt-6"><span className={`inline-block rounded px-4 py-2 font-semibold ${subscriber.active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-700"}`}>{subscriber.active ? "Active Subscriber" : "Unsubscribed"}</span></div>
        <div className="mt-8">
          {subscriber.active ? <Link href={`/unsubscribe/${encodeURIComponent(token)}`} className="inline-block rounded bg-red-600 px-6 py-3 text-white hover:bg-red-700">Unsubscribe</Link> : <p className="text-slate-600">Contact {brand.replyTo ? <a href={`mailto:${brand.replyTo}`} className="underline">{brand.name}</a> : brand.name} to reactivate your subscription.</p>}
        </div>
      </section>
      <EditProfileCard subscriber={{ name: subscriber.name, company: subscriber.company, email: subscriber.email, unsubscribe_token: token }} primaryColour={brand.primary} />
      <section className="rounded-xl bg-white p-8 shadow">
        <h2 className="text-2xl font-bold" style={{ color: brand.primary }}>Newsletter Archive</h2>
        <div className="mt-6 space-y-4">
          {archive.data?.length ? archive.data.map(issue => <div key={issue.id} className="flex flex-wrap items-center justify-between gap-4 rounded border p-4">
            <div><h3 className="font-semibold">{issue.title}</h3><p className="text-sm text-slate-500">Issue {issue.issue_number} · {issue.month} {issue.year}</p></div>
            <Link href={`/newsletter/${issue.id}?u=${encodeURIComponent(token)}`} className="rounded px-5 py-2 text-white" style={{ background: brand.primary }}>Read</Link>
          </div>) : <p className="text-slate-600">Your published newsletters will appear here.</p>}
        </div>
      </section>
    </div>
  </main>;
}

import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { getSubscriberBrand } from "@/lib/subscriber-brand";
import UnsubscribeButton from "@/components/UnsubscribeButton";

export const metadata = { title: "Newsletter subscription | CODEXUS Mail", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data: subscriber, error } = await supabase
    .from("subscribers")
    .select("id,email,active,company_id")
    .eq("unsubscribe_token", token)
    .maybeSingle();

  if (error) throw new Error("Unable to load subscription details. Please try again.");
  if (!subscriber) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-xl rounded-xl bg-white p-10 text-center shadow-xl">
        <h1 className="text-3xl font-bold text-slate-900">Invalid Unsubscribe Link</h1>
        <p className="mt-4 text-slate-600">This unsubscribe link is invalid or has expired. Please use the link in your latest email.</p>
        <Link href="/" className="mt-8 inline-block rounded bg-slate-900 px-6 py-3 text-white">Return to CODEXUS Mail</Link>
      </div>
    </main>;
  }

  const brand = await getSubscriberBrand(subscriber.company_id);
  return <main className="flex min-h-screen items-center justify-center p-6" style={{ background: brand.background }}>
    <div className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-xl">
      <header className="px-8 py-8 text-center" style={{ background: brand.collected ? brand.background : brand.primary, color: brand.collected ? brand.primary : "#ffffff", borderBottom: `4px solid ${brand.accent}` }}>
        {brand.logo && <img src={brand.logo} alt={brand.name} width={160} height={100} className="mx-auto max-h-24 w-auto object-contain" />}
        <h1 className="mt-5 text-3xl" style={{ fontFamily: brand.collected ? "Georgia,serif" : undefined, fontWeight: brand.collected ? 400 : 700 }}>Newsletter Subscription</h1>
        <p className="mt-2">{brand.name}</p>
      </header>
      <div className="p-8 text-center sm:p-10">
        <h2 className="text-2xl font-bold" style={{ color: brand.primary }}>Unsubscribe</h2>
        <p className="mt-4 break-words leading-7 text-slate-600">You are about to unsubscribe <strong>{subscriber.email}</strong> from future {brand.name} newsletters.</p>
        <div className="mt-8">
          {subscriber.active ? <UnsubscribeButton token={token} companyName={brand.name} /> : <div className="rounded-lg bg-slate-100 p-5 text-slate-700">This email address has already been unsubscribed.</div>}
        </div>
        <p className="mt-8 text-sm text-slate-500">You may contact {brand.replyTo ? <a href={`mailto:${brand.replyTo}`} className="underline">{brand.name}</a> : brand.name} if you wish to reactivate your subscription later.</p>
        {brand.website && <a href={brand.website} className="mt-5 inline-block underline" style={{ color: brand.primary }}>Visit {brand.name}</a>}
      </div>
    </div>
  </main>;
}

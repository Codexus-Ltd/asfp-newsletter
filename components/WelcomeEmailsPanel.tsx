"use client";

import { useEffect, useState } from "react";

type WelcomeRow = {
  id: string;
  subscriber_id: number;
  status: string;
  attempts: number;
  created_at: string;
  sent_at: string | null;
  last_error: string | null;
  canRetry: boolean;
  subscriber: { name: string | null; email: string; active: boolean } | null;
};
type WelcomeData = {
  rows: WelcomeRow[];
  configured: boolean;
  sender: string;
  replyTo: string;
  subject: string;
  previewHtml: string;
};

const labels: Record<string, string> = {
  pending: "Waiting", processing: "Sending", sent: "Accepted by Resend",
  failed: "Needs retry", review: "Needs review", suppressed: "Not sent",
};

export default function WelcomeEmailsPanel({ companySlug }: { companySlug: string }) {
  const [data, setData] = useState<WelcomeData | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch(`/api/welcome-emails?companySlug=${encodeURIComponent(companySlug)}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Welcome emails could not be loaded.");
        setData(result);
      })
      .catch((failure) => { if (failure.name !== "AbortError") setError(failure.message); });
    return () => controller.abort();
  }, [companySlug, revision]);

  async function retry(row: WelcomeRow) {
    setBusy(row.subscriber_id);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/welcome-emails", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companySlug, subscriberId: row.subscriber_id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "The welcome could not be sent yet.");
      setMessage(result.status === "sent" ? "Resend accepted the welcome email." : result.message || `Welcome status: ${labels[result.status] || result.status}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The welcome could not be sent yet.");
    } finally {
      setBusy(null);
      setRevision((current) => current + 1);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>}
      {message && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-900">{message}</p>}
      {!data ? <p className="text-slate-600">{error ? "Use Refresh to try again." : "Loading welcome emails…"}</p> : <>
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-semibold text-slate-900">A warm welcome from Collected Co.</h2>
          <p className="mt-2 text-slate-700">{data.configured ? "Automatic welcomes are configured for new website subscriptions." : "Welcome emails are waiting for the sending address to be configured."}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold text-slate-900">From</dt><dd className="break-all text-slate-700">Collected Co. &lt;{data.sender}&gt;</dd></div>
            <div><dt className="font-semibold text-slate-900">Replies go to</dt><dd className="break-all text-slate-700">{data.replyTo}</dd></div>
          </dl>
          <p className="mt-4 text-sm text-slate-600">Each new website subscriber receives the first-purchase FREESHIP offer once. Existing and returning subscribers are not added to the welcome queue.</p>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold text-slate-900">Recent welcome emails</h2><button type="button" onClick={() => setRevision((value) => value + 1)} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-900">Refresh</button></div>
          <p className="mt-2 text-sm text-slate-600">The latest 100 records. “Accepted by Resend” confirms provider acceptance; final inbox delivery can be checked in Resend.</p>
          {data.rows.length === 0 ? <p className="mt-6 rounded-lg bg-slate-50 p-5 text-slate-700">New website subscriptions will appear here. Your existing subscriber list is unchanged.</p> :
            <div className="mt-5 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="py-3 pr-4">Subscriber</th><th className="py-3 pr-4">Status</th><th className="py-3 pr-4">Signed up</th><th className="py-3">Action</th></tr></thead><tbody>{data.rows.map((row) => <tr key={row.id} className="border-b align-top last:border-0">
              <td className="py-4 pr-4"><p className="font-medium text-slate-900">{row.subscriber?.name || "Subscriber"}</p><p className="break-all text-slate-600">{row.subscriber?.email || "Unavailable"}</p></td>
              <td className="max-w-sm py-4 pr-4"><p className="font-medium text-slate-900">{labels[row.status] || row.status}</p>{row.last_error && <p className="mt-1 text-slate-600">{row.last_error}</p>}</td>
              <td className="whitespace-nowrap py-4 pr-4 text-slate-600">{new Date(row.created_at).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland", dateStyle: "medium", timeStyle: "short" })}</td>
              <td className="py-4">{row.canRetry && <button type="button" disabled={busy !== null || !data.configured} onClick={() => retry(row)} className="rounded-md bg-[#6d745a] px-4 py-2 text-white disabled:opacity-50">{busy === row.subscriber_id ? "Sending…" : row.attempts ? "Retry" : "Send welcome"}</button>}</td>
            </tr>)}</tbody></table></div>}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-6"><h2 className="text-xl font-semibold text-slate-900">Welcome email preview</h2><p className="mt-2 text-slate-700">{data.subject}</p><iframe title="Collected Co. welcome email preview" srcDoc={data.previewHtml} sandbox="" className="mt-5 h-[850px] w-full rounded-lg border border-slate-200" /></section>
      </>}
      {!data && error && <button type="button" onClick={() => setRevision((value) => value + 1)} className="rounded-md border border-slate-300 px-4 py-2">Refresh</button>}
    </div>
  );
}

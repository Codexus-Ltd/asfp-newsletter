"use client";

import { useEffect, useState } from "react";

type Sponsor = { id: number; name: string; website: string | null };

export default function SponsorsManager({ companySlug }: { companySlug: string }) {
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [logo, setLogo] = useState("");
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/sponsors?company=${encodeURIComponent(companySlug)}`, { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load sponsors.");
        setSponsors(data);
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [companySlug]);

  async function saveSponsor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/sponsors", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companySlug, name, website, logo }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save sponsor.");
      setSponsors(previous => [...previous, { id: data.id, name, website }]);
      setName(""); setWebsite(""); setLogo("");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save sponsor."); }
    finally { setSaving(false); }
  }

  return <div className="mt-8 rounded-xl bg-white p-8 shadow">
    {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
    <form className="grid gap-4" onSubmit={saveSponsor}>
      <label className="grid gap-1">Company Name<input required maxLength={200} className="rounded border p-3" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="grid gap-1">Website<input type="url" className="rounded border p-3" value={website} onChange={e => setWebsite(e.target.value)} /></label>
      <label className="grid gap-1">Logo filename<input className="rounded border p-3" value={logo} onChange={e => setLogo(e.target.value)} /></label>
      <button disabled={saving} className="rounded bg-slate-900 py-3 text-white disabled:opacity-60">{saving ? "Saving…" : "Save Sponsor"}</button>
    </form>
    <ul className="mt-8 divide-y">{sponsors.map(sponsor => <li className="py-3" key={sponsor.id}>{sponsor.name}</li>)}</ul>
  </div>;
}

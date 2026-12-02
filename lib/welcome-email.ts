export const COLLECTED_COMPANY_ID = "4ed11d06-ac99-411e-98e5-3348baa9a6c4";
export const COLLECTED_COMPANY_SLUG = "collected-comforts";
export const COLLECTED_WELCOME_SENDER = "newsletter@collectedco.nz";

export type WelcomeSubscriber = {
  id: number;
  company_id: string;
  name: string | null;
  email: string;
  active: boolean | null;
  unsubscribe_token: string | null;
};

export type WelcomeCompany = {
  id: string;
  slug: string;
  name: string;
  active: boolean;
  sender_email: string | null;
  reply_to_email: string | null;
  logo_url: string | null;
  website_url: string | null;
  company_address: string | null;
  footer_show_address: boolean;
  primary_colour: string | null;
  secondary_colour: string | null;
};

/** The immutable wire payload is stored before the first Resend attempt. */
export type WelcomeEmailPayload = {
  from: string;
  to: string;
  reply_to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  tags: { name: string; value: string }[];
};

/** JSONB may reorder keys; canonical bytes keep provider retries identical. */
export function serializeWelcomePayload(payload: WelcomeEmailPayload) {
  return JSON.stringify(payload, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
      : value,
  );
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[character]!);
}

function httpsUrl(value: string | null | undefined, fallback: string) {
  try {
    const url = new URL(value || fallback);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : fallback;
  } catch {
    return fallback;
  }
}

function colour(value: string | null, fallback: string) {
  return value && /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

export function buildCollectedWelcome(
  subscriber: WelcomeSubscriber,
  company: WelcomeCompany,
  newsletterBaseUrl: string,
): WelcomeEmailPayload {
  if (company.id !== COLLECTED_COMPANY_ID || subscriber.company_id !== company.id ||
      company.slug !== COLLECTED_COMPANY_SLUG || !subscriber.unsubscribe_token) {
    throw new Error("A matching Collected Co subscriber and unsubscribe token are required.");
  }
  const website = httpsUrl(company.website_url, "https://www.collectedco.nz/");
  const logo = httpsUrl(company.logo_url, "https://www.collectedco.nz/assets/collected-co-logo-approved.webp");
  const base = new URL(httpsUrl(newsletterBaseUrl, "https://codexus-newsletter.vercel.app/"));
  const unsubscribe = new URL(`/unsubscribe/${encodeURIComponent(subscriber.unsubscribe_token)}`, base).href;
  const name = subscriber.name?.trim() || "there";
  const ink = colour(company.primary_colour, "#403f36");
  const accent = colour(company.secondary_colour, "#6d745a");
  const replyTo = company.reply_to_email && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(company.reply_to_email)
    ? company.reply_to_email : "chantalcollected@gmail.com";
  const address = company.footer_show_address && company.company_address?.trim();
  const offer = "Free urban NZ postage up to $7.50 on your first purchase.";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#faf9f6;color:${ink};font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;">A warm welcome, and a little thank you for joining Collected Co.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:32px 16px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:auto;background:#fff;border:1px solid #e5e1d7;">
<tr><td style="padding:32px;text-align:center;background:#faf9f6;border-bottom:3px solid ${accent};"><img src="${escapeHtml(logo)}" alt="Collected Co." width="180" style="max-width:180px;height:auto;border:0;"></td></tr>
<tr><td style="padding:32px;font-size:16px;line-height:1.75;">
<p style="margin:0 0 12px;color:${accent};font-size:14px;letter-spacing:2px;">THE COLLECTED EDIT</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:32px;line-height:1.25;margin:0 0 24px;">A lovely first hello.</h1>
<p>Hello ${escapeHtml(name)},</p>
<p>Thank you for joining Collected Co. I’m so pleased you’re here.</p>
<p>You’re on the list for our latest news, new arrivals and thoughtful finds. As a little thank you, here’s your welcome offer:</p>
<div style="padding:24px;background:#f0eee6;border:1px solid #ded9cd;text-align:center;margin:28px 0;">
<p style="margin:0 0 8px;font-family:Georgia,serif;font-size:24px;">Your first purchase, with a little extra.</p>
<p style="margin:0 0 12px;">${offer}</p><p style="margin:0;font-size:24px;letter-spacing:3px;font-weight:bold;">FREESHIP</p>
<p style="margin:12px 0 0;font-size:14px;">Quote FREESHIP when enquiring about your first purchase. Your postage discount will be applied before payment. Available to new subscribers only.</p></div>
<p style="text-align:center;margin:28px 0;"><a href="${escapeHtml(website)}" style="display:inline-block;padding:14px 24px;background:${accent};color:#fff;text-decoration:none;">Explore Collected Co.</a></p>
<p>If you have a question, simply reply to this email. I’d love to hear from you.</p>
<p>Warmly,<br><span style="font-family:Georgia,serif;font-size:24px;">Chantal</span><br>Collected Co.</p>
</td></tr><tr><td style="padding:24px 32px;background:#faf9f6;font-size:13px;line-height:1.6;color:#6b6a61;">
<p style="margin:0 0 10px;">You received this welcome because you subscribed on the Collected Co. website.</p>
${address ? `<p style="margin:0 0 10px;">${escapeHtml(address)}</p>` : ""}
<a href="${escapeHtml(website)}" style="color:${accent};">Collected Co.</a> &nbsp; · &nbsp; <a href="${escapeHtml(unsubscribe)}" style="color:${accent};">Unsubscribe</a>
</td></tr></table></td></tr></table></body></html>`;
  return {
    from: `Collected Co. <${COLLECTED_WELCOME_SENDER}>`,
    to: subscriber.email,
    reply_to: replyTo,
    subject: "Welcome to Collected Co. — a little thank you",
    html,
    text: `Hello ${name},\n\nThank you for joining Collected Co. I’m so pleased you’re here.\n\nYou’re on the list for our latest news, new arrivals and thoughtful finds.\n\nYour welcome offer: ${offer}\nQuote FREESHIP when enquiring about your first purchase. Your postage discount will be applied before payment. Available to new subscribers only.\n\nExplore Collected Co.: ${website}\n\nIf you have a question, simply reply to this email.\n\nWarmly,\nChantal\nCollected Co.\n${address ? `\n${address}\n` : ""}\nYou received this welcome because you subscribed on the Collected Co. website.\nUnsubscribe: ${unsubscribe}`,
    headers: { "List-Unsubscribe": `<${unsubscribe}>` },
    tags: [{ name: "company", value: COLLECTED_COMPANY_SLUG }, { name: "message", value: "website-welcome" }],
  };
}

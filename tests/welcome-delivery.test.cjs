const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

function loadTs(relativePath, mocks = {}, cache = new Map()) {
  const filename = path.resolve(__dirname, "..", relativePath);
  if (cache.has(filename)) return cache.get(filename);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = {
    exports: {}, console, Error, Response, Request, URL, Buffer, AbortSignal, process: { env: {} },
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith(".")) return loadTs(path.relative(path.resolve(__dirname, ".."), path.resolve(path.dirname(filename), `${name}.ts`)), mocks, cache);
      return require(name);
    },
  };
  vm.runInNewContext(source, context, { filename });
  cache.set(filename, context.exports);
  return context.exports;
}

const email = loadTs("lib/welcome-email.ts");
const { deliverWelcome, WELCOME_RETRY_WINDOW_MS, WELCOME_LEASE_MS } = loadTs("lib/welcome-delivery.ts");
const { verifyWelcomeSignature } = loadTs("lib/welcome-auth.ts");
const now = Date.parse("2026-12-02T12:00:00Z");
const copy = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

function fixture(overrides = {}) {
  const state = {
    record: {
      id: "welcome-123", company_id: email.COLLECTED_COMPANY_ID, subscriber_id: 42,
      status: "pending", version: 0, attempts: 0, created_at: new Date(now).toISOString(),
      updated_at: new Date(now).toISOString(), first_attempt_at: null, last_attempt_at: null,
      lease_until: null, claim_token: null, sent_at: null, provider_message_id: null,
      last_error: null, payload: null,
    },
    subscriber: {
      id: 42, company_id: email.COLLECTED_COMPANY_ID, name: "Alex", email: "alex@example.test",
      active: true, unsubscribe_token: "e4c926da-0607-4aa9-b6a0-ff307e491e3d",
    },
    company: {
      id: email.COLLECTED_COMPANY_ID, slug: email.COLLECTED_COMPANY_SLUG,
      name: "Collected Co.", active: true, sender_email: email.COLLECTED_WELCOME_SENDER,
      reply_to_email: "chantalcollected@gmail.com", logo_url: "https://www.collectedco.nz/logo.webp",
      website_url: "https://www.collectedco.nz/", company_address: null, footer_show_address: true,
      primary_colour: "#403f36", secondary_colour: "#6d745a",
    },
    calls: [], finishFails: false,
    ...overrides,
  };
  const store = {
    get: async (companyId, subscriberId) => state.record && state.record.company_id === companyId && state.record.subscriber_id === subscriberId ? copy(state.record) : null,
    subscriber: async () => copy(state.subscriber),
    company: async () => copy(state.company),
    compareAndSet: async (old, patch) => {
      if (!state.record || state.record.version !== old.version) return false;
      Object.assign(state.record, copy(patch));
      return true;
    },
    finish: async (_record, token, patch) => {
      if (state.finishFails || state.record.claim_token !== token) return false;
      Object.assign(state.record, copy(patch));
      return true;
    },
  };
  const run = (changes = {}) => deliverWelcome({
    companyId: email.COLLECTED_COMPANY_ID, subscriberId: 42, store, now,
    newsletterBaseUrl: "https://codexus-newsletter.vercel.app",
    send: async (payload, key) => { state.calls.push({ payload: copy(payload), key }); return { id: "resend-accepted" }; },
    ...changes,
  });
  return { state, run, store };
}

test("new queued signup receives one branded welcome, repeated invocation does not resend", async () => {
  const { state, run } = fixture();
  assert.equal((await run()).status, "sent");
  assert.equal((await run()).status, "sent");
  assert.equal(state.calls.length, 1);
  assert.equal(state.record.attempts, 1);
  assert.equal(state.calls[0].payload.from, "Collected Co. <newsletter@collectedco.nz>");
  assert.equal(state.calls[0].payload.reply_to, "chantalcollected@gmail.com");
  assert.equal(state.calls[0].payload.to, "alex@example.test");
});

test("historic subscriber without an outbox record cannot receive an unsolicited welcome", async () => {
  const { state, run } = fixture({ record: null });
  assert.equal((await run()).status, "not_queued");
  assert.equal(state.calls.length, 0);
});

test("other companies are rejected before data loading or sending", async () => {
  const { state, run } = fixture();
  await assert.rejects(run({ companyId: "asfp" }), /not enabled/);
  assert.equal(state.calls.length, 0);
});

test("inactive or mismatched subscribers are suppressed", async () => {
  for (const change of [{ active: false }, { company_id: "asfp" }, { unsubscribe_token: null }]) {
    const { state, run } = fixture();
    Object.assign(state.subscriber, change);
    assert.equal((await run()).status, "suppressed");
    assert.equal(state.calls.length, 0);
  }
});

test("unverified Gmail sender never falls back to ASFP or begins an attempt", async () => {
  const { state, run } = fixture();
  state.company.sender_email = "chantalcollected@gmail.com";
  assert.equal((await run()).status, "not_ready");
  assert.equal(state.calls.length, 0);
  assert.equal(state.record.first_attempt_at, null);
  assert.equal(state.record.status, "pending");
});

test("concurrent delivery invocations reserve only one send", async () => {
  const { state, run } = fixture();
  const results = await Promise.all([run(), run(), run()]);
  assert.equal(state.calls.length, 1);
  assert.ok(results.some((result) => result.status === "sent"));
  assert.equal(state.record.status, "sent");
});

test("failed provider call retains a frozen payload and stable key for retry", async () => {
  const { state, run } = fixture();
  const attempts = [];
  assert.equal((await run({ send: async (payload, key) => { attempts.push({ payload: copy(payload), key }); throw new Error("timeout"); } })).status, "failed");
  state.company.secondary_colour = "#ffffff";
  state.subscriber.name = "Changed after first attempt";
  assert.equal((await run({ now: now + 60000, send: async (payload, key) => { attempts.push({ payload: copy(payload), key }); return { id: "ok" }; } })).status, "sent");
  assert.deepEqual(attempts[0], attempts[1]);
  assert.equal(state.record.attempts, 2);
});

test("lost database status is reconciled with the same provider idempotency key after lease expiry", async () => {
  const { state, run } = fixture();
  state.finishFails = true;
  const keys = new Set(); let delivered = 0;
  const send = async (_payload, key) => { if (!keys.has(key)) { keys.add(key); delivered++; } return { id: "same-provider-id" }; };
  assert.equal((await run({ send })).status, "processing");
  assert.equal((await run({ send, now: now + 1000 })).status, "processing");
  state.finishFails = false;
  assert.equal((await run({ send, now: now + WELCOME_LEASE_MS + 1 })).status, "sent");
  assert.equal(delivered, 1);
});

test("ambiguous attempted deliveries outside the safe provider window require review", async () => {
  const { state, run } = fixture();
  state.record.status = "failed";
  state.record.first_attempt_at = new Date(now - WELCOME_RETRY_WINDOW_MS).toISOString();
  assert.equal((await run()).status, "review");
  assert.equal(state.calls.length, 0);
});

test("a never-attempted signup can send after DNS setup even when its queue record is old", async () => {
  const { state, run } = fixture();
  state.record.created_at = "2026-11-01T12:00:00Z";
  assert.equal((await run()).status, "sent");
  assert.equal(state.calls.length, 1);
});

test("a recipient change after an ambiguous attempt requires review", async () => {
  const { state, run } = fixture();
  await run({ send: async () => { throw new Error("timeout"); } });
  state.subscriber.email = "someone-else@example.test";
  assert.equal((await run()).status, "review");
  assert.equal(state.calls.length, 0);
});

test("welcome content preserves offer terms and escapes untrusted fields", () => {
  const { state } = fixture();
  state.subscriber.name = '<img src=x onerror="alert(1)">';
  state.company.logo_url = "javascript:alert(1)";
  state.company.website_url = "http://insecure.example.test";
  state.company.secondary_colour = 'red;display:none;"';
  const result = email.buildCollectedWelcome(state.subscriber, state.company, "javascript:alert(1)");
  assert.ok(result.html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(!result.html.includes("javascript:"));
  assert.ok(!result.html.includes("ASFP"));
  assert.ok(result.html.includes("Free urban NZ postage up to $7.50 on your first purchase."));
  assert.ok(result.text.includes("FREESHIP"));
  assert.ok(result.text.includes("Quote FREESHIP when enquiring"));
  assert.ok(!result.text.includes("checkout"));
  assert.ok(result.headers["List-Unsubscribe"].startsWith("<https://codexus-newsletter.vercel.app/unsubscribe/"));
});

test("provider retry bytes stay identical after JSONB reorders nested object keys", () => {
  const { state } = fixture();
  const payload = email.buildCollectedWelcome(state.subscriber, state.company, "https://codexus-newsletter.vercel.app");
  const reordered = JSON.parse(JSON.stringify(payload, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).reverse().map((key) => [key, value[key]])) : value));
  assert.notEqual(JSON.stringify(payload), JSON.stringify(reordered));
  assert.equal(email.serializeWelcomePayload(payload), email.serializeWelcomePayload(reordered));
});

test("HMAC accepts only the signed body within the bounded time window", () => {
  const body = '{"subscriberId":42}'; const timestamp = String(now); const secret = "test-only-secret";
  const signature = crypto.createHmac("sha256", secret).update(`collected-welcome-v1\n${timestamp}\n${body}`).digest("hex");
  assert.equal(verifyWelcomeSignature(body, timestamp, signature, secret, now), true);
  assert.equal(verifyWelcomeSignature(body + " ", timestamp, signature, secret, now), false);
  assert.equal(verifyWelcomeSignature(body, timestamp, signature, secret, now + 300001), false);
  assert.equal(verifyWelcomeSignature(body, timestamp, signature, "wrong", now), false);
  assert.equal(verifyWelcomeSignature(body, timestamp, "00", secret, now), false);
});

test("internal welcome endpoint rejects unauthenticated and wrong-company requests without sending", async () => {
  let sends = 0;
  for (const [authorized, body] of [[false, { companyId: email.COLLECTED_COMPANY_ID, subscriberId: 42 }], [true, { companyId: "asfp", subscriberId: 42 }]]) {
    const route = loadTs("app/api/welcome-delivery/route.ts", {
      "@/lib/welcome-auth": { verifyWelcomeSignature: () => authorized },
      "@/lib/welcome-email": email,
      "@/lib/welcome-service": { sendQueuedWelcome: async () => { sends++; return { status: "sent" }; } },
    });
    const response = await route.POST(new Request("https://codexus-newsletter.vercel.app/api/welcome-delivery", { method: "POST", body: JSON.stringify(body) }));
    assert.equal(response.status, authorized ? 400 : 401);
  }
  assert.equal(sends, 0);
});

test("welcome admin retry rejects unauthorized tenant, viewer and cross-origin requests", async () => {
  let sends = 0;
  for (const scenario of ["unauthenticated", "asfp", "viewer", "cross-origin"]) {
    const route = loadTs("app/api/welcome-emails/route.ts", {
      "@/lib/tenant-auth": { requireCompanyAccess: async () => {
        if (scenario === "unauthenticated") throw new Error("Authentication required.");
        return { company: { id: scenario === "asfp" ? "asfp" : email.COLLECTED_COMPANY_ID }, role: scenario === "viewer" ? "viewer" : "company_admin", platformAdmin: false };
      } },
      "@/lib/supabase": { supabase: {} }, "@/lib/welcome-delivery": { canRetryWelcome: () => true }, "@/lib/welcome-email": email,
      "@/lib/welcome-service": { sendQueuedWelcome: async () => { sends++; return { status: "sent" }; } },
    });
    const response = await route.POST(new Request("https://codexus-newsletter.vercel.app/api/welcome-emails", {
      method: "POST", headers: { "Content-Type": "application/json", ...(scenario === "cross-origin" ? { Origin: "https://unrelated.example" } : {}) },
      body: JSON.stringify({ companySlug: "collected-comforts", subscriberId: 42 }),
    }));
    assert.equal(response.status, scenario === "unauthenticated" ? 401 : 403);
  }
  assert.equal(sends, 0);
});

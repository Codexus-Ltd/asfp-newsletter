const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function fixture({ membership = 'cc', signedIn = true, platformAdmin = false } = {}) {
  const companies = [
    { id: 'cc', slug: 'collected-comforts', name: 'Collected Co.', active: true, primary_colour: '#403f36', secondary_colour: '#6d745a', sender_email: 'newsletter@collectedco.nz', reply_to_email: 'chantalcollected@gmail.com' },
    { id: 'asfp', slug: 'asfp', name: 'ASFP Australia & New Zealand', active: true, primary_colour: '#1E2D5A', secondary_colour: '#F52B3A' },
  ];
  const tables = {
    companies,
    issues: [
      { id: 5, company_id: 'asfp', title: 'ASFP sent edition', published: false, campaign_complete: true },
      { id: 7, company_id: 'cc', title: 'Collected draft', published: false, campaign_complete: false },
      { id: 8, company_id: 'cc', title: 'Collected published edition', published: true, campaign_complete: false },
      { id: 99, company_id: 'asfp', title: 'Other company newest', published: false, campaign_complete: false },
    ],
    subscribers: [
      { id: 1, company_id: 'cc', name: 'Chantal', email: 'cc@example.test', active: true, unsubscribe_token: 'cc-token' },
      { id: 2, company_id: 'asfp', name: 'ASFP subscriber', email: 'asfp@example.test', active: true, unsubscribe_token: 'asfp-token' },
      { id: 3, company_id: 'cc', name: 'Inactive', email: 'inactive@example.test', active: false },
    ],
    newsletter_sends: [{ company_id: 'asfp', issue_id: 8, subscriber_id: 2, status: 'sent' }],
    articles: [{ id: 1, company_id: 'asfp', issue_id: 5, title: 'ASFP private article' }],
    polls: [{ id: 1, company_id: 'asfp', issue_id: 5 }],
    sponsors: [{ id: 1, company_id: 'asfp', name: 'ASFP sponsor' }, { id: 2, company_id: 'cc', name: 'Collected sponsor' }],
  };
  const calls = [];
  function database(authOnly = false) {
    return {
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'user', email: 'user@example.test' } : null } }) },
      from(table) {
        if (!authOnly) calls.push({ table });
        let rows = table === 'profiles' ? [{ id: 'user', platform_admin: platformAdmin }]
          : table === 'company_users' ? (membership ? [{ company_id: membership, user_id: 'user', role: 'company_admin' }] : [])
          : [...(tables[table] || [])];
        const filters = [];
        const query = {
          select() { return query; },
          eq(key, value) { filters.push([key, value]); rows = rows.filter(row => row[key] === value); return query; },
          in(key, values) { rows = rows.filter(row => values.includes(row[key])); return query; },
          or(expression) { assert.equal(expression, 'published.eq.true,campaign_complete.eq.true'); rows = rows.filter(row => row.published || row.campaign_complete); return query; },
          order(key, options) { rows.sort((a,b) => (a[key] > b[key] ? 1 : -1) * (options?.ascending === false ? -1 : 1)); return query; },
          range(from,to) { rows = rows.slice(from,to+1); return query; },
          limit(count) { rows = rows.slice(0,count); return query; },
          insert(row) { calls.push({ table, inserted: row }); rows = [{id:10, ...row}]; return query; },
          update(row) { calls.push({ table, updated: row, filters }); return query; },
          single: async () => ({ data: rows[0] ?? null, error: rows.length ? null : { message: 'Not found' } }),
          maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
          then(resolve,reject) { return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve,reject); },
        };
        return query;
      },
    };
  }
  const service = database(), auth = database(true), cache = {};
  function load(path) {
    if (cache[path]) return cache[path];
    const exports = {};
    cache[path] = exports;
    const code = ts.transpileModule(fs.readFileSync(path,'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInNewContext(code, {
      exports, Response, Request, URL, Error, console, process: { env: { RESEND_API_KEY: 'fixture', NEWSLETTER_FROM: 'fixture@example.test', NEWSLETTER_REPLY_TO: 'reply@example.test' } },
      require(name) {
        if (name === '@/lib/supabase') return { supabase: service };
        if (name === '@/lib/supabase-server') return { createSupabaseServerClient: async () => auth };
        if (name === '@/lib/website-brand.mjs') return { applyWebsiteBrand: async () => null };
        if (name === '@/lib/campaign-recovery') return { buildRecovery: async () => { calls.push({ recovery: true }); return { summary: {}, subscribers: [], unmatched: [] }; } };
        if (name.startsWith('@/lib/')) return load(name.replace('@/', '') + '.ts');
        if (name === 'next/server') return { NextResponse: { json: Response.json } };
        if (name === 'next/navigation') return { notFound() { throw Error('not found'); }, redirect(url) { throw Error('redirect:' + url); } };
        if (name === 'next/link') return { default: ({ children,...props }) => React.createElement('a',props,children) };
        if (name.startsWith('@/components/')) return { default: () => null };
        if (name === 'resend') return { Resend: class { emails = { send: () => { throw Error('Unexpected email send'); } }; batch = { send: () => { throw Error('Unexpected email send'); } }; } };
        return require(name);
      },
    });
    return exports;
  }
  return { load, calls, tables };
}

for (const [route,params] of [
  ['app/api/issues/[id]/route.ts',{id:'5'}],
  ['app/api/articles/[issueId]/route.ts',{issueId:'5'}],
  ['app/api/polls/[issueId]/route.ts',{issueId:'5'}],
  ['app/api/sponsors/route.ts',{}],
  ['app/api/campaign-manager/route.ts',{}],
]) {
  test(`${route}: signed-out caller cannot reach service data`,async()=>{
    const f=fixture({signedIn:false});
    const res=await f.load(route).GET(new Request('https://example.test/api?company=collected-comforts'),{params:Promise.resolve(params)});
    assert.equal(res.status,401);assert.equal(f.calls.length,0);
  });
  test(`${route}: company member cannot select ASFP`,async()=>{
    const f=fixture();
    const res=await f.load(route).GET(new Request('https://example.test/api?company=asfp'),{params:Promise.resolve(params)});
    assert.equal(res.status,403);assert.equal(f.calls.length,0);
  });
}

test('legacy issue API cannot read another company issue through an authorised company',async()=>{
  const f=fixture();const res=await f.load('app/api/issues/[id]/route.ts').GET(new Request('https://example.test/api?company=collected-comforts'),{params:Promise.resolve({id:'5'})});
  assert.equal(res.status,404);
});
for (const table of ['articles','polls']) test(`legacy ${table} API constrains issue data to authorised company`,async()=>{
  const f=fixture();const res=await f.load(`app/api/${table}/[issueId]/route.ts`).GET(new Request('https://example.test/api?company=collected-comforts'),{params:Promise.resolve({issueId:'5'})});
  assert.equal(res.status,200);assert.deepEqual(await res.json(),[]);
});

test('campaign overview selects only this company issue, active subscribers and history',async()=>{
  const f=fixture();const res=await f.load('app/api/campaign-manager/route.ts').GET(new Request('https://example.test/api?company=collected-comforts'));
  const body=await res.json();assert.equal(body.issue.id,8);assert.equal(body.totalSubscribers,1);assert.equal(body.totalSent,0);assert.equal(body.totalRemaining,1);
});

test('sponsor insert derives company from authenticated access, ignoring supplied company_id',async()=>{
  const f=fixture();const res=await f.load('app/api/sponsors/route.ts').POST(new Request('https://example.test/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companySlug:'collected-comforts',company_id:'asfp',name:'New sponsor'})}));
  assert.equal(res.status,200);assert.equal(f.calls.find(c=>c.inserted).inserted.company_id,'cc');
});

for(const route of ['inspect','matched','unmatched','send']) {
  for(const method of (route==='send'?['GET','POST']:['GET'])) test(`ASFP recovery ${route} ${method} rejects Collected administrator before I/O`,async()=>{
    const f=fixture();const res=await f.load(`app/api/campaign-recovery/${route}/route.ts`)[method]();
    assert.equal(res.status,403);assert.equal(f.calls.length,0);
  });
}

test('Collected account uses its own brand and archive and excludes drafts',async()=>{
  const f=fixture();const element=await f.load('app/account/[token]/page.tsx').default({params:Promise.resolve({token:'cc-token'})});
  const html=renderToStaticMarkup(element);
  assert.match(html,/Collected Co\./);assert.match(html,/Collected published edition/);
  assert.doesNotMatch(html,/ASFP|Collected draft|Other company newest/);
  assert.match(html,/newsletter\/8\?u=cc-token/);
});

test('ASFP account preserves legacy sent edition even when published flag is false',async()=>{
  const f=fixture();const element=await f.load('app/account/[token]/page.tsx').default({params:Promise.resolve({token:'asfp-token'})});
  const html=renderToStaticMarkup(element);
  assert.match(html,/ASFP Member Portal/);assert.match(html,/ASFP sent edition/);assert.doesNotMatch(html,/Collected/);
});

test('Collected unsubscribe displays its company identity without ASFP text',async()=>{
  const f=fixture();const element=await f.load('app/unsubscribe/[token]/page.tsx').default({params:Promise.resolve({token:'cc-token'})});
  const html=renderToStaticMarkup(element);assert.match(html,/Collected Co\./);assert.doesNotMatch(html,/ASFP/);
});

test('recovery matching excludes other companies and inactive subscribers',async()=>{
  const f=fixture();
  const rows=await f.load('lib/campaign-recovery.ts').loadSubscribersByEmail(['cc@example.test','asfp@example.test','inactive@example.test'],'cc');
  assert.deepEqual(Array.from(rows,row=>row.id),[1]);
});

test('ASFP administrator retains access to the ASFP recovery summary',async()=>{
  const f=fixture({membership:'asfp'});const res=await f.load('app/api/campaign-recovery/inspect/route.ts').GET();
  assert.equal(res.status,200);assert.equal(f.calls.filter(c=>c.recovery).length,1);
});

test('profile update without a subscriber token never writes',async()=>{
  const f=fixture();const res=await f.load('app/api/subscribers/update/route.ts').POST(new Request('https://example.test/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Someone',email:'someone@example.test'})}));
  assert.equal(res.status,400);assert.equal(f.calls.length,0);
});

test('profile update is limited to the token owner and its company',async()=>{
  const f=fixture();const res=await f.load('app/api/subscribers/update/route.ts').POST(new Request('https://example.test/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:'cc-token',company_id:'asfp',name:'Chantal',email:'new@example.test'})}));
  assert.equal(res.status,200);const write=f.calls.find(c=>c.updated);
  assert.deepEqual(Array.from(write.filters, row=>Array.from(row)),[['id',1],['company_id','cc'],['unsubscribe_token','cc-token']]);
});

test('legacy builder forwards the company to the authorised editor without loading global data',async()=>{
  const f=fixture();
  await assert.rejects(f.load('app/admin/builder/page.tsx').default({searchParams:Promise.resolve({company:'collected-comforts'})}),/redirect:\/admin\/articles\?company=collected-comforts/);
  assert.equal(f.calls.length,0);
});

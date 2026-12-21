// Rate limits, email, cleanup and the inbox tools. No network: the email provider is replaced by a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { useDatabase, PAGE_SIZE } from '../lib/db.js';
import { POST as apply, PER_SOURCE_PER_HOUR, TOTAL_PER_HOUR } from '../api/apply.js';
import * as admin from '../api/applications.js';
import { GET as cleanup } from '../api/cleanup.js';

const site = 'https://site.test', password = 'local-test-password-only';
const db = new PGlite();
useDatabase(async (t, p) => (await db.query(t, p)).rows);
process.env.ADMIN_PASSWORD = password;
const EMAIL = { RESEND_API_KEY: 're_test_not_real', NOTIFICATION_EMAIL: 'owner@example.com', EMAIL_FROM: 'Mentoring <hello@example.com>' };

const person = extra => ({ id: crypto.randomUUID(), kind: 'apply', name: 'Test Person', email: 'test@example.com', topics: ['ai'], level: 'new', format: 'one', hours: '5', goal: 'Build a search tool', agree: true, ...extra });
const send = (body, ip = '198.51.100.10') => apply(new Request(site + '/api/apply', { method: 'POST', headers: { origin: site, 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) }));
const auth = { authorization: 'Basic ' + Buffer.from('me:' + password).toString('base64') };
const rows = async () => (await db.query('SELECT * FROM applications ORDER BY created_at')).rows;
const see = path => admin.GET(new Request(site + path, { headers: auth }));
const post = fields => admin.POST(new Request(site + '/applications', { method: 'POST', headers: { origin: site, ...auth }, body: new URLSearchParams(fields) }));
const clear = async () => { await see('/applications'); await db.query('DELETE FROM applications'); await db.query('DELETE FROM application_rate_limits'); };
const quiet = async fn => { const [w, e] = [console.warn, console.error]; const logs = []; console.warn = console.error = (...a) => logs.push(a.join(' ')); try { await fn(); } finally { [console.warn, console.error] = [w, e]; } return logs; };

/** Replaces fetch with a stand-in email provider for one test. */
function provider(answer = () => Response.json({ id: 'msg_' + crypto.randomUUID() })) {
  const calls = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization }); return answer(calls.length); };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const withEmail = async fn => { Object.assign(process.env, EMAIL); try { await fn(); } finally { for (const k of Object.keys(EMAIL)) delete process.env[k]; } };

test('each source gets five forms an hour; others are unaffected', async () => {
  await clear();
  await quiet(async () => {
    for (let i = 0; i < PER_SOURCE_PER_HOUR; i++) assert.equal((await send(person())).status, 200);
    assert.equal((await send(person())).status, 429);
    assert.equal((await send(person(), '203.0.113.7')).status, 200);
  });
  const stored = (await db.query('SELECT ip_hash FROM application_rate_limits')).rows;
  assert.equal(stored.length, 2);
  assert.ok(stored.every(r => /^[0-9a-f]{64}$/.test(r.ip_hash) && !r.ip_hash.includes('198.51')), 'only keyed hashes are stored');
});
test('a site-wide hourly cap stops floods from many sources', async () => {
  await clear();
  await db.query(`INSERT INTO applications (id,kind,name,email,topics,other,goal) SELECT gen_random_uuid(),'interest','x','x@example.com','{}','','' FROM generate_series(1,${TOTAL_PER_HOUR})`);
  const r = await quiet(async () => assert.equal((await send(person(), '192.0.2.99')).status, 429));
  assert.ok(Array.isArray(r));
});
test('a new enquiry emails the owner and the applicant once, and says so only when the provider confirms', async () => {
  await clear();
  await withEmail(async () => {
    const p = provider();
    try {
      const form = person({ name: 'Ada Example', email: 'ada@example.com', goal: 'My RAG system misses citations' });
      const answer = await (await send(form)).json();
      assert.equal(answer.receipt, 'sent');
      assert.equal(p.calls.length, 2);
      const [owner, receipt] = [p.calls.find(c => c.body.to[0] === EMAIL.NOTIFICATION_EMAIL), p.calls.find(c => c.body.to[0] === 'ada@example.com')];
      assert.ok(owner && receipt);
      assert.equal(owner.auth, 'Bearer ' + EMAIL.RESEND_API_KEY);
      assert.equal(owner.body.reply_to, 'ada@example.com');
      assert.match(owner.body.text, /https:\/\/proof-first-mentoring\.vercel\.app\/applications$/);
      assert.match(owner.body.text, /My RAG system misses citations/);
      assert.equal(receipt.body.reply_to, EMAIL.NOTIFICATION_EMAIL);
      assert.ok(!receipt.body.text.includes('RAG'), 'the receipt never echoes what was typed');
      assert.match(receipt.body.text, /Nothing has been booked or charged/);
      // Sending the same form again stores and emails nothing more.
      assert.equal((await (await send(form)).json()).receipt, 'repeat');
      assert.equal(p.calls.length, 2);
      assert.equal((await rows()).length, 1);
    } finally { p.restore(); }
  });
});
test('update-list sign-ups get their own wording and start as Interested', async () => {
  await clear();
  await withEmail(async () => {
    const p = provider();
    try {
      await send({ id: crypto.randomUUID(), kind: 'interest', name: 'Quick', email: 'q@example.com', topics: [], goal: '', agree: true });
      assert.match(p.calls.find(c => c.body.to[0] === 'q@example.com').body.subject, /update list/i);
      assert.match(p.calls.find(c => c.body.to[0] === EMAIL.NOTIFICATION_EMAIL).body.subject, /^Update list:/);
      assert.equal((await rows())[0].status, 'interested');
    } finally { p.restore(); }
  });
});
test('provider failures keep the form saved, are logged without personal data, and are not reported as sent', async () => {
  await clear();
  await withEmail(async () => {
    for (const answer of [() => new Response('no', { status: 500 }), () => Response.json({}), () => { throw Object.assign(new Error('slow'), { name: 'TimeoutError' }); }]) {
      const p = provider(answer);
      try {
        let res;
        const logs = await quiet(async () => { res = await send(person({ email: 'private@example.com', name: 'Private Name' }), '192.0.2.' + Math.floor(Math.random() * 200)); });
        assert.equal(res.status, 200);
        assert.equal((await res.json()).receipt, 'failed');
        assert.equal(logs.length, 2);
        assert.ok(logs.every(l => !l.includes('private@example.com') && !l.includes('Private Name')), logs.join(' | '));
      } finally { p.restore(); }
    }
  });
  assert.equal((await rows()).length, 3);
});
test('with receipts switched off only the owner is emailed, and no receipt is claimed', async () => {
  await clear();
  await withEmail(async () => {
    process.env.SEND_RECEIPTS = 'false';
    const p = provider();
    try {
      const answer = await (await send(person({ email: 'someone@example.com' }))).json();
      assert.equal(answer.receipt, 'off');
      assert.deepEqual(p.calls.map(c => c.body.to[0]), [EMAIL.NOTIFICATION_EMAIL]);
    } finally { p.restore(); delete process.env.SEND_RECEIPTS; }
  });
});
test('without email settings nothing is sent and the form still works', async () => {
  await clear();
  const p = provider();
  try {
    let answer;
    await quiet(async () => { answer = await (await send(person())).json(); });
    assert.equal(answer.receipt, 'off'); assert.equal(p.calls.length, 0);
  } finally { p.restore(); }
});
test('cleanup runs only with the cron secret, and removes expired records', async () => {
  await clear();
  delete process.env.CRON_SECRET;
  const call = h => cleanup(new Request(site + '/api/cleanup', { headers: h }));
  assert.equal((await call({ authorization: 'Bearer anything' })).status, 404, 'no secret configured means closed');
  process.env.CRON_SECRET = 'cron-test-secret-value';
  assert.equal((await call({})).status, 404);
  assert.equal((await call({ authorization: 'Bearer wrong' })).status, 404);
  await quiet(() => send(person()));
  await db.query("UPDATE applications SET created_at = now() - interval '13 months'");
  await db.query("UPDATE application_rate_limits SET window_start = now() - interval '3 days'");
  assert.equal((await call({ authorization: 'Bearer cron-test-secret-value' })).status, 200);
  assert.equal((await rows()).length, 0);
  assert.equal((await db.query('SELECT * FROM application_rate_limits')).rows.length, 0);
  delete process.env.CRON_SECRET;
});
test('statuses can be changed, filtered and exported, and only to known values', async () => {
  await clear();
  const a = person({ name: 'Alpha Applicant', goal: 'PDE solver 100% broken' }), b = person({ name: 'Beta Person' });
  await quiet(async () => { await send(a); await send(b, '203.0.113.8'); });
  assert.equal((await post({ action: 'status', id: a.id, status: 'scheduled', back: '/applications?status=new' })).headers.get('location'), '/applications?status=new');
  assert.equal((await post({ action: 'status', id: a.id, status: 'hacked' })).status, 400);
  assert.equal((await post({ action: 'status', id: a.id, status: 'client', back: 'https://evil.test/' })).headers.get('location'), '/applications');
  assert.equal((await post({ action: 'explode', id: a.id })).status, 400);
  const scheduled = await (await see('/applications?status=client')).text();
  assert.ok(scheduled.includes('Alpha Applicant') && !scheduled.includes('Beta Person'));
  const found = await (await see('/applications?q=100%25')).text();
  assert.ok(found.includes('Alpha Applicant') && !found.includes('Beta Person'), 'a literal % is searched for, not used as a wildcard');
  assert.ok((await (await see('/applications?q=beta')).text()).includes('Beta Person'));
  const sheet = await (await see('/applications?status=client&format=csv')).text();
  assert.match(sheet, /"Client","Alpha Applicant"/); assert.ok(!sheet.includes('Beta Person'));
  assert.ok(!(await (await see('/applications?status=%3Cscript%3E')).text()).includes('<script>'));
});
test('long lists are split into pages', async () => {
  await clear();
  await db.query(`INSERT INTO applications (id,kind,name,email,topics,other,goal,created_at) SELECT gen_random_uuid(),'interest','Person '||g,'p'||g||'@example.com','{}','','',now() - g * interval '1 minute' FROM generate_series(1,${PAGE_SIZE + 3}) g`);
  const first = await (await see('/applications')).text(), second = await (await see('/applications?page=2')).text();
  assert.match(first, /Page 1 of 2/); assert.ok(first.includes('Person 1<') && !first.includes(`Person ${PAGE_SIZE + 1}<`));
  assert.ok(second.includes(`Person ${PAGE_SIZE + 3}<`));
  assert.equal((await (await see('/applications?format=csv')).text()).trim().split('\r\n').length, PAGE_SIZE + 4, 'the CSV has every match, not one page');
});

test('feedback is published only with permission and a Client enquiry, and shows the first name only', async () => {
  const { GET: quotes } = await import('../api/quotes.js');
  const shown = async () => (await (await quotes()).json()).quotes;
  await clear();
  const feedback = extra => ({ id: crypto.randomUUID(), kind: 'feedback', name: 'Grace Hopper', email: 'Grace@Example.com', goal: 'The review found my leak.\nVery useful.', quote: true, agree: true, ...extra });
  const yes = feedback(), no = feedback({ quote: false, email: 'other@example.com' });
  const enquiry = person({ email: 'grace@example.com' });
  await quiet(async () => { for (const f of [yes, no, enquiry]) assert.equal((await send(f)).status, 200); });

  assert.equal((await post({ action: 'publish', id: yes.id })).status, 409, 'not yet a client');
  assert.ok((await (await see('/applications?kind=feedback')).text()).includes('mark their enquiry (same email) as Client first'));
  assert.equal((await post({ action: 'status', id: enquiry.id, status: 'client' })).status, 303);
  assert.ok((await (await see('/applications?kind=feedback')).text()).includes('Publish on the site'));
  assert.equal((await post({ action: 'publish', id: no.id })).status, 409, 'no permission to quote');
  assert.equal((await post({ action: 'publish', id: enquiry.id })).status, 409, 'an enquiry is not feedback');
  assert.deepEqual(await shown(), []);

  assert.equal((await post({ action: 'publish', id: yes.id })).status, 303);
  assert.deepEqual(await shown(), [{ name: 'Grace', text: 'The review found my leak.\nVery useful.' }]);
  assert.ok(!JSON.stringify(await shown()).includes('@'), 'no email address is public');
  assert.ok((await (await see('/applications?kind=feedback')).text()).includes('Unpublish'));

  assert.equal((await post({ action: 'unpublish', id: yes.id })).status, 303);
  assert.deepEqual(await shown(), []);
  await post({ action: 'publish', id: yes.id });
  await db.query("UPDATE applications SET created_at = now() - interval '13 months' WHERE id = $1", [yes.id]);
  assert.deepEqual(await shown(), [], 'a quote goes when its feedback expires');
});
test('the publish buttons need the password and the same origin', async () => {
  assert.equal((await admin.POST(new Request(site + '/applications', { method: 'POST', headers: { origin: site }, body: new URLSearchParams({ action: 'publish', id: crypto.randomUUID() }) }))).status, 401);
  assert.equal((await admin.POST(new Request(site + '/applications', { method: 'POST', headers: { origin: 'https://evil.test', ...auth }, body: new URLSearchParams({ action: 'publish', id: crypto.randomUUID() }) }))).status, 403);
});

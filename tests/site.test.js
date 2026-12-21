import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { useDatabase } from '../lib/db.js';
import { check, TOPICS, LEVELS, HOURS } from '../lib/fields.js';
import { POST as apply } from '../api/apply.js';
import * as admin from '../api/applications.js';

const site = 'https://site.test', password = 'local-test-password-only';
const db = new PGlite();
useDatabase(async (t, p) => (await db.query(t, p)).rows);
process.env.ADMIN_PASSWORD = password;
const person = extra => ({ id: crypto.randomUUID(), kind: 'apply', name: 'Test Person', email: 'test@example.com', topics: ['ai'], level: 'new', format: 'one', hours: '5', goal: 'Build a search tool', agree: true, ...extra });
const send = (body, headers = {}) => apply(new Request(site + '/api/apply', { method: 'POST', headers: { origin: site, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.10', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const auth = p => ({ authorization: 'Basic ' + Buffer.from('me:' + p).toString('base64') });
const rows = async () => (await db.query('SELECT * FROM applications')).rows;
const see = (path = '/applications', headers = auth(password)) => admin.GET(new Request(site + path, { headers }));
const clear = async () => { await see(); await db.query('DELETE FROM applications'); await db.query('DELETE FROM application_rate_limits'); };

test('the page offers the same choices the server accepts', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const [name, options] of Object.entries({ topics: TOPICS, level: LEVELS, hours: HOURS })) {
    const found = [...html.matchAll(new RegExp(`name="${name}" value="([^"]+)"[^>]*><span>([^<]+)`, 'g'))].map(m => [m[1], m[2]]);
    assert.deepEqual(Object.fromEntries(found), Object.fromEntries(Object.entries(options)));
  }
});
test('applications and interest are stored once', async () => {
  await clear();
  const p = person();
  assert.equal((await send(p)).status, 200); assert.equal((await send(p)).status, 200);
  assert.equal((await send(person({ kind: 'interest', level: undefined, format: undefined, hours: undefined, goal: '' }))).status, 200);
  assert.equal((await rows()).length, 2);
});
test('interest can be just a name, an email and consent', async () => {
  await clear();
  const quick = { id: crypto.randomUUID(), kind: 'interest', name: 'Quick Person', email: 'quick@example.com', topics: [], goal: '', agree: true };
  assert.equal((await send(quick)).status, 200);
  assert.deepEqual((await rows()).map(r => [r.kind, r.email, r.topics]), [['interest', 'quick@example.com', []]]);
  assert.deepEqual(Object.keys(check({ ...quick, agree: false }).errors), ['agree']);
  assert.ok(check(person({ topics: [], other: '' })).errors.topics, 'an application still needs a topic');
});
test('incomplete or invalid answers are refused', () => {
  assert.deepEqual(Object.keys(check({ kind: 'apply', id: crypto.randomUUID() }).errors).sort(), ['agree', 'email', 'goal', 'hours', 'level', 'name', 'topics']);
  for (const bad of [{ link: 'javascript:alert(1)' }, { topics: ['toString'] }, { level: 'constructor' }, { email: 'a@b' }, { goal: 'x'.repeat(1501) }, { agree: 'yes' }]) assert.ok(check(person(bad)).errors, JSON.stringify(bad));
  for (const bad of [null, [], 'x', 4]) assert.ok(check(bad).errors);
});
test('other sites, bots, bad JSON and floods are stopped', async () => {
  await clear();
  assert.equal((await send(person(), { origin: 'https://evil.test' })).status, 403);
  assert.equal((await send(person(), { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await send('{')).status, 400);
  assert.equal((await send('null')).status, 422);
  assert.equal((await send(person({ goal: 'x'.repeat(21000) }))).status, 413);
  assert.equal((await send(person({ website: 'spam' }))).status, 200);
  assert.equal((await rows()).length, 0);
  for (let i = 0; i < 60; i++) await send(person());
  assert.equal((await send(person())).status, 429);
});
test('only the password opens the applications', async () => {
  assert.equal((await see('/applications', {})).status, 401);
  assert.equal((await see('/applications', auth('wrong'))).status, 401);
  assert.equal((await see('/applications?format=csv', {})).status, 401);
  process.env.ADMIN_PASSWORD = 'short'; assert.equal((await see('/applications', auth('short'))).status, 503);
  delete process.env.ADMIN_PASSWORD; assert.equal((await see('/applications', auth(''))).status, 503);
  process.env.ADMIN_PASSWORD = password; assert.equal((await see()).status, 200);
});
test('hostile answers stay harmless on the page and in the spreadsheet', async () => {
  await clear(); await send(person({ name: '<script>alert(1)</script>', goal: '=HYPERLINK("x")' }));
  const html = await (await see()).text(); assert.ok(!html.includes('<script>')); assert.ok(html.includes('&#60;script'));
  assert.ok((await (await see('/applications?format=csv')).text()).includes(`"'=HYPERLINK(""x"")"`));
});
test('deleting needs the password and this site; old answers expire', async () => {
  await clear(); const p = person(); await send(p);
  const del = headers => admin.POST(new Request(site + '/applications', { method: 'POST', headers, body: new URLSearchParams({ id: p.id }) }));
  assert.equal((await del({ origin: site })).status, 401);
  assert.equal((await del({ origin: 'https://evil.test', ...auth(password) })).status, 403);
  assert.equal((await rows()).length, 1);
  assert.equal((await del({ origin: site, ...auth(password) })).status, 303); assert.equal((await rows()).length, 0);
  await send(person()); await db.query("UPDATE applications SET created_at = now() - interval '13 months'");
  await see(); assert.equal((await rows()).length, 0);
});
test('a database failure is reported, not hidden', async () => {
  useDatabase(async () => { throw new Error('down'); });
  const error = console.error; console.error = () => {};
  try { const r = await send(person()); assert.equal(r.status, 500); assert.match((await r.json()).message, /not saved/); }
  finally { console.error = error; useDatabase(async (t, p) => (await db.query(t, p)).rows); }
});
test('feedback is stored with the quote permission the person chose', async () => {
  await clear();
  const fb = extra => ({ id: crypto.randomUUID(), kind: 'feedback', name: 'Ada Lovelace', email: 'ada@example.com', goal: 'The review found a leak in my test split.', agree: true, ...extra });
  assert.equal((await send(fb({ quote: true }))).status, 200);
  assert.equal((await send(fb({ quote: 'yes' }))).status, 200);
  assert.deepEqual((await rows()).map(r => [r.kind, r.quote]).sort((a, b) => a[1] - b[1]), [['feedback', false], ['feedback', true]]);
  assert.ok(check(fb({ goal: '' })).errors.goal, 'feedback needs some text');
  assert.equal(check({ ...person(), quote: true }).value.quote, false, 'only feedback carries a quote permission');
  const html = await (await see('/applications?kind=feedback')).text();
  assert.ok(html.includes('Yes, first name only') && html.includes('2 matches'));
});

test('an application is stored as one to one without asking for a format', () => {
  const { value } = check({ id: crypto.randomUUID(), kind: 'apply', name: 'A', email: 'a@example.com', topics: ['ai'], level: 'new', hours: '5', goal: 'Build', agree: true });
  assert.equal(value.format, 'one');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('name="format"'), 'the page no longer shows a format choice');
});
test('every public page has a canonical link and sharing tags', () => {
  for (const page of ['index', 'privacy', 'feedback', 'sample-review', 'articles/reranker', 'articles/five-checks']) {
    const html = readFileSync(new URL(`../public/${page}.html`, import.meta.url), 'utf8');
    for (const tag of ['rel="canonical"', 'property="og:title"', 'property="og:description"', 'property="og:url"', 'property="og:type"', 'property="og:image"'])
      assert.ok(html.includes(tag), `${page} has ${tag}`);
  }
});

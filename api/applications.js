import { createHash, timingSafeEqual } from 'node:crypto';
import { list, remove } from '../lib/db.js';
import { TOPICS, LEVELS, FORMATS, HOURS } from '../lib/fields.js';
import { sameOrigin } from '../lib/origin.js';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hash = s => createHash('sha256').update(s).digest();

function refuse(request) {
  const password = process.env.ADMIN_PASSWORD || '';
  if (password.length < 16) return new Response('Set ADMIN_PASSWORD to at least 16 characters first.', { status: 503, headers: HEADERS });
  const [scheme, code = ''] = (request.headers.get('authorization') || '').split(' ');
  const given = Buffer.from(code, 'base64').toString();
  // The user name is ignored; only the password matters.
  if (scheme.toLowerCase() === 'basic' && given.includes(':') && timingSafeEqual(hash(given.slice(given.indexOf(':') + 1)), hash(password))) return null;
  return new Response('Sign in to see applications.', { status: 401, headers: { ...HEADERS, 'WWW-Authenticate': 'Basic realm="Applications", charset="UTF-8"' } });
}
const topics = r => [...r.topics.map(t => TOPICS[t] || t), r.other].filter(Boolean).join(', ');
const format = value => ({ ...FORMATS, group: 'Small group', either: 'Either' })[value] || value || '';
const when = r => new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

function csv(rows) {
  // A leading quote mark stops spreadsheets running an answer as a formula.
  const cell = v => { const s = String(v ?? ''); return `"${(/^[\s]*[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const lines = [['Received', 'Type', 'Name', 'Email', 'Topics', 'Level', 'Format', 'Hours a week', 'Goal', 'Link'],
    ...rows.map(r => [when(r), r.kind === 'apply' ? 'Application' : 'Interest', r.name, r.email, topics(r), LEVELS[r.level], format(r.format), HOURS[r.hours], r.goal, r.link])];
  return '﻿' + lines.map(l => l.map(cell).join(',')).join('\r\n');
}
function page(rows) {
  const n = kind => rows.filter(r => r.kind === kind).length;
  const items = rows.map(r => `<article><h2>${esc(r.name)}</h2><p class="meta">${r.kind === 'apply' ? 'Applied' : 'Interested'} on ${when(r)}</p>
<dl><dt>Email</dt><dd><a href="mailto:${esc(encodeURIComponent(r.email).replace('%40', '@'))}">${esc(r.email)}</a></dd><dt>Topics</dt><dd>${esc(topics(r))}</dd>
${r.kind === 'apply' ? `<dt>Level</dt><dd>${esc(LEVELS[r.level])}</dd><dt>Format</dt><dd>${esc(format(r.format))}</dd><dt>Hours a week</dt><dd>${esc(HOURS[r.hours])}</dd>` : ''}
${r.goal ? `<dt>${r.kind === 'apply' ? 'Goal' : 'Note'}</dt><dd class="long">${esc(r.goal)}</dd>` : ''}${r.link ? `<dt>Link</dt><dd><a rel="noreferrer noopener" href="${esc(r.link)}">${esc(r.link)}</a></dd>` : ''}</dl>
<details><summary>Delete</summary><form method="post" action="/applications"><input type="hidden" name="id" value="${esc(r.id)}"><p>This permanently deletes what ${esc(r.name)} sent.</p><button>Delete permanently</button></form></details></article>`).join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Applications</title><link rel="stylesheet" href="/styles.css"></head>
<body class="inbox"><main><h1>Applications</h1><p>${n('apply')} applied, ${n('interest')} interested.</p>${rows.length ? `<p><a href="/applications?format=csv" download>Download as a spreadsheet (CSV)</a></p>${items}` : '<p>Nothing yet. New applications will appear here when you reload the page.</p>'}</main></body></html>`;
}

export async function GET(request) {
  const refused = refuse(request); if (refused) return refused;
  const rows = await list();
  if (new URL(request.url).searchParams.get('format') === 'csv')
    return new Response(csv(rows), { headers: { ...HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="applications.csv"' } });
  return new Response(page(rows), { headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
}
export async function POST(request) {
  const refused = refuse(request); if (refused) return refused;
  if (!sameOrigin(request)) return new Response('Use the button on the applications page.', { status: 403, headers: HEADERS });
  const id = String((await request.formData()).get('id') || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('That entry was not found.', { status: 400, headers: HEADERS });
  await remove(id);
  return new Response(null, { status: 303, headers: { ...HEADERS, Location: '/applications' } });
}

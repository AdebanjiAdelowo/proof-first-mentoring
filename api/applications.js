import { createHash, timingSafeEqual } from 'node:crypto';
import { list, counts, remove, setStatus, publish, unpublish, STATUSES, PAGE_SIZE } from '../lib/db.js';
import { TOPICS, LEVELS, FORMATS, HOURS } from '../lib/fields.js';
import { sameOrigin } from '../lib/origin.js';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hash = s => createHash('sha256').update(s).digest();
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
const KIND = { apply: 'Enquiry', interest: 'Update list', feedback: 'Feedback' };
const when = r => new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** Reads the filters from a URL, keeping only values the page understands. */
function filters(url) {
  const p = url.searchParams, status = p.get('status') || '', kind = p.get('kind') || '';
  return {
    status: Object.hasOwn(STATUSES, status) ? status : '',
    kind: ['apply', 'interest', 'feedback'].includes(kind) ? kind : '',
    q: (p.get('q') || '').trim().slice(0, 100),
    page: Math.min(Math.max(parseInt(p.get('page'), 10) || 1, 1), 10000),
  };
}
const query = (f, extra = {}) => {
  const p = new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([k, v]) => v && !(k === 'page' && v === 1)));
  return p.size ? '?' + p : '';
};

function csv(rows) {
  // A leading quote mark stops spreadsheets running an answer as a formula.
  const cell = v => { const s = String(v ?? ''); return `"${(/^[\s]*[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const lines = [['Received', 'Type', 'Status', 'Name', 'Email', 'Topics', 'Level', 'Format', 'Hours a week', 'Goal', 'Link', 'May quote'],
    ...rows.map(r => [when(r), KIND[r.kind] || r.kind, STATUSES[r.status] || r.status, r.name, r.email, topics(r), LEVELS[r.level], format(r.format), HOURS[r.hours], r.goal, r.link, r.kind === 'feedback' ? (r.quote ? 'Yes, first name only' : 'No') : ''])];
  return '﻿' + lines.map(l => l.map(cell).join(',')).join('\r\n');
}

/** The publish controls for one piece of feedback, or the reason it can't be published. */
function share(r, back) {
  const form = (action, label, note) => `<form class="share" method="post" action="/applications"><input type="hidden" name="action" value="${action}"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="back" value="${esc(back)}"><button>${label}</button> <span class="meta">${note}</span></form>`;
  if (r.published_at) return form('unpublish', 'Unpublish', 'Removes it from the site within a minute.');
  if (!r.quote) return '<p class="meta">Can’t be published: they didn’t allow a quote.</p>';
  if (!r.is_client) return '<p class="meta">Can’t be published yet: mark their enquiry (same email) as Client first.</p>';
  return form('publish', 'Publish on the site', `Shows this text with “${esc(r.name.trim().split(/\s+/)[0])}” only.`);
}

function page(rows, f, tally) {
  const total = rows[0]?.total || 0, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const back = '/applications' + query(f);
  const option = (value, label, current) => `<option value="${value}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
  const items = rows.map(r => `<article><h2>${esc(r.name)}</h2><p class="meta">${KIND[r.kind] || esc(r.kind)} · ${when(r)} · <strong>${esc(STATUSES[r.status] || r.status)}</strong></p>
<dl><dt>Email</dt><dd><a href="mailto:${esc(encodeURIComponent(r.email).replace('%40', '@'))}">${esc(r.email)}</a></dd>${topics(r) ? `<dt>Topics</dt><dd>${esc(topics(r))}</dd>` : ''}
${r.kind === 'apply' ? `<dt>Level</dt><dd>${esc(LEVELS[r.level])}</dd><dt>Format</dt><dd>${esc(format(r.format))}</dd><dt>Hours a week</dt><dd>${esc(HOURS[r.hours])}</dd>` : ''}
${r.kind === 'feedback' ? `<dt>May quote</dt><dd>${r.quote ? 'Yes, first name only' : 'No'}</dd><dt>On the site</dt><dd>${r.published_at ? 'Yes, since ' + when({ created_at: r.published_at }) : 'No'}</dd>` : ''}${r.goal ? `<dt>${({ apply: 'Project', feedback: 'Feedback' })[r.kind] || 'Note'}</dt><dd class="long">${esc(r.goal)}</dd>` : ''}${r.link ? `<dt>Link</dt><dd><a rel="noreferrer noopener" href="${esc(r.link)}">${esc(r.link)}</a></dd>` : ''}</dl>
${r.kind === 'feedback' ? share(r, back) : ''}
<form class="status-form" method="post" action="/applications"><input type="hidden" name="action" value="status"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="back" value="${esc(back)}">
<label for="s-${esc(r.id)}">Status</label><select id="s-${esc(r.id)}" name="status">${Object.entries(STATUSES).map(([k, v]) => option(k, v, r.status)).join('')}</select><button>Save</button></form>
<details><summary>Delete</summary><form method="post" action="/applications"><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="back" value="${esc(back)}"><p>This permanently deletes what ${esc(r.name)} sent.</p><button class="danger">Delete permanently</button></form></details></article>`).join('\n');
  const summary = Object.entries(STATUSES).map(([k, v]) => `${esc(v)}: ${tally[k] || 0}`).join(' · ');
  const nav = pages > 1 ? `<nav class="pager" aria-label="Pages">${f.page > 1 ? `<a href="/applications${query(f, { page: f.page - 1 })}">Newer</a>` : ''}<span>Page ${f.page} of ${pages}</span>${f.page < pages ? `<a href="/applications${query(f, { page: f.page + 1 })}">Older</a>` : ''}</nav>` : '';
  const filtered = f.status || f.kind || f.q;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Applications</title><link rel="stylesheet" href="/styles.css"></head>
<body class="inbox"><main><h1>Applications</h1><p>${summary}</p>
<form class="filters" method="get" action="/applications" role="search"><div><label for="q">Search name, email or text</label><input id="q" name="q" type="search" value="${esc(f.q)}" maxlength="100"></div>
<div><label for="status">Status</label><select id="status" name="status">${option('', 'Any', f.status)}${Object.entries(STATUSES).map(([k, v]) => option(k, v, f.status)).join('')}</select></div>
<div><label for="kind">Type</label><select id="kind" name="kind">${option('', 'Any', f.kind)}${option('apply', 'Enquiry', f.kind)}${option('interest', 'Update list', f.kind)}${option('feedback', 'Feedback', f.kind)}</select></div><button>Show</button>${filtered ? ' <a href="/applications">Clear</a>' : ''}</form>
<p>${total} ${total === 1 ? 'match' : 'matches'}.${total ? ` <a href="/applications${query({ ...f, page: 1 }, { format: 'csv' })}" download>Download these as a spreadsheet (CSV)</a>` : ''}</p>
${total ? items : `<p>${filtered ? 'Nothing matches these filters.' : 'Nothing yet. New applications will appear here when you reload the page.'}</p>`}${nav}</main></body></html>`;
}

export async function GET(request) {
  const refused = refuse(request); if (refused) return refused;
  const url = new URL(request.url), f = filters(url);
  if (url.searchParams.get('format') === 'csv')
    return new Response(csv(await list({ ...f, page: undefined })), { headers: { ...HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="applications.csv"' } });
  return new Response(page(await list(f), f, await counts()), { headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
}
export async function POST(request) {
  const refused = refuse(request); if (refused) return refused;
  if (!sameOrigin(request)) return new Response('Use the buttons on the applications page.', { status: 403, headers: HEADERS });
  const form = await request.formData(), id = String(form.get('id') || ''), action = String(form.get('action') || 'delete');
  if (!ID.test(id)) return new Response('That entry was not found.', { status: 400, headers: HEADERS });
  if (action === 'status') {
    const status = String(form.get('status') || '');
    if (!Object.hasOwn(STATUSES, status)) return new Response('Choose one of the listed statuses.', { status: 400, headers: HEADERS });
    await setStatus(id, status);
  } else if (action === 'publish') {
    if (!await publish(id)) return new Response('Only feedback that allows a quote, from someone whose enquiry is marked Client, can be published.', { status: 409, headers: HEADERS });
  } else if (action === 'unpublish') await unpublish(id);
  else if (action === 'delete') await remove(id);
  else return new Response('Unknown action.', { status: 400, headers: HEADERS });
  // Only ever return to the applications page itself.
  const back = String(form.get('back') || '');
  const location = /^\/applications(\?[\w=&%+.-]*)?$/.test(back) ? back : '/applications';
  return new Response(null, { status: 303, headers: { ...HEADERS, Location: location } });
}

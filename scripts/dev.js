// Local copy of the site with a real Postgres engine. Run: ADMIN_PASSWORD=... npm run dev
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { useDatabase } from '../lib/db.js';
import * as apply from '../api/apply.js';
import * as applications from '../api/applications.js';
import * as quotes from '../api/quotes.js';

const memory = process.argv.includes('--memory');
if (!memory) await mkdir('.data', { recursive: true });
const db = new PGlite(memory ? undefined : '.data/pg');
useDatabase(async (t, p) => (await db.query(t, p)).rows);
const headers = Object.fromEntries(JSON.parse(await readFile('vercel.json')).headers[0].headers.map(h => [h.key, h.value]));
const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain', png: 'image/png' };
const port = Number(process.env.PORT || 8770);

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const handler = { '/api/apply': apply, '/applications': applications, '/api/quotes': quotes }[url.pathname]?.[req.method];
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (handler) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handler(new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  const path = url.pathname === '/' ? 'index.html' : /\.\w+$/.test(url.pathname) ? url.pathname.slice(1) : url.pathname.slice(1) + '.html';
  try { const f = await readFile(new URL('../public/' + path, import.meta.url)); res.writeHead(200, { 'Content-Type': types[path.split('.').pop()] || 'application/octet-stream' }); res.end(f); }
  catch { res.writeHead(404, { 'Content-Type': types.html }); res.end(await readFile('public/404.html')); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));

import { createHmac } from 'node:crypto';
import { check } from '../lib/fields.js';
import { add, allowSubmission, recentCount } from '../lib/db.js';
import { notify } from '../lib/email.js';
import { sameOrigin } from '../lib/origin.js';

export const PER_SOURCE_PER_HOUR = 5;
export const TOTAL_PER_HOUR = 60;
const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** A keyed hash, so a stored value cannot be turned back into an IP address by trying them all. */
function sourceKey(request) {
  const forwarded = request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || '';
  const ip = forwarded.split(',')[0].trim().slice(0, 100) || 'unknown';
  const secret = process.env.RATE_LIMIT_SECRET || process.env.ADMIN_PASSWORD || '';
  if (!secret) console.warn('RATE_LIMIT_SECRET is not set; source hashes are not keyed.');
  return createHmac('sha256', secret).update(ip).digest('hex');
}

export async function POST(request) {
  if (!sameOrigin(request) || !(request.headers.get('content-type') || '').startsWith('application/json')) return reply(403, { message: 'Send this from the form on the site.' });
  if (Number(request.headers.get('content-length')) > 20000) return reply(413, { message: 'That is too long to send.' });
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return reply(413, { message: 'That is too long to send.' });
    body = JSON.parse(raw);
  } catch { return reply(400, { message: 'The form could not be read. Reload the page and try again.' }); }
  // Hidden from people; only automated senders fill it in.
  if (body?.website) return reply(200, { ok: true });
  const { errors, value } = check(body);
  if (errors) return reply(422, { errors });
  let stored;
  try {
    if (await recentCount() >= TOTAL_PER_HOUR) return reply(429, { message: 'The form is very busy. Wait an hour and send it again.' });
    if (!await allowSubmission(sourceKey(request), PER_SOURCE_PER_HOUR)) return reply(429, { message: 'You have sent several forms recently. Wait an hour and try again.' });
    stored = await add(value);
  } catch (e) {
    console.error('Could not save an application:', e.code || e.name);
    return reply(500, { message: 'Your form was not saved. Your answers are still here, so try again in a minute.' });
  }
  // A repeated send of the same form is stored once and emailed once.
  if (!stored) return reply(200, { ok: true, receipt: 'repeat' });
  const sent = await notify(value);
  return reply(200, { ok: true, receipt: sent.applicant });
}

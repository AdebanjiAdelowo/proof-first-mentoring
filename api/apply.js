import { check } from '../lib/fields.js';
import { add, recentCount } from '../lib/db.js';
import { sameOrigin } from '../lib/origin.js';

const MAX_PER_HOUR = 60;
const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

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
  try {
    if (await recentCount() >= MAX_PER_HOUR) return reply(429, { message: 'The form is very busy. Wait an hour and send it again.' });
    await add(value);
  } catch (e) {
    console.error('Could not save an application:', e.code || e.name);
    return reply(500, { message: 'Your form was not saved. Your answers are still here, so try again in a minute.' });
  }
  return reply(200, { ok: true });
}

import { check } from '../lib/fields.js';
import { add, allowSubmission } from '../lib/db.js';
import { sameOrigin } from '../lib/origin.js';

const MAX_PER_HOUR = 5;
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
    const forwarded = request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || 'unknown';
    const clientIp = forwarded.split(',')[0].trim().slice(0, 100) || 'unknown';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clientIp));
    const ipHash = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
    if (!await allowSubmission(ipHash, MAX_PER_HOUR)) return reply(429, { message: 'You have sent several forms recently. Please wait before trying again.' });
    await add(value);
  } catch (e) {
    console.error('Could not save an application:', e.code || e.name);
    return reply(500, { message: 'Your form was not saved. Your answers are still here, so try again in a minute.' });
  }
  await sendEmailNotifications(value);
  return reply(200, { ok: true });
}

async function sendEmailNotifications(value) {
  const { RESEND_API_KEY, NOTIFICATION_EMAIL, EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !NOTIFICATION_EMAIL || !EMAIL_FROM) {
    console.warn('Email notifications are disabled: configure RESEND_API_KEY, NOTIFICATION_EMAIL and EMAIL_FROM.');
    return;
  }
  const lines = [
    `Type: ${value.kind}`, `Name: ${value.name}`, `Email: ${value.email}`,
    `Topics: ${value.topics.join(', ') || 'Not specified'}`,
    `Experience: ${value.level || 'Not specified'}`, `Weekly time: ${value.hours || 'Not specified'}`,
    `Project link: ${value.link || 'Not supplied'}`, '', 'Message:', value.goal || 'No additional message'
  ].join(String.fromCharCode(10));
  const send = async (to, subject, text) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text })
    });
    if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
  };
  const outcomes = await Promise.allSettled([
    send(NOTIFICATION_EMAIL, `New Proof-First ${value.kind} form: ${value.name}`, lines),
    send(value.email, 'We received your Proof-First message', value.kind === 'interest'
      ? 'Thanks for registering interest in Proof-First Mentoring. Your details have been received. I will email you when there is an update. You can reply to this email if you have a question.'
      : 'Thanks for contacting Proof-First Mentoring. I have received your project-review enquiry and will reply to the email address you provided.')
  ]);
  outcomes.forEach((result, index) => {
    if (result.status === 'rejected') console.error(index === 0 ? 'Owner notification email failed' : 'Applicant confirmation email failed', result.reason?.message || 'unknown error');
  });
}

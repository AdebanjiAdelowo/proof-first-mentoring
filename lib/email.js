import { TOPICS, LEVELS, HOURS } from './fields.js';

const NL = String.fromCharCode(10);
const TIMEOUT_MS = 8000;
const SITE_URL = 'https://proof-first-mentoring.vercel.app';

/** True when all three Resend settings are present. */
export function emailConfigured(env = process.env) {
  return !!(env.RESEND_API_KEY && env.NOTIFICATION_EMAIL && env.EMAIL_FROM);
}

function ownerText(v, env) {
  const topics = [...v.topics.map(t => TOPICS[t] || t), v.other].filter(Boolean).join(', ');
  return [
    ({ interest: 'Someone joined the update list.', feedback: 'Someone left feedback on a review.' })[v.kind] || 'A new project-review enquiry arrived.',
    '', `Name: ${v.name}`, `Email: ${v.email}`, `Topics: ${topics || 'Not given'}`,
    ...(v.kind === 'apply' ? [`Level: ${LEVELS[v.level] || 'Not given'}`, `Weekly time: ${HOURS[v.hours] || 'Not given'}`, `Project link: ${v.link || 'Not given'}`] : []),
    ...(v.kind === 'feedback' ? [`May quote on the site: ${v.quote ? 'yes, first name only' : 'no'}`] : []),
    '', ({ interest: 'Note:', feedback: 'Feedback:' })[v.kind] || 'Project and problem:', v.goal || 'None',
    '', `Read and manage it at ${(env.SITE_URL || SITE_URL).replace(/\/+$/, '')}/applications`,
  ].join(NL);
}

// The applicant's own words are never echoed back, so the receipt cannot carry someone else's text.
const RECEIPT = {
  apply: ['I received your project-review enquiry',
    'Thank you for contacting Proof-First Mentoring. I have received your project-review enquiry and will reply to this email address.' + NL + NL +
    'Nothing has been booked or charged. If it looks like a fit, I will send the proposed scope, timing and full price before you decide.' + NL + NL +
    'If you did not send this, you can ignore this email.' + NL + NL + 'Adebanji Adelowo'],
  interest: ['You are on the Proof-First Mentoring update list',
    'Thank you for registering interest in Proof-First Mentoring. I will email you when the pilot opens or there is news.' + NL + NL +
    'To be removed from the list, reply to this email and say so.' + NL + NL +
    'If you did not sign up, you can ignore this email.' + NL + NL + 'Adebanji Adelowo'],
  feedback: ['Thank you for your feedback',
    'Thank you for taking the time to tell me how the review went. I read every reply.' + NL + NL +
    'I will only quote you on the site if you said I could, and then only with your first name. To change your mind, reply to this email.' + NL + NL +
    'If you did not send this, you can ignore this email.' + NL + NL + 'Adebanji Adelowo'],
};

async function send(env, message) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, ...message }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`provider returned ${response.status}`);
  const body = await response.json().catch(() => ({}));
  if (!body.id) throw new Error('provider did not confirm the message');
  return body.id;
}

/**
 * Sends the owner notification and the applicant receipt.
 * Returns { owner, applicant }, each 'sent', 'failed' or 'off'. 'sent' only when Resend returned a message id.
 * Logs name which email failed and why, never who it was for.
 */
export async function notify(v, env = process.env) {
  if (!emailConfigured(env)) {
    console.warn('Email is off: set RESEND_API_KEY, NOTIFICATION_EMAIL and EMAIL_FROM.');
    return { owner: 'off', applicant: 'off' };
  }
  const [subject, text] = RECEIPT[v.kind];
  // SEND_RECEIPTS=false: notify the owner only (e.g. while Resend has no verified domain and can only reach the owner).
  const receipts = env.SEND_RECEIPTS !== 'false';
  const [owner, applicant] = await Promise.allSettled([
    send(env, { to: [env.NOTIFICATION_EMAIL], reply_to: v.email, subject: `${({ interest: 'Update list', feedback: 'Feedback' })[v.kind] || 'Project-review enquiry'}: ${v.name.slice(0, 60)}`, text: ownerText(v, env) }),
    receipts ? send(env, { to: [v.email], reply_to: env.NOTIFICATION_EMAIL, subject, text }) : Promise.resolve('off'),
  ]);
  const outcome = (result, label) => {
    if (result.status === 'fulfilled') return result.value === 'off' ? 'off' : 'sent';
    console.error(`${label} email failed:`, result.reason?.name === 'TimeoutError' ? 'timed out' : result.reason?.message || 'unknown error');
    return 'failed';
  };
  return { owner: outcome(owner, 'Owner notification'), applicant: outcome(applicant, 'Applicant receipt') };
}

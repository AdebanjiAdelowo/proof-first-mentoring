// The form's choices and limits. tests/ checks that public/index.html offers the same ones.
export const TOPICS = { ai: 'AI engineering', ml: 'Machine learning', sci: 'Scientific machine learning', maths: 'Maths for machine learning', python: 'Python and data' };
export const LEVELS = { new: 'New to this', some: 'Some courses or small projects', work: 'I use it in my work or research' };
export const FORMATS = { one: 'One to one' };
export const HOURS = { 5: 'Up to 5 hours', 10: '6 to 10 hours', 15: 'More than 10 hours' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/;
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const text = v => typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : '';

/** Returns { errors } keyed by field name, or { value } ready to store. */
export function check(input) {
  const b = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const errors = {};
  const apply = b.kind === 'apply', feedback = b.kind === 'feedback';
  if (!apply && !feedback && b.kind !== 'interest') errors.kind = 'Choose whether you are applying or just interested.';
  if (!UUID.test(text(b.id))) errors.form = 'Reload the page and try again.';
  const v = {
    id: text(b.id), kind: b.kind, name: text(b.name), email: text(b.email),
    topics: Array.isArray(b.topics) ? [...new Set(b.topics)] : [], other: text(b.other),
    level: null, format: null, hours: null, goal: text(b.goal), link: null,
    // Feedback only: may this be quoted on the site, with the first name only?
    quote: feedback && b.quote === true,
  };
  if (feedback) { v.topics = []; v.other = ''; if (!v.goal) errors.goal = 'Write a few words about the review.'; }
  if (!v.name) errors.name = 'Enter your name.';
  else if (v.name.length > 100) errors.name = 'Use 100 characters or fewer.';
  if (v.email.length > 254 || !EMAIL.test(v.email)) errors.email = 'Enter an email address like name@example.com.';
  if (v.other.length > 200) errors.other = 'Use 200 characters or fewer.';
  // Interest can be just a name and email; an application needs at least one topic.
  if (v.topics.some(t => !own(TOPICS, t)) || (apply && !v.topics.length && !v.other)) errors.topics = 'Pick at least one topic, or write your own.';
  if (v.goal.length > 1500) errors.goal = 'Use 1,500 characters or fewer.';
  if (apply) {
    if (!v.goal) errors.goal = 'Say what you want to be able to do.';
    for (const [key, options, message] of [['level', LEVELS, 'Choose where you are now.'], ['hours', HOURS, 'Choose your weekly hours.']]) {
      if (own(options, b[key])) v[key] = b[key]; else errors[key] = message;
    }
    // One to one is the only format offered, so the page no longer asks.
    v.format = 'one';
    const link = text(b.link);
    if (link) {
      let url; try { url = new URL(link); } catch {}
      if (link.length <= 500 && url && ['http:', 'https:'].includes(url.protocol)) v.link = url.href;
      else errors.link = 'Enter a full link starting with https://';
    }
  }
  if (b.agree !== true) errors.agree = 'Tick this so I can reply to you.';
  return Object.keys(errors).length ? { errors } : { value: v };
}

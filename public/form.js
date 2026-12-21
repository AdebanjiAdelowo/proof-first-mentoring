(() => {
const form = document.querySelector('.apply form'), $ = s => document.querySelector(s);
// Only claim an email went out when the server says the provider accepted it.
const receiptNote = receipt => receipt === 'sent' ? ' A confirmation email is on its way.' : '';
const tabs = [...document.querySelectorAll('[data-topic]')], boxes = [...form.elements.topics];
const send = form.querySelector('.send'), status = $('#status');
let id = crypto.randomUUID();
form.hidden = false;

function syncTopics() {
  tabs.forEach(t => t.setAttribute('aria-pressed', boxes.find(b => b.value === t.dataset.topic).checked));
  const n = boxes.filter(b => b.checked).length;
  $('#tear').textContent = n ? `${n} ${n === 1 ? 'topic' : 'topics'} picked. I’ve added them to the form.` : 'Pick any topics that interest you and I’ll add them to the form for you.';
  $('#next').hidden = !n;
  document.querySelectorAll('[data-choose]').forEach(b => {
    const on = boxes.find(x => x.value === b.dataset.choose).checked;
    b.dataset.on = on;
  });
}
function syncKind() {
  const interest = form.elements.kind.value === 'interest';
  form.querySelectorAll('[data-apply]').forEach(e => {
    e.hidden = interest;
    e.querySelectorAll('input,textarea,select').forEach(control => { control.disabled = interest; });
  });
  form.querySelectorAll('[data-interest]').forEach(e => { e.hidden = !interest; });
  form.querySelectorAll('[data-consent-apply]').forEach(e => { e.hidden = interest; });
  form.querySelectorAll('[data-consent-interest]').forEach(e => { e.hidden = !interest; });
  send.textContent = interest ? 'Register interest' : 'Send message';
}
function setError(name, message) {
  const p = $(`#${name}-error`); if (!p) return;
  p.textContent = message || ''; p.hidden = !message;
  const control = $(`#${name}`);
  if (control.matches('input,textarea')) message ? control.setAttribute('aria-invalid', 'true') : control.removeAttribute('aria-invalid');
}
tabs.forEach(t => t.addEventListener('click', () => {
  const box = boxes.find(b => b.value === t.dataset.topic);
  box.checked = !box.checked; setError('topics'); syncTopics();
}));
// "Add to the form" buttons under each topic: tick the topic, then take the person to the form.
document.querySelectorAll('[data-choose]').forEach(b => b.addEventListener('click', () => {
  const box = boxes.find(x => x.value === b.dataset.choose);
  if (!box.checked) { box.checked = true; setError('topics'); syncTopics(); }
  $('#form').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('#form-title').focus({ preventScroll: true });
}));
form.addEventListener('input', e => {
  if (e.target.name === 'topics') syncTopics();
  if (e.target.name === 'kind') syncKind();
  if (e.target.name === 'other') setError('topics');
  if (e.target.name !== 'website') setError(e.target.name);
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (send.disabled) return;
  const data = new FormData(form), body = Object.fromEntries(data);
  Object.assign(body, { id, topics: data.getAll('topics'), agree: form.elements.agree.checked });
  send.disabled = true; status.textContent = 'Sending…';
  let answer = {}, ok = false;
  try {
    const r = await fetch('/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    answer = await r.json(); ok = r.ok;
  } catch { answer = { message: 'Your form was not sent. Check your connection and try again. Your answers are still here.' }; }
  send.disabled = false;
  if (ok) {
    $('#done-text').textContent = (body.kind === 'interest' ? 'You’re on the update list. I’ll email you when I have more details.' : 'I have your project-review enquiry and will reply to the email address you gave.') + receiptNote(answer.receipt);
    form.reset(); id = crypto.randomUUID(); syncTopics(); syncKind(); status.textContent = '';
    form.hidden = true; $('#done').hidden = false;
    const title = $('#form-title'); title.textContent = body.kind === 'interest' ? 'Interest registered' : 'Message sent'; title.focus();
    return;
  }
  const errors = answer.errors || {};
  for (const p of form.querySelectorAll('.error')) setError(p.id.replace('-error', ''), errors[p.id.replace('-error', '')]);
  const first = [...form.querySelectorAll('.error')].find(p => !p.hidden);
  status.textContent = answer.message || errors.form || (first ? 'Some answers need fixing. I’ve moved you to the first one.' : 'Something went wrong. Try again.');
  if (first) $(`#${first.id.replace('-error', '')}`).focus();
});
// The short "keep me informed" form: name, email and consent only.
const quick = $('#quick'), quickSend = quick.querySelector('.send'), quickStatus = quick.querySelector('.status');
let quickId = crypto.randomUUID();
quick.hidden = false;
const quickError = (name, message) => {
  const p = $(`#quick-${name}-error`); if (!p) return;
  p.textContent = message || ''; p.hidden = !message;
  const control = $(`#quick-${name}`);
  if (control.type !== 'checkbox') message ? control.setAttribute('aria-invalid', 'true') : control.removeAttribute('aria-invalid');
};
quick.addEventListener('input', e => { if (e.target.name !== 'website') quickError(e.target.name); });
quick.addEventListener('submit', async event => {
  event.preventDefault();
  if (quickSend.disabled) return;
  const body = { id: quickId, kind: 'interest', name: quick.elements.name.value, email: quick.elements.email.value, topics: [], goal: '', agree: quick.elements.agree.checked, website: quick.elements.website.value };
  quickSend.disabled = true; quickStatus.textContent = 'Sending…';
  let answer = {}, ok = false;
  try {
    const r = await fetch('/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    answer = await r.json(); ok = r.ok;
  } catch { answer = { message: 'That was not sent. Check your connection and try again.' }; }
  quickSend.disabled = false;
  if (ok) {
    quick.hidden = true; quickId = crypto.randomUUID();
    const done = $('.quick-done'); done.textContent = 'You’re on the update list. I’ll email you when the pilot opens or there’s news.' + receiptNote(answer.receipt); done.hidden = false;
    return;
  }
  const errors = answer.errors || {};
  ['name', 'email', 'agree'].forEach(n => quickError(n, errors[n]));
  const first = ['name', 'email', 'agree'].find(n => errors[n]);
  quickStatus.textContent = answer.message || errors.form || (first ? 'Fix the highlighted answer.' : 'Something went wrong. Try again.');
  if (first) $(`#quick-${first}`).focus();
});

// The browser may restore earlier choices when someone comes back to the page.
addEventListener('pageshow', () => { syncTopics(); syncKind(); });
syncTopics(); syncKind();
})();

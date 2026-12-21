(() => {
const form = document.querySelector('#feedback'), $ = s => document.querySelector(s);
const send = form.querySelector('.send'), status = $('#status');
let id = crypto.randomUUID();
form.hidden = false;
const setError = (name, message) => {
  const p = $(`#${name}-error`); if (!p) return;
  p.textContent = message || ''; p.hidden = !message;
  const control = $(`#${name}`);
  if (control.type !== 'checkbox') message ? control.setAttribute('aria-invalid', 'true') : control.removeAttribute('aria-invalid');
};
form.addEventListener('input', e => { if (e.target.name !== 'website') setError(e.target.name); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (send.disabled) return;
  const f = form.elements;
  const body = { id, kind: 'feedback', name: f.name.value, email: f.email.value, goal: f.goal.value, topics: [], quote: f.quote.checked, agree: f.agree.checked, website: f.website.value };
  send.disabled = true; status.textContent = 'Sending…';
  let answer = {}, ok = false;
  try {
    const r = await fetch('/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    answer = await r.json(); ok = r.ok;
  } catch { answer = { message: 'Your feedback was not sent. Check your connection and try again. Your answers are still here.' }; }
  send.disabled = false;
  if (ok) {
    form.hidden = true; id = crypto.randomUUID();
    const done = $('#done'); done.textContent = 'Thank you. I have your feedback.' + (answer.receipt === 'sent' ? ' A confirmation email is on its way.' : ''); done.hidden = false; done.focus();
    return;
  }
  const errors = answer.errors || {};
  ['name', 'email', 'goal', 'agree'].forEach(n => setError(n, errors[n]));
  const first = ['name', 'email', 'goal', 'agree'].find(n => errors[n]);
  status.textContent = answer.message || errors.form || (first ? 'Some answers need fixing. I’ve moved you to the first one.' : 'Something went wrong. Try again.');
  if (first) $(`#${first}`).focus();
});
})();

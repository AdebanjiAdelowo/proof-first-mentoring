// Shows the feedback the owner chose to publish. The section stays hidden when there is none.
(async () => {
  const section = document.querySelector('#said');
  if (!section) return;
  let quotes = [];
  try {
    const r = await fetch('/api/quotes');
    if (r.ok) quotes = (await r.json()).quotes || [];
  } catch { return; }
  if (!quotes.length) return;
  const list = section.querySelector('.quotes');
  for (const q of quotes) {
    const figure = document.createElement('figure'), quote = document.createElement('blockquote'), p = document.createElement('p'), who = document.createElement('figcaption');
    p.textContent = q.text; who.textContent = q.name;
    quote.append(p); figure.append(quote, who); list.append(figure);
  }
  section.hidden = false;
  document.querySelectorAll('[data-quotes]').forEach(el => { el.hidden = el.dataset.quotes !== 'some'; });
})();

/* Home and About pages: fills the "Where we work" counts and the About page's competition list from the project list. */
(() => {
  const P = window.PROJECTS || [];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const slug = s => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const n = k => `${k} project${k === 1 ? '' : 's'}`;

  // projects in each region
  document.querySelectorAll('[data-region]').forEach(el => {
    const k = P.filter(p => p.region === el.dataset.region).length;
    el.textContent = k ? n(k) : '';
  });

  // years since the studio started
  document.querySelectorAll('[data-since]').forEach(el => { el.textContent = new Date().getFullYear() - +el.dataset.since; });

  // architecture competitions the studio has entered
  const comp = document.getElementById('competitions');
  if (comp) {
    const list = P.filter(p => /competition/i.test(p.status || ''));
    comp.innerHTML = list.map(p => `<li><a href="projects.html#p=${slug(p.title)}">${esc(p.title)}</a><span>${esc(p.location)} · ${esc(p.year)}</span></li>`).join('')
      || '<li><span>No competitions listed yet.</span></li>';
  }

  // photo wall: one or two photos per project (no text-only cards), shuffled, each row doubled for an endless loop
  const rows = document.querySelectorAll('.wall-row');
  if (rows.length && P.length) {
    const pics = [];
    P.forEach(p => {
      const skip = new Set(Object.keys(p.texts || {}).map(Number));
      (p.images || []).map((src, i) => ({ src, i })).filter(x => !skip.has(x.i + 1)).slice(0, 2)
        .forEach(x => pics.push({ src: x.src, title: p.title }));
    });
    for (let i = pics.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pics[i], pics[j]] = [pics[j], pics[i]]; }
    const per = Math.min(18, Math.ceil(pics.length / rows.length));
    rows.forEach((row, r) => {
      const html = pics.slice(r * per, r * per + per).map(x =>
        `<a href="projects.html#p=${slug(x.title)}"><img src="${esc(x.src)}" alt="${esc(x.title)}" loading="lazy"><span>${esc(x.title)}</span></a>`).join('');
      row.innerHTML = html + html.replace(/<a /g, '<a tabindex="-1" aria-hidden="true" ');
    });
  }

  // client quotes: one at a time, change every 7 seconds
  const quotes = [...document.querySelectorAll('.quotes .voice')];
  const dots = document.querySelector('.quote-dots');
  if (quotes.length > 1 && dots) {
    let at = 0, timer;
    dots.innerHTML = quotes.map((_, i) => `<button type="button" aria-label="Quote ${i + 1}"></button>`).join('');
    const btns = [...dots.children];
    const show = i => { at = i; quotes.forEach((q, k) => q.classList.toggle('on', k === i)); btns.forEach((b, k) => b.classList.toggle('on', k === i)); };
    const run = () => { clearInterval(timer); timer = setInterval(() => show((at + 1) % quotes.length), 7000); };
    btns.forEach((b, i) => b.addEventListener('click', () => { show(i); run(); }));
    show(0); run();
  }
})();

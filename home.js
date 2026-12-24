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

  // photo wall: one or two photos per project (no text-only cards), shuffled, in two endless rows.
  // Every photo is moved on its own: one long moving strip per row is not always drawn on iPhones (a row stayed empty).
  const wall = document.querySelector('.wall');
  const rows = [...document.querySelectorAll('.wall-row')];
  if (wall && rows.length && P.length) {
    const pics = [];
    P.forEach(p => {
      const skip = new Set(Object.keys(p.texts || {}).map(Number));
      (p.images || []).map((src, i) => ({ src: window.uasThumb ? uasThumb(p, i) : src, i })).filter(x => !skip.has(x.i + 1)).slice(0, 2)
        .forEach(x => pics.push({ src: x.src, title: p.title, ratio: ((p.sizes || [])[x.i] || '3x2').replace('x', '/') }));
    });
    for (let i = pics.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pics[i], pics[j]] = [pics[j], pics[i]]; }
    const per = Math.min(matchMedia('(max-width: 760px)').matches ? 10 : 14, Math.ceil(pics.length / rows.length));
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const strips = rows.map((row, r) => {
      const mine = pics.slice(r * per, r * per + per);
      row.innerHTML = mine.map(x =>
        `<a href="projects.html#p=${slug(x.title)}" style="aspect-ratio:${x.ratio}"><img data-src="${esc(x.src)}" alt="${esc(x.title)}" decoding="async"><span>${esc(x.title)}</span></a>`).join('');
      return { row, tiles: [...row.children].map((el, k) => { const [w, h] = mine[k].ratio.split('/'); return { el, ratio: w / h }; }), dir: r % 2 ? 1 : -1, at: 0 };
    });

    let view = 0;
    const place = s => s.tiles.forEach(t => {
      let x = (((t.x + s.at) % s.total) + s.total) % s.total; // round and round
      if (x > s.total - s.widest) x -= s.total; // the one leaving on the left
      const show = x < view && x + t.w > 0;
      if (show) t.el.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
      if (show !== t.show) { t.show = show; t.el.style.visibility = show ? 'visible' : 'hidden'; }
    });
    const measure = () => {
      view = wall.clientWidth;
      const gap = view <= 760 ? 10 : 16;
      strips.forEach(s => {
        const h = s.row.clientHeight;
        let x = 0;
        s.tiles.forEach(t => { t.w = h * t.ratio; t.x = x; x += t.w + gap; });
        s.total = x;
        s.widest = Math.max(...s.tiles.map(t => t.w)) + gap;
        if (still.matches) s.tiles.forEach(t => { t.show = null; t.el.style.transform = t.el.style.visibility = ''; });
        else place(s);
      });
    };
    measure();
    window.addEventListener('resize', measure);
    still.addEventListener('change', measure);

    let ready = false, seen = !('IntersectionObserver' in window), last = 0, running = false;
    const step = now => {
      if (!ready || !seen || still.matches) { running = false; return; }
      const dt = Math.min(50, now - last) / 1000; // after a pause it goes on from where it was
      last = now;
      strips.forEach((s, r) => {
        if (s.row.querySelector(':focus-visible')) return;
        s.at = (s.at + s.dir * dt * (view <= 760 ? 36 : 80) * (r ? .85 : 1)) % s.total;
        place(s);
      });
      requestAnimationFrame(step);
    };
    const go = () => { if (!running && ready && seen) { running = true; last = performance.now(); requestAnimationFrame(step); } };

    // load the photos well before the wall is reached, the ones in view first; the rows start moving once those are there
    const fetchPhoto = img => new Promise(done => {
      img.onload = () => { img.classList.add('on'); done(); };
      img.onerror = done;
      img.src = img.dataset.src;
    });
    const load = () => {
      const imgs = strips.map(s => s.tiles.map(t => t.el.firstElementChild));
      const first = strips.flatMap((s, r) => imgs[r].filter((_, k) => s.tiles[k].show !== false).slice(0, 6));
      first.forEach(img => { img.fetchPriority = 'high'; });
      Promise.race([Promise.all(first.map(fetchPhoto)), new Promise(r => setTimeout(r, 2500))]).then(() => {
        ready = true; go();
        imgs.flat().filter(img => !first.includes(img)).forEach(fetchPhoto);
      });
    };
    if ('IntersectionObserver' in window) {
      const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { near.disconnect(); load(); } }, { rootMargin: '2000px 0px' });
      near.observe(wall);
      new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; go(); }, { rootMargin: '200px 0px' }).observe(wall); // at rest while off the screen
    } else load();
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

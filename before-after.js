/* Before / after slider. uasBeforeAfter(project) gives its HTML for the project view on the Projects page
   (tools/build_project_pages.py writes the same HTML into the project pages); the rest moves the handle. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.uasBeforeAfter = p => (p.beforeAfter || []).length ? `<section class="ba-set" id="before-after"><h3 class="ba-title">Before and after</h3><div class="ba-grid">${p.beforeAfter.map(x => `
    <figure class="ba-fig${x.w > x.h * 1.15 ? ' ba-wide' : ''}"><div class="ba" style="aspect-ratio:${x.w}/${x.h}"><img src="${esc(x.after)}" alt="${esc(x.name)} after, ${esc(p.title)}"><img class="ba-b" src="${esc(x.before)}" alt="${esc(x.name)} before, ${esc(p.title)}"><span class="ba-tag b">Before</span><span class="ba-tag a">After</span><span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span><input class="ba-range" type="range" min="0" max="100" value="50" aria-label="${esc(x.name)}: how much of the before photo shows"></div><figcaption><span>${esc(x.name)}</span><span class="ba-btns"><button type="button" class="ba-btn" data-to="100">Before</button><button type="button" class="ba-btn" data-to="0">After</button></span></figcaption></figure>`).join('')}</div></section>` : '';

  // the stages of the work, seen from one spot
  window.uasStages = p => p.stages ? `<section class="ba-set st-set" id="stages"><h3 class="ba-title">How it was built</h3><div class="st"><div class="st-view" style="aspect-ratio:${p.stages.w}/${p.stages.h}">${p.stages.items.map((x, i) => `<img${i ? '' : ' class="on"'} src="${esc(x.src)}" alt="${esc(x.name)}, ${esc(x.date)}, ${esc(p.title)}" loading="lazy">`).join('')}<span class="ba-tag b st-now">${esc(p.stages.items[0].name)}, ${esc(p.stages.items[0].date)}</span></div><ol class="st-steps" style="--n:${p.stages.items.length}">${p.stages.items.map((x, i) => `<li><button type="button" class="st-step${i ? '' : ' on'}"${i ? '' : ' aria-current="step"'}><b>${esc(x.name)}</b><span>${esc(x.date)}</span></button></li>`).join('')}</ol><div class="st-ctl"><p class="st-cap" aria-live="polite"><b>${esc(p.stages.items[0].name)}</b><span>${esc(p.stages.items[0].date)}, 1 of ${p.stages.items.length}</span></p><button type="button" class="st-go" data-by="-1" aria-label="Previous stage" aria-disabled="true"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><button type="button" class="st-go" data-by="1" aria-label="Next stage"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div></div></section>` : '';

  // photos that wait (home page): the one shown and its neighbours are fetched when needed
  const fetchNear = (st, n) => st.querySelectorAll('.st-view img').forEach((im, i) => {
    if (im.dataset.src && Math.abs(i - n) <= 1) { im.src = im.dataset.src; im.removeAttribute('data-src'); }
  });
  if ('IntersectionObserver' in window) {
    const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); fetchNear(e.target.parentNode, 0); } }), { threshold: .4 });
    document.querySelectorAll('.st-view').forEach(v => { if (v.querySelector('img[data-src]')) seen.observe(v); });
  }
  const stage = (st, n) => {
    const steps = [...st.querySelectorAll('.st-step')];
    n = Math.min(steps.length - 1, Math.max(0, n));
    if (steps[n].getAttribute('aria-current')) return;
    fetchNear(st, n);
    st.querySelectorAll('.st-view img').forEach((im, i) => im.classList.toggle('on', i <= n)); // each photo covers the one before
    steps.forEach((b, i) => {
      b.classList.toggle('on', i <= n);
      if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const name = steps[n].querySelector('b').textContent, date = steps[n].querySelector('span').textContent;
    st.querySelector('.st-now').textContent = `${name}, ${date}`;
    st.querySelector('.st-cap b').textContent = name;
    st.querySelector('.st-cap span').textContent = `${date}, ${n + 1} of ${steps.length}`;
    st.querySelectorAll('.st-go').forEach(b => b.setAttribute('aria-disabled', b.dataset.by < 0 ? n === 0 : n === steps.length - 1));
  };
  const stageNow = st => [...st.querySelectorAll('.st-step')].findIndex(b => b.getAttribute('aria-current'));
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.st-step');
    if (b) stage(b.closest('.st'), [...b.closest('.st').querySelectorAll('.st-step')].indexOf(b));
    const go = e.target.closest && e.target.closest('.st-go'); // phones: the two arrows under the photo
    if (go) stage(go.closest('.st'), stageNow(go.closest('.st')) + +go.dataset.by);
    const to = e.target.closest && e.target.closest('.ba-btn'); // phones: the Before and After buttons
    if (to) glide(to.closest('.ba-fig').querySelector('.ba'), +to.dataset.to);
  });

  const set = (ba, v) => {
    v = Math.min(100, Math.max(0, v));
    ba.style.setProperty('--p', v + '%');
    ba.querySelector('.ba-range').value = v;
    // a label goes away once its photo is (almost) covered
    ba.querySelector('.ba-tag.b').style.visibility = v < 15 ? 'hidden' : '';
    ba.querySelector('.ba-tag.a').style.visibility = v > 85 ? 'hidden' : '';
    ba.parentNode.querySelectorAll('.ba-btn').forEach(b => b.setAttribute('aria-pressed', Math.abs(v - b.dataset.to) < 2));
  };
  const glide = (ba, v) => { ba.classList.add('glide'); set(ba, v); }; // the line slides there instead of jumping
  const at = (ba, x) => { const r = ba.getBoundingClientRect(); set(ba, (x - r.left) / r.width * 100); };
  // dragging across the stages photo goes through them from left to right
  const stageAt = (view, x) => { const r = view.getBoundingClientRect(), n = view.querySelectorAll('img').length; stage(view.parentNode, Math.floor((x - r.left) / r.width * n)); };
  const move = (el, x) => (el.classList.contains('ba') ? at : stageAt)(el, x);
  /* A finger: nothing moves until it clearly goes sideways, so scrolling the page over a photo leaves it alone.
     Then the line follows from where it was (no need to grab the handle or reach the edge of the screen);
     on the stages, a swipe to the left is the next stage, a longer swipe goes further. */
  const STEP = 70;
  const finger = e => {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }
      drag.on = true; drag.x = e.clientX;
      drag.ba.classList.remove('glide');
      return;
    }
    if (drag.ba.classList.contains('ba')) set(drag.ba, drag.from + dx / drag.ba.clientWidth * 100);
    else stage(drag.ba.parentNode, drag.from - Math.round(dx / STEP));
  };
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const ba = e.target.closest && e.target.closest('.ba, .st-view');
    if (!ba || e.button) return;
    const mouse = e.pointerType === 'mouse', slider = ba.classList.contains('ba');
    drag = { ba, id: e.pointerId, mouse, x: e.clientX, y: e.clientY, from: slider ? +ba.querySelector('.ba-range').value : stageNow(ba.parentNode) };
    if (mouse) { ba.setPointerCapture(e.pointerId); e.preventDefault(); ba.classList.remove('glide'); move(ba, e.clientX); }
  });
  document.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) drag.mouse ? move(drag.ba, e.clientX) : finger(e); });
  document.addEventListener('pointerup', e => { 
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.mouse) move(drag.ba, e.clientX);
    else if (!drag.on && drag.ba.classList.contains('ba')) { // a tap: the line slides to the finger
      const r = drag.ba.getBoundingClientRect(); glide(drag.ba, (e.clientX - r.left) / r.width * 100);
    }
    drag = null;
  });
  document.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) drag = null; });
  document.addEventListener('input', e => { if (e.target.matches('.ba-range')) e.target.closest('.ba').classList.remove('glide'), set(e.target.closest('.ba'), +e.target.value); });

  // the Before and after page: Homes, Clinics, Buildings (before-after/#clinics opens one group)
  const btns = [...document.querySelectorAll('[data-tr]')];
  if (btns.length) {
    const show = k => {
      if (!btns.some(b => b.dataset.tr === k)) k = 'all';
      btns.forEach(b => { const on = b.dataset.tr === k; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
      document.querySelectorAll('.tr-item').forEach(x => { x.hidden = k !== 'all' && x.dataset.kind !== k; });
    };
    btns.forEach(b => b.addEventListener('click', () => {
      show(b.dataset.tr);
      try { history.replaceState(null, '', location.pathname + location.search + (b.dataset.tr === 'all' ? '' : '#' + b.dataset.tr)); } catch (e) { /* ignore */ }
    }));
    const fromHash = () => show(location.hash.slice(1));
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }
})();

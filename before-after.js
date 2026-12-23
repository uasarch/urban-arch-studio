/* Before / after slider. uasBeforeAfter(project) gives its HTML for the project view on the Projects page
   (tools/build_project_pages.py writes the same HTML into the project pages); the rest moves the handle. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.uasBeforeAfter = p => (p.beforeAfter || []).length ? `<section class="ba-set" id="before-after"><h3 class="ba-title">Before and after</h3><div class="ba-grid">${p.beforeAfter.map(x => `
    <figure class="ba-fig${x.w > x.h * 1.15 ? ' ba-wide' : ''}"><div class="ba" style="aspect-ratio:${x.w}/${x.h}"><img src="${esc(x.after)}" alt="${esc(x.name)} after, ${esc(p.title)}"><img class="ba-b" src="${esc(x.before)}" alt="${esc(x.name)} before, ${esc(p.title)}"><span class="ba-tag b">Before</span><span class="ba-tag a">After</span><span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span><input class="ba-range" type="range" min="0" max="100" value="50" aria-label="${esc(x.name)}: how much of the before photo shows"></div><figcaption>${esc(x.name)}</figcaption></figure>`).join('')}</div></section>` : '';

  // the stages of the work, seen from one spot
  window.uasStages = p => p.stages ? `<section class="ba-set st-set" id="stages"><h3 class="ba-title">How it was built</h3><div class="st"><div class="st-view" style="aspect-ratio:${p.stages.w}/${p.stages.h}">${p.stages.items.map((x, i) => `<img${i ? '' : ' class="on"'} src="${esc(x.src)}" alt="${esc(x.name)}, ${esc(x.date)}, ${esc(p.title)}" loading="lazy">`).join('')}<span class="ba-tag b st-now">${esc(p.stages.items[0].name)}, ${esc(p.stages.items[0].date)}</span></div><ol class="st-steps" style="--n:${p.stages.items.length}">${p.stages.items.map((x, i) => `<li><button type="button" class="st-step${i ? '' : ' on'}"${i ? '' : ' aria-current="step"'}><b>${esc(x.name)}</b><span>${esc(x.date)}</span></button></li>`).join('')}</ol></div></section>` : '';

  const stage = (st, n) => {
    const steps = [...st.querySelectorAll('.st-step')];
    n = Math.min(steps.length - 1, Math.max(0, n));
    if (steps[n].getAttribute('aria-current')) return;
    st.querySelectorAll('.st-view img').forEach((im, i) => im.classList.toggle('on', i <= n)); // each photo covers the one before
    steps.forEach((b, i) => {
      b.classList.toggle('on', i <= n);
      if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    st.querySelector('.st-now').textContent = `${steps[n].querySelector('b').textContent}, ${steps[n].querySelector('span').textContent}`;
  };
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.st-step');
    if (b) stage(b.closest('.st'), [...b.closest('.st').querySelectorAll('.st-step')].indexOf(b));
  });

  const set = (ba, v) => {
    v = Math.min(100, Math.max(0, v));
    ba.style.setProperty('--p', v + '%');
    ba.querySelector('.ba-range').value = v;
    // a label goes away once its photo is (almost) covered
    ba.querySelector('.ba-tag.b').style.visibility = v < 15 ? 'hidden' : '';
    ba.querySelector('.ba-tag.a').style.visibility = v > 85 ? 'hidden' : '';
  };
  const at = (ba, x) => { const r = ba.getBoundingClientRect(); set(ba, (x - r.left) / r.width * 100); };
  // dragging across the stages photo goes through them from left to right
  const stageAt = (view, x) => { const r = view.getBoundingClientRect(), n = view.querySelectorAll('img').length; stage(view.parentNode, Math.floor((x - r.left) / r.width * n)); };
  const move = (el, x) => (el.classList.contains('ba') ? at : stageAt)(el, x);
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const ba = e.target.closest && e.target.closest('.ba, .st-view');
    if (!ba || e.button) return;
    drag = { ba, id: e.pointerId };
    ba.setPointerCapture(e.pointerId);
    if (e.pointerType === 'mouse') { e.preventDefault(); move(ba, e.clientX); } // a finger may only be scrolling the page
  });
  document.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) move(drag.ba, e.clientX); });
  document.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) { move(drag.ba, e.clientX); drag = null; } });
  document.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) drag = null; });
  document.addEventListener('input', e => { if (e.target.matches('.ba-range')) set(e.target.closest('.ba'), +e.target.value); });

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

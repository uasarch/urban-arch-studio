/* Before / after slider. uasBeforeAfter(project) gives its HTML for the project view on the Projects page
   (tools/build_project_pages.py writes the same HTML into the project pages); the rest moves the handle. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.uasBeforeAfter = p => (p.beforeAfter || []).length ? `<section class="ba-set" id="before-after"><h3 class="ba-title">Before and after</h3><div class="ba-grid">${p.beforeAfter.map(x => `
    <figure class="ba-fig${x.w > x.h * 1.15 ? ' ba-wide' : ''}"><div class="ba" style="aspect-ratio:${x.w}/${x.h}"><img src="${esc(x.after)}" alt="${esc(x.name)} after, ${esc(p.title)}"><img class="ba-b" src="${esc(x.before)}" alt="${esc(x.name)} before, ${esc(p.title)}"><span class="ba-tag b">Before</span><span class="ba-tag a">After</span><span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span><input class="ba-range" type="range" min="0" max="100" value="50" aria-label="${esc(x.name)}: how much of the before photo shows"></div><figcaption>${esc(x.name)}</figcaption></figure>`).join('')}</div></section>` : '';

  const set = (ba, v) => {
    v = Math.min(100, Math.max(0, v));
    ba.style.setProperty('--p', v + '%');
    ba.querySelector('.ba-range').value = v;
    // a label goes away once its photo is (almost) covered
    ba.querySelector('.ba-tag.b').style.visibility = v < 15 ? 'hidden' : '';
    ba.querySelector('.ba-tag.a').style.visibility = v > 85 ? 'hidden' : '';
  };
  const at = (ba, x) => { const r = ba.getBoundingClientRect(); set(ba, (x - r.left) / r.width * 100); };
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const ba = e.target.closest && e.target.closest('.ba');
    if (!ba || e.button) return;
    drag = { ba, id: e.pointerId };
    ba.setPointerCapture(e.pointerId);
    if (e.pointerType === 'mouse') { e.preventDefault(); at(ba, e.clientX); } // a finger may only be scrolling the page
  });
  document.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) at(drag.ba, e.clientX); });
  document.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) { at(drag.ba, e.clientX); drag = null; } });
  document.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) drag = null; });
  document.addEventListener('input', e => { if (e.target.matches('.ba-range')) set(e.target.closest('.ba'), +e.target.value); });
})();

/* Before / after slider. uasBeforeAfter(project) gives its HTML for the project view on the Projects page
   (tools/build_project_pages.py writes the same HTML into the project pages); the rest moves the line and the stages. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // phones get the small copy of a photo
  const from = (big, small, w) => `src="${esc(big)}"` + (small ? ` srcset="${esc(small.replace(/^(\.\.\/)+/, ''))} 960w, ${esc(big)} ${w}w" sizes="(max-width: 600px) 300px, 1080px"` : '');
  const soon = () => { setTimeout(() => wire()); return ''; }; // once the HTML is in the page
  // the after photo at night, and its button
  const night = x => x.night ? [`<img class="ba-night" ${from(x.night, x.nightSmall, x.w)} alt="" loading="lazy">`, `<button type="button" class="ba-nb" aria-pressed="false" aria-label="${esc(x.name)}: night view"><i class="fa-solid fa-moon" aria-hidden="true"></i><span>Night view</span></button>`] : ['', ''];
  // before, render and after in one picture, with two lines
  const two = (p, x) => {
    const n = esc(x.name), t = esc(p.title), line = '<span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span>';
    return `
    <figure class="ba-fig${x.w > x.h * 1.15 ? ' ba-wide' : ''}"><div class="ba ba-two" style="aspect-ratio:${x.w}/${x.h}"><img ${from(x.after, x.afterSmall, x.w)} alt="${n} after, ${t}">${night(x)[0]}<span class="ba-b ba-r"><img ${from(x.render, x.renderSmall, x.w)} alt="${n} render, ${t}"></span><span class="ba-b"><img ${from(x.before, x.beforeSmall, x.w)} alt="${n} before, ${t}"></span><span class="ba-tag b">Before</span><span class="ba-mid"><span class="ba-tag">Render</span></span><span class="ba-tag a">After</span>${line}${line}<input class="ba-range" type="range" min="0" max="100" value="33" aria-label="${n}: line between the before photo and the render"><input class="ba-range" type="range" min="0" max="100" value="67" aria-label="${n}: line between the render and the after photo">${night(x)[1]}</div><figcaption><span>${n}</span><span class="ba-btns"><button type="button" class="ba-btn" data-to="100,100">Before</button><button type="button" class="ba-btn" data-to="0,100">Render</button><button type="button" class="ba-btn" data-to="0,0">After</button></span></figcaption></figure>`;
  };
  const sliders = (p, list, id, title, a, b) => (list || []).length ? soon() + `<section class="ba-set" id="${id}"><h3 class="ba-title">${title}</h3><div class="ba-grid">${list.map(x => x.render ? two(p, x) : `
    <figure class="ba-fig${x.w > x.h * 1.15 ? ' ba-wide' : ''}"><div class="ba" style="aspect-ratio:${x.w}/${x.h}"><img ${from(x.after, x.afterSmall, x.w)} alt="${esc(x.name)} ${b === 'Reality' ? 'photo' : b.toLowerCase()}, ${esc(p.title)}"><span class="ba-b"><img ${from(x.before, x.beforeSmall, x.w)} alt="${esc(x.name)} ${a.toLowerCase()}, ${esc(p.title)}"></span><span class="ba-tag b">${a}</span><span class="ba-tag a">${b}</span><span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span><input class="ba-range" type="range" min="0" max="100" value="50" aria-label="${esc(x.name)}: how much of the ${a === 'Before' ? 'before photo' : a.toLowerCase()} shows"></div><figcaption><span>${esc(x.name)}</span><span class="ba-btns"><button type="button" class="ba-btn" data-to="100">${a}</button><button type="button" class="ba-btn" data-to="0">${b}</button></span></figcaption></figure>`).join('')}</div></section>` : '';
  window.uasBeforeAfter = p => sliders(p, p.beforeAfter, 'before-after', 'Before and after', 'Before', 'After');
  window.uasRenders = p => sliders(p, p.renders, 'renders', 'Render vs reality', 'Render', 'Reality'); // the 3D render and the finished place

  // the stages of the work, seen from one spot
  window.uasStages = p => p.stages ? soon() + `<section class="ba-set st-set" id="stages"><h3 class="ba-title">How it was built</h3><div class="st"><div class="st-view" style="aspect-ratio:${p.stages.w}/${p.stages.h}">${p.stages.items.map((x, i) => `<img${i ? '' : ' class="on"'} ${from(x.src, x.small, p.stages.w)} alt="${esc(x.name)}, ${esc(x.date)}, ${esc(p.title)}" loading="lazy">`).join('')}<span class="ba-tag b st-now">${esc(p.stages.items[0].name)}, ${esc(p.stages.items[0].date)}</span></div><ol class="st-steps" style="--n:${p.stages.items.length}">${p.stages.items.map((x, i) => `<li><button type="button" class="st-step${i ? '' : ' on'}"${i ? '' : ' aria-current="step"'}><b>${esc(x.name)}</b><span>${esc(x.date)}</span></button></li>`).join('')}</ol><div class="st-ctl"><p class="st-cap" aria-live="polite"><b>${esc(p.stages.items[0].name)}</b><span>${esc(p.stages.items[0].date)}, 1 of ${p.stages.items.length}</span></p><button type="button" class="st-go" data-by="-1" aria-label="Previous stage" aria-disabled="true"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><button type="button" class="st-go" data-by="1" aria-label="Next stage"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div></div></section>` : '';

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /* Where a slider or a set of stages stands: pos is 0 to 100 for a slider (how much of the before photo shows),
     and the number of the stage, with everything in between, for the stages. */
  const all = new WeakMap();
  const state = el => {
    let s = all.get(el);
    if (s) return s;
    if (el.classList.contains('ba-two')) {
      const [r, b] = el.querySelectorAll('.ba-b');
      s = { el, slider: true, two: true, max: 100, k: 0, p: [33.33, 66.67], pos: 33.33, layers: [b, r], lines: [...el.querySelectorAll('.ba-line')],
        ranges: [...el.querySelectorAll('.ba-range')], mid: el.querySelector('.ba-mid'), tags: [el.querySelector('.ba-tag.b'), el.querySelector('.ba-mid .ba-tag'), el.querySelector('.ba-tag.a')],
        btns: [...el.parentNode.querySelectorAll('.ba-btn')] };
      s.range = s.ranges[0];
    } else if (el.classList.contains('ba')) {
      const b = el.querySelector('.ba-b');
      s = { el, slider: true, max: 100, pos: 50, b, bi: b.firstElementChild, line: el.querySelector('.ba-line'), range: el.querySelector('.ba-range'),
        tb: el.querySelector('.ba-tag.b'), ta: el.querySelector('.ba-tag.a'), btns: [...el.parentNode.querySelectorAll('.ba-btn')] };
    } else {
      const st = el.parentNode, imgs = [...el.querySelectorAll('img')];
      s = { el, imgs, max: imgs.length - 1, pos: 0, n: 0, st, steps: [...st.querySelectorAll('.st-step')], go: [...st.querySelectorAll('.st-go')],
        now: st.querySelector('.st-now'), cap: st.querySelector('.st-cap b'), date: st.querySelector('.st-cap span') };
      imgs.forEach(im => im.addEventListener('load', () => draw(s, s.pos)));
    }
    s.to = s.pos;
    all.set(el, s);
    return s;
  };

  // two lines: the one being moved is s.k; it takes the other along when it runs into it
  const pick = (s, k) => { s.k = k; s.pos = s.to = s.p[k]; s.range = s.ranges[k]; };
  const nearest = (s, x) => { const [a, b] = s.p; return a === b ? +(x >= a) : +(Math.abs(x - b) < Math.abs(x - a)); };
  const drawTwo = s => {
    const [a, b] = s.p;
    s.p.forEach((v, i) => {
      s.layers[i].style.transform = `translate3d(${v - 100}%,0,0)`;
      s.layers[i].firstElementChild.style.transform = `translate3d(${100 - v}%,0,0)`;
      s.lines[i].style.transform = `translate3d(${v}%,0,0)`;
      s.ranges[i].value = v;
    });
    s.mid.style.transform = `translate3d(${(a + b) / 2}%,0,0)`;
    [a >= 22, b - a >= 24, b <= 78].forEach((on, i) => { s.tags[i].style.visibility = on ? '' : 'hidden'; });
    const at = [a, b].map(v => (v < 2 ? 0 : v > 98 ? 100 : -1)).join();
    s.btns.forEach(x => x.setAttribute('aria-pressed', x.dataset.to === at));
  };
  const glideTwo = (s, to) => { // both lines at once, for the buttons
    stop(s);
    const from = [...s.p];
    let t0 = 0;
    const step = t => {
      t0 = t0 || t;
      const k = still.matches ? 1 : Math.min(1, (t - t0) / 500), e = 1 - (1 - k) ** 3;
      s.p = from.map((v, i) => (k < 1 ? v + (to[i] - v) * e : to[i]));
      s.pos = s.to = s.p[s.k];
      drawTwo(s);
      s.raf = k < 1 ? requestAnimationFrame(step) : 0;
    };
    s.raf = requestAnimationFrame(step);
  };

  const draw = (s, v) => {
    s.pos = v = clamp(v, 0, s.max);
    if (s.two) { s.p = s.k ? [Math.min(s.p[0], v), v] : [v, Math.max(s.p[1], v)]; drawTwo(s); return; }
    if (s.slider) {
      s.b.style.transform = `translate3d(${v - 100}%,0,0)`;
      s.bi.style.transform = `translate3d(${100 - v}%,0,0)`;
      s.line.style.transform = `translate3d(${v}%,0,0)`;
      // a label goes away once its photo is (almost) covered
      const zone = v < 15 ? 'a' : v > 85 ? 'b' : '';
      if (zone !== s.zone) { s.zone = zone; s.tb.style.visibility = zone === 'a' ? 'hidden' : ''; s.ta.style.visibility = zone === 'b' ? 'hidden' : ''; }
      const at = v < 2 ? 0 : v > 98 ? 100 : -1;
      if (at !== s.at) { s.at = at; s.btns.forEach(b => b.setAttribute('aria-pressed', +b.dataset.to === at)); }
      return;
    }
    // each photo comes in over the one before; one that is still on its way stays out until it is there
    s.imgs.forEach((im, i) => {
      const o = i && !(im.complete && im.naturalWidth) ? 0 : clamp(v - i + 1, 0, 1);
      if (o !== im._o) { im._o = o; im.style.opacity = o; }
    });
  };

  // the names, dots and arrows of the stage that is (about to be) shown
  const label = (s, n) => {
    if (n === s.n) return;
    s.n = n;
    fetchNear(s, n, 2);
    s.imgs.forEach((im, i) => im.classList.toggle('on', i <= n));
    s.steps.forEach((b, i) => {
      b.classList.toggle('on', i <= n);
      if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const name = s.steps[n].querySelector('b').textContent, date = s.steps[n].querySelector('span').textContent;
    s.now.textContent = `${name}, ${date}`;
    s.cap.textContent = name;
    s.date.textContent = `${date}, ${n + 1} of ${s.steps.length}`;
    s.go.forEach(b => b.setAttribute('aria-disabled', b.dataset.by < 0 ? n === 0 : n === s.max));
  };

  // photos are fetched, and made ready to show, before they are needed; otherwise the first look at each one hangs a little
  const fetchNear = (s, n, by) => s.imgs.forEach((im, i) => {
    if (Math.abs(i - n) > by || im.classList.contains('near')) return;
    im.classList.add('near');
    im.loading = 'eager';
    if (im.dataset.srcset) { im.sizes = im.dataset.sizes; im.srcset = im.dataset.srcset; im.removeAttribute('data-srcset'); im.removeAttribute('data-sizes'); }
    if (im.dataset.src) { im.src = im.dataset.src; im.removeAttribute('data-src'); }
    im.decode().catch(() => {});
  });

  // moves there by itself, fast at first and slowing down
  const stop = s => { cancelAnimationFrame(s.raf); s.raf = 0; };
  const glide = (s, to, ms = 420) => {
    stop(s);
    s.to = to = clamp(to, 0, s.max);
    if (s.slider) s.range.value = to; else label(s, to);
    const a = s.pos;
    if (still.matches || a === to) { draw(s, to); return; }
    let t0 = 0;
    const step = t => {
      t0 = t0 || t;
      const k = Math.min(1, (t - t0) / ms);
      draw(s, k < 1 ? a + (to - a) * (1 - (1 - k) ** 3) : to);
      s.raf = k < 1 ? requestAnimationFrame(step) : 0;
    };
    s.raf = requestAnimationFrame(step);
  };

  document.addEventListener('click', e => {
    const hit = q => e.target.closest && e.target.closest(q);
    const view = b => state(b.closest('.st').querySelector('.st-view'));
    const b = hit('.st-step');
    if (b) { const s = view(b); glide(s, s.steps.indexOf(b), 500); }
    const go = hit('.st-go'); // phones: the two arrows under the photo
    if (go) { const s = view(go); glide(s, clamp(s.n + +go.dataset.by, 0, s.max), 500); }
    const nb = hit('.ba-nb'); // day or night: the after photo changes, and shows in full so the difference is easy to see
    if (nb) {
      const el = nb.closest('.ba'), s = state(el), dark = nb.getAttribute('aria-pressed') !== 'true', im = el.querySelector('.ba-night');
      const turn = () => el.classList.toggle('dark', nb.getAttribute('aria-pressed') === 'true');
      im.loading = 'eager';
      if (dark) im.decode().then(turn, turn); else el.classList.remove('dark');
      nb.setAttribute('aria-pressed', dark);
      nb.lastElementChild.textContent = dark ? 'Day view' : 'Night view';
      nb.firstElementChild.className = `fa-solid ${dark ? 'fa-sun' : 'fa-moon'}`;
      if (s.two ? s.p[1] > 2 : s.pos > 2) { if (s.two) glideTwo(s, [0, 0]); else glide(s, 0, 500); }
    }
    const to = hit('.ba-btn'); // phones: the Before and After buttons
    if (to) {
      const s = state(to.closest('.ba-fig').querySelector('.ba'));
      if (s.two) glideTwo(s, to.dataset.to.split(',').map(Number)); else glide(s, +to.dataset.to, 500);
    }
  });

  /* A finger: nothing moves until it goes sideways, so scrolling the page over a photo leaves it alone.
     Then the line follows from where it was (no need to grab the handle or reach the edge of the screen), and the
     stages blend into each other under the finger (to the left is later). Let go, and it runs on softly.
     The mouse: the line comes to it; across the stages photo, the stages go from left to right. */
  let drag = null, frame = 0;
  const follow = () => { // once per picture the screen shows, however often the finger reports
    frame = 0;
    if (!drag || !drag.on) return;
    const s = drag.s, x = drag.now;
    if (!drag.mouse) {
      draw(s, drag.from + (s.slider ? (x - drag.x) / drag.w * 100 : (drag.x - x) / drag.step));
      if (!s.slider) label(s, Math.round(s.pos));
    } else if (s.slider) draw(s, (x - drag.left) / drag.w * 100);
    else { const n = clamp(Math.floor((x - drag.left) / drag.w * (s.max + 1)), 0, s.max); if (n !== s.to) glide(s, n, 500); }
  };
  const later = () => { frame = frame || requestAnimationFrame(follow); };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest && e.target.closest('.ba, .st-view');
    if (!el || e.button || drag || e.target.closest('.ba-nb')) return;
    const s = state(el), r = el.getBoundingClientRect(), mouse = e.pointerType === 'mouse';
    if (s.two) { stop(s); pick(s, nearest(s, (e.clientX - r.left) / r.width * 100)); }
    drag = { s, id: e.pointerId, mouse, on: mouse, x: e.clientX, y: e.clientY, now: e.clientX, left: r.left, w: r.width, step: clamp(r.width / 3.5, 90, 200), seen: [] };
    if (mouse) { el.setPointerCapture(e.pointerId); e.preventDefault(); if (s.slider) stop(s); later(); }
  });
  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.now = e.clientX;
    if (!drag.on) {
      const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
      drag.far = drag.far || Math.max(dx, dy) > 8; // more than a tap
      if (dx < 6 || dx < dy * .8) return; // (going up or down, the page scrolls and the browser ends this)
      stop(drag.s);
      if (drag.s.two && drag.s.p[1] - drag.s.p[0] > 90) pick(drag.s, e.clientX > drag.x ? 0 : 1); // only the render shows: bring in the photo from the side the finger comes from
      drag.on = true;
      drag.x = e.clientX;
      drag.from = drag.s.pos;
      if (!drag.s.slider) fetchNear(drag.s, drag.s.n, 3);
    }
    drag.seen.push([e.timeStamp, e.clientX]);
    if (drag.seen.length > 12) drag.seen.shift();
    later();
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag, s = d.s, tap = e.type === 'pointerup' && !d.on && !d.far;
    if (d.on) { cancelAnimationFrame(frame); follow(); }
    drag = null;
    if (tap && s.slider) glide(s, (e.clientX - d.left) / d.w * 100); // the line slides to the finger
    if (!d.on) return;
    if (d.mouse) { if (s.slider) s.range.value = s.to = s.pos; return; }
    // the speed just before letting go, in points per millisecond; a finger that has stopped first has none
    const recent = d.seen.filter(p => e.timeStamp - p[0] < 160), a = recent[0], b = recent[recent.length - 1];
    const v = a && e.timeStamp - b[0] < 80 && b[0] - a[0] > 8 ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
    if (s.slider) glide(s, s.pos + (Math.abs(v) > .15 ? v * 130 / d.w * 100 : 0), 480);
    else glide(s, v < -.25 ? Math.ceil(s.pos) : v > .25 ? Math.floor(s.pos) : Math.round(s.pos + (s.pos > d.from ? .2 : -.2)), 380);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('input', e => { if (e.target.matches('.ba-range')) { const s = state(e.target.closest('.ba')); stop(s); if (s.two) pick(s, s.ranges.indexOf(e.target)); draw(s, +e.target.value); } });

  // every slider and set of stages: the page stays put while a finger moves it, and its photos are made ready in time
  const near = 'IntersectionObserver' in window && new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    near.unobserve(e.target);
    if (e.target.classList.contains('ba')) e.target.querySelectorAll('img').forEach(im => { im.loading = 'eager'; im.decode().catch(() => {}); });
    else fetchNear(state(e.target), state(e.target).n, 1);
  }), { rootMargin: '300px 0px' });
  const wire = () => document.querySelectorAll('.ba:not([data-on]), .st-view:not([data-on])').forEach(el => {
    el.dataset.on = '';
    el.addEventListener('touchmove', e => { if (drag && drag.on && e.cancelable) e.preventDefault(); }, { passive: false });
    if (near) near.observe(el); else if (!el.classList.contains('ba')) fetchNear(state(el), 0, 99);
  });
  wire();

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

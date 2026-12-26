/* The phone's back swipe (or Back button) closes what is open on the page - a pop-up, then the project - instead of
   leaving the page. A page calls UASBack(layers) once, with its layers in the order they open on top of each other:
     { open: () => is it open now, close: () => close it (it may ask first, or take a moment), on: element to watch }
   Every open layer is one step in the browser's history, numbered in history.state.uas. */
window.UASBack = layers => {
  const H = window.history, replace = H.replaceState.bind(H);
  let depth = 0, leaving = null, quiet = false; // leaving = the address to keep while steps no longer needed are undone
  const count = () => layers.filter(l => l.open()).length;
  // the pages change the address with replaceState(null, …): keep the step number
  H.replaceState = (s, t, u) => replace({ ...(s || {}), uas: depth }, t, u);
  replace({ uas: 0 }, '');
  const sync = () => {
    if (leaving !== null) return;
    const n = count();
    if (n > depth) H.scrollRestoration = 'manual'; // the page looks after its own scrolling between the steps
    while (depth < n) H.pushState({ uas: ++depth }, '');
    if (n < depth) { leaving = location.href; H.go(n - depth); }
  };
  window.addEventListener('popstate', e => {
    const was = depth, n = e.state && typeof e.state.uas === 'number' ? e.state.uas : null;
    if (n === null) { replace({ uas: depth }, ''); setTimeout(sync, 60); return; } // a #link on the page was tapped
    depth = n;
    if (n < was || leaving !== null) { quiet = true; setTimeout(() => { quiet = false; }, 100); }
    if (leaving !== null) { replace({ uas: n }, '', leaving); leaving = null; }
    else if (n < was) for (const l of [...layers].reverse()) { if (count() <= n) break; if (l.open()) l.close(); }
    if (!n) H.scrollRestoration = 'auto';
    setTimeout(sync, 60); // still open (the answer was "stay", or it takes a moment): put its step back
  });
  // the address going back with a step is not someone following a #link
  window.addEventListener('hashchange', e => { if (quiet) e.stopImmediatePropagation(); }, true);
  const seen = new MutationObserver(sync);
  layers.forEach(l => { if (l.on) seen.observe(l.on, { attributes: true, attributeFilter: ['open', 'hidden', 'class'] }); });
  sync();
  return sync;
};
// a <dialog>: closed the way the Escape key does, so one with unsaved typing can ask first
window.UASBack.dialog = d => ({ on: d, open: () => d.open, close: () => { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close(); } });

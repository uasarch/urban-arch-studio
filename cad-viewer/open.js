/* Opens a DWG or DXF drawing in a full-screen pop-up, for the staff page and the client portal (looks: .mk in portal.css).
   The drawing is read by cad-viewer/index.html, in a frame; it goes to no other service.
     UASCad.is(d)          is this file a DWG or DXF
     UASCad.open(d, how)   how: { blob: () => the file, get: () => download it, help: what to do if it can't be shown } */
window.UASCad = (() => {
  const box = document.createElement('dialog');
  box.className = 'mk'; box.id = 'dwgDialog'; box.setAttribute('aria-labelledby', 'dwgTitle');
  box.innerHTML = `
    <div class="mk-head">
      <h3 id="dwgTitle"></h3>
      <div class="mk-tools">
        <button id="dwgGet" type="button" aria-label="Download the drawing" title="Download"><i class="fa-solid fa-download"></i></button>
        <button id="dwgClose" type="button" aria-label="Close the drawing" title="Close"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>
    <p class="mk-status" id="dwgStatus" role="status"></p>
    <div class="mk-cad" id="dwgBox"></div>`;
  document.body.append(box);
  const $ = id => document.getElementById(id);
  let now = null; // the drawing that is open: { how, frame, late, ready }
  const say = t => { $('dwgStatus').textContent = t; $('dwgStatus').hidden = !t; };
  const fail = t => { clearTimeout(now.late); $('dwgBox').replaceChildren(); now.frame = null; say(`${t} ${now.how.help}`); };
  async function open(d, how) {
    const me = now = { how, frame: document.createElement('iframe'), late: 0 }, still = () => now === me && me.frame;
    $('dwgTitle').textContent = d.name || d.fname;
    say('Opening the drawing…');
    box.showModal();
    const ready = new Promise((ok, bad) => { me.ready = ok; me.late = setTimeout(() => bad(new Error('The drawing viewer could not be loaded')), 60000); });
    ready.catch(() => {}); // told below, once the file is here
    me.frame.title = `Drawing: ${d.name || d.fname}`; me.frame.src = 'cad-viewer/index.html';
    $('dwgBox').replaceChildren(me.frame);
    try {
      const data = await (await how.blob()).arrayBuffer();
      await ready;
      clearTimeout(me.late);
      if (still()) me.frame.contentWindow.postMessage({ cad: 'open', name: d.fname, data }, location.origin, [data]);
    } catch (x) { console.warn(x); if (still()) fail(`${x.message}.`); }
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !now || !now.frame || e.source !== now.frame.contentWindow || !e.data) return;
    if (e.data.cad === 'ready') now.ready();
    else if (e.data.cad === 'shown') say('');
    else if (e.data.cad === 'failed') fail('This drawing could not be read. The file may be damaged or empty.');
  });
  $('dwgClose').addEventListener('click', () => box.close());
  $('dwgGet').addEventListener('click', () => { if (now) now.how.get(); });
  box.addEventListener('close', () => { if (now) clearTimeout(now.late); now = null; $('dwgBox').replaceChildren(); }); // frees the memory
  return { is: d => /\.(dwg|dxf)$/i.test(d.fname || ''), open };
})();

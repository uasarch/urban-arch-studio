/* "Choose from Google Photos" for site updates (admin.html and site.html).
   The staff member signs in to Google and ticks photos in Google's own window. Only the ticked photos can be read, for
   about an hour. The portal keeps its own copies, so nothing depends on Google afterwards.
   CLIENT_ID is public by design: Google accepts it only from the web addresses listed with it.
   While it is empty the buttons stay hidden. Setup steps: top of supabase/google-photo.ts */
(() => {
  const CLIENT_ID = '245397596455-9q6na7cfavnnssenteruq686180tfo0q.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
  const API = 'https://photospicker.googleapis.com/v1/';
  const MOST = 50; // photos in one go

  const box = document.createElement('dialog');
  box.className = 'ad-items'; box.id = 'gpDialog'; box.setAttribute('aria-labelledby', 'gpTitle');
  box.innerHTML = `
    <div class="ad-items-head"><h2 id="gpTitle">Choose from Google Photos</h2><button class="ad-icon" data-close type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <p id="gpSay" role="status"></p>
    <p class="pt-error" id="gpError" role="alert" hidden></p>
    <div class="ad-cad-foot"><button class="ad-btn" id="gpGo" type="button"></button></div>`;
  document.body.append(box);
  const say = box.querySelector('#gpSay'), err = box.querySelector('#gpError'), go = box.querySelector('#gpGo');

  let pass = { token: '', until: 0 }; // Google's one-hour pass, kept only while the page is open
  let run = null; // the choosing under way: { done, session, timer, look }
  const problem = msg => { err.textContent = msg; err.hidden = !msg; };
  const step = (text, label, act) => { say.textContent = text; go.hidden = !label; go.disabled = false; go.textContent = label || ''; go.onclick = act || null; };

  let script = null;
  const loadGoogle = () => script || (script = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.onload = resolve;
    s.onerror = () => { script = null; s.remove(); reject(new Error('Google did not open. Check the connection and try again.')); };
    document.head.append(s);
  }));

  async function google(path, method = 'GET', body) {
    const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${pass.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const msg = String((j.error && j.error.message) || ''), e = new Error('Google Photos did not answer. Please try again.');
    console.warn('Google Photos:', r.status, msg);
    e.status = r.status;
    if (r.status === 401) { pass = { token: '', until: 0 }; e.message = 'The Google sign-in has ended. Please sign in again.'; }
    else if (/has not been used|is disabled/i.test(msg)) e.message = 'The “Google Photos Picker API” is not enabled in the Google Cloud project yet. If it was enabled just now, wait five minutes.';
    else if (r.status === 400 && /precondition/i.test((j.error && j.error.status) || '')) e.message = 'This Google account has no Google Photos. Sign in with the account that has the photos.';
    else if (r.status === 403) { pass = { token: '', until: 0 }; e.message = 'Google did not give permission to choose photos. Sign in again and allow it.'; }
    return e.status === 429 ? Promise.reject(Object.assign(e, { message: 'Google Photos is busy. Please try again in a few minutes.' })) : Promise.reject(e);
  }

  // 1. sign in. The Google script is loaded first, so its window opens straight from the tap and isn't blocked
  async function signIn(r) {
    step('Opening Google…');
    try { await loadGoogle(); } catch (x) { if (r === run) { problem(x.message); step('', 'Try again', () => { problem(''); signIn(r); }); } return; }
    if (r !== run) return;
    const asker = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: t => {
        if (r !== run) return;
        if (!t.access_token) { problem('Google did not give permission to choose photos.'); go.disabled = false; return; }
        pass = { token: t.access_token, until: Date.now() + (Number(t.expires_in) || 3600) * 1000 };
        begin(r);
      },
      error_callback: x => {
        if (r !== run) return;
        go.disabled = false;
        problem(x && x.type === 'popup_failed_to_open' ? 'The browser blocked Google’s window. Allow pop-ups for this site and try again.' : 'The Google sign-in was closed before it finished.');
      }
    });
    step('Sign in with the Google account that has the site photos.', 'Sign in to Google', () => { problem(''); go.disabled = true; asker.requestAccessToken(); setTimeout(() => { go.disabled = false; }, 4000); });
  }

  // 2. a new choosing window. It opens from its own tap: phones block windows that open by themselves
  async function begin(r) {
    problem(''); step('Getting Google Photos ready…');
    let s;
    try { s = await google('sessions', 'POST', { pickingConfig: { maxItemCount: String(MOST) } }); }
    catch (x) { failed(r, x); return; }
    if (r !== run) { forget(s.id); return; }
    r.session = s.id;
    const link = s.pickerUri.replace(/\/$/, '') + '/autoclose';
    const open = () => {
      problem('');
      if (!window.open(link, '_blank')) { problem('The browser blocked Google Photos. Allow pop-ups for this site and try again.'); return; }
      step('Tick the photos in Google Photos and tap Done. Then come back here: they come in by themselves.', 'Open Google Photos again', open);
      if (!r.look) watch(r, s.pollingConfig);
    };
    step(`Ready. You can choose up to ${MOST} photos at a time.`, 'Open Google Photos', open);
  }

  // 3. wait until Done is tapped. A phone pauses this page meanwhile, so it also looks as soon as the page is back
  function watch(r, config) {
    const secs = x => parseFloat(x) || 0;
    const every = Math.max(2, secs(config && config.pollInterval) || 5) * 1000;
    const until = Date.now() + (secs(config && config.timeoutIn) || 1800) * 1000;
    let looking = false;
    r.look = async () => {
      if (r !== run || looking || r.bringing) return;
      looking = true; clearTimeout(r.timer);
      try {
        const s = await google(`sessions/${encodeURIComponent(r.session)}`);
        if (r === run && s.mediaItemsSet) { r.bringing = true; bring(r); return; }
      } catch (x) { if (x.status && x.status < 500 && x.status !== 429) { failed(r, x); return; } } // no connection for a moment: look again
      finally { looking = false; }
      if (r !== run) return;
      if (Date.now() > until) { failed(r, new Error('Google Photos waited too long. Please start again.')); return; }
      r.timer = setTimeout(r.look, every);
    };
    r.timer = setTimeout(r.look, every);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && run && run.look) run.look(); });

  // 4. bring the photos in, a few at a time, in the order Google gives them
  async function bring(r) {
    step('Bringing the photos in…');
    try {
      const all = [];
      let page = '';
      do {
        const j = await google(`mediaItems?sessionId=${encodeURIComponent(r.session)}&pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
        all.push(...(j.mediaItems || [])); page = j.nextPageToken || '';
      } while (page && r === run);
      const isPhoto = m => m.mediaFile && m.mediaFile.baseUrl && /^image\//.test(m.mediaFile.mimeType || '');
      const photos = all.filter(isPhoto), got = new Array(photos.length).fill(null);
      let next = 0, n = 0, why = '';
      const worker = async () => {
        while (next < photos.length && r === run) {
          const k = next++;
          try { got[k] = await window.UASDB.googlePhoto(photos[k].mediaFile.baseUrl, pass.token); }
          catch (x) { console.warn(x); why = x.message; }
          if (r === run) say.textContent = `Bringing the photos in: ${++n} of ${photos.length}…`;
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (r !== run) return;
      const files = got.filter(Boolean), lost = photos.length - files.length, videos = all.length - photos.length;
      if (lost && !files.length) throw new Error(why);
      finish(r, {
        files,
        note: [lost ? `${lost} photo${lost === 1 ? '' : 's'} could not be brought in. ${why}` : '', videos ? `${videos} video${videos === 1 ? ' was' : 's were'} left out: only photos can be added.` : ''].filter(Boolean).join(' ')
      });
    } catch (x) { failed(r, x); }
  }

  const forget = id => { if (id && pass.token) google(`sessions/${encodeURIComponent(id)}`, 'DELETE').catch(() => {}); };
  function stop(r) { clearTimeout(r.timer); forget(r.session); r.session = ''; r.look = null; r.bringing = false; }
  function failed(r, x) {
    if (r !== run) return;
    stop(r);
    problem(/failed to fetch|networkerror|load failed/i.test(x.message) ? 'Check the connection and try again.' : x.message);
    step('', 'Start again', () => { problem(''); start(r); });
  }
  function finish(r, result) { if (r !== run) return; run = null; stop(r); if (box.open) box.close(); r.done(result); }
  const start = r => (pass.until - Date.now() > 10 * 60000 ? begin(r) : signIn(r)); // enough of the hour left to choose in
  const leave = () => { if (run) finish(run, { files: [], note: '' }); };
  box.querySelector('[data-close]').addEventListener('click', leave);
  box.addEventListener('cancel', leave); // Escape, or the phone's back swipe (back.js)
  box.addEventListener('close', () => { if (!box.open) leave(); }); // it can arrive late, once the box is open again

  window.UASGooglePhotos = {
    on: !!CLIENT_ID,
    box,
    // resolves to { files: [Blob], note: anything to tell the user }; no files if it was closed
    pick: () => new Promise(done => { run = { done, session: '', timer: 0, look: null, bringing: false }; problem(''); box.showModal(); start(run); })
  };
})();

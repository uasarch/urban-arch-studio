/* Site page: the snag list, checklists and site updates of each project, for studio staff on a phone. Same login as the staff page.
   Snags and checklists: every change saves by itself. With no signal, changes wait on the page and are sent when the connection returns.
   Storage: see "The site page" in portal-db.js. A project's file: { snags: [...], checks: [...], phones: { vendor's name: number typed here } }
   snag:  { id, no, title, room, who, due, raised, fixed, show, photos: ["sp:..."] }   fixed = the date, or null
   check: { id, name, room, items: [{ id, t, done }] }                                 done  = the date, or null
   Site updates go straight to the client, so they are sent only by the Post button; until then the form stays open. */
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmtDate = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = x => JSON.parse(JSON.stringify(x));
  const DB = window.UASDB;

  // starting points; every item can be changed or deleted on the project
  const LISTS = {
    'Waterproofing': ['Surface clean, with no loose plaster or dust', 'Pipe joints and floor traps sealed', 'Corners rounded where the wall meets the floor', 'All coats applied, each one dry before the next', 'Coating taken up the walls to the height on the drawing', 'Pond test done with water standing for 48 hours', 'No damp on the ceiling below after the pond test', 'Coating protected with screed before tiling'],
    'Electrical': ['Switch and socket positions match the drawing', 'Conduits fixed firmly before plastering', 'Wire sizes match the load of each circuit', 'Separate circuits for AC, geyser and kitchen appliances', 'Earthing connected and tested', 'Every circuit labelled in the distribution board', 'RCCB trips when its test button is pressed', 'All switches, sockets and lights tested', 'Switch plates level and clean'],
    'Plumbing': ['Inlet and outlet positions match the drawing', 'Pressure test done before closing the walls', 'No leaks at any joint', 'Drain pipes have enough slope', 'Hot water on the left, cold on the right', 'Water drains quickly from every floor trap', 'Taps, showers and flushes tested', 'Shut-off valves easy to reach', 'Photos of hidden pipes taken before closing'],
    'Tiles and stone': ['Tiles match the approved sample and batch', 'Layout and starting point match the drawing', 'No hollow sound when tapped', 'Floor level, with no raised edges', 'Bathroom and balcony floors slope to the drain', 'Joints straight and of equal width', 'Grout filled and the colour approved', 'No chips, cracks or stains', 'Floor covered for protection after laying'],
    'False ceiling': ['Ceiling height matches the drawing', 'Frame fixed firmly at the right spacing', 'Extra support added for fans and heavy lights', 'Wiring, AC pipes and ducts checked before closing', 'Light and AC cutouts match the drawing', 'Access panels left where needed', 'Joints taped and filled, with no cracks', 'Surface level when checked with a light'],
    'Carpentry': ['Plywood grade and brand match the approval', 'Sizes match the drawing and the site', 'Anti-termite treatment done', 'Units level, upright and fixed firmly', 'Laminate or veneer matches the approved sample', 'Edges banded, with no gaps or glue marks', 'Shutters aligned with equal gaps', 'Hinges and channels run smoothly', 'Handles and locks fixed and working', 'Inside of every unit clean and finished'],
    'Painting': ['Walls dry, with no damp patches', 'Putty sanded smooth', 'Primer applied before painting', 'Colour sample approved on the wall', 'Floors, fittings and furniture covered', 'All coats applied', 'Even finish, with no patches or brush marks', 'Corners and edges straight', 'No paint on switches, glass or hardware'],
    'Doors, windows and glass': ['Sizes and opening direction match the drawing', 'Frames upright and fixed firmly', 'Doors open and close without rubbing', 'Locks, stoppers and closers working', 'Gaps around frames sealed', 'No water comes in during a hose test', 'Glass free of scratches and chips', 'Toughened glass mark visible where needed', 'Mosquito mesh fitted and sliding well'],
    'Handover': ['All snags fixed and checked', 'All lights, fans, switches and appliances working', 'All taps, drains and flushes working', 'Deep cleaning done', 'Protection sheets and debris removed', 'All keys labelled and ready', 'Warranty cards and manuals collected', 'As-built drawings ready', 'Care instructions explained to the client', 'Final walk-through done with the client']
  };

  const toast = msg => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, Math.max(2600, msg.length * 55)); };
  const showView = v => {
    ['loginView', 'listView', 'projView'].forEach(id => { $(id).hidden = id !== v; });
    const inside = v !== 'loginView'; // logged in: the studio's menu
    $('siteNav').hidden = inside; $('studioNav').hidden = !inside; document.body.classList.toggle('ad-staff-in', inside);
    document.querySelector('.nav-links').classList.remove('open'); document.querySelector('.nav-toggle').setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
  };

  let projects = [];
  let P = null; // the open project: see openProject
  let tab = 'snags', seg = 'open', openChecks = new Set(), editing = null; // editing = the checklist whose items are being changed

  /* ---------- Saving ----------
     A change is a function that edits the project's file. It shows at once (P.now) and waits in P.todo until it is saved.
     If someone else saved meanwhile, their version is read and the waiting changes are made again on top of it, so a
     change must find things by id and do no harm when it runs twice. */
  const blank = () => ({ snags: [], checks: [] });
  const redo = (base, todo) => { const d = clone(base); todo.forEach(fn => fn(d)); return d; };
  // what the client sees; keys in a fixed order, to compare with what was shared before
  const tidy = (s, photos) => ({ id: s.id, no: s.no, title: s.title, room: s.room || '', raised: s.raised, fixed: s.fixed || null, photos });
  const sharedOf = d => d.snags.filter(s => s.show).map(s => tidy(s, s.photos));
  const sharedKey = p => JSON.stringify(sharedOf(p.base).map(s => ({ ...s, photos: s.photos.map(x => DB.snagPhotoFor(p.id, x)) })));
  const photosIn = d => d.snags.flatMap(s => s.photos);
  const waiting = p => !!p && (p.todo.length > 0 || p.shown !== sharedKey(p));

  function change(fn) {
    P.todo.push(fn); P.now = redo(P.base, P.todo);
    draw(); send(P);
  }
  async function send(p) {
    if (p.sending) return;
    p.sending = true; p.error = ''; drawState();
    try {
      let clashes = 0;
      while (waiting(p)) {
        if (p.todo.length) {
          const n = p.todo.length, next = redo(p.base, p.todo);
          try { p.ver = await DB.saveStudioFile(p.file, next, p.ver); }
          catch (x) {
            if (!x.conflict || ++clashes > 5) throw x;
            const f = await DB.studioFile(p.file);
            p.base = f.data || blank(); p.ver = f.ver;
            await DB.signLibrary(photosIn(p.base)); // the other phone's photos
            p.now = redo(p.base, p.todo);
            if (P === p) draw();
            continue;
          }
          const gone = photosIn(p.base).filter(x => !photosIn(next).includes(x));
          p.base = next; p.todo.splice(0, n); clashes = 0;
          if (gone.length) await DB.removeFiles({ photos: gone });
        }
        if (p.shown !== sharedKey(p)) { const key = sharedKey(p); await DB.shareSnags(p.id, sharedOf(p.base)); p.shown = key; }
      }
    } catch (x) { console.warn(x); p.error = navigator.onLine === false || /fetch|network/i.test(x.message) ? 'No connection.' : x.message || 'Something went wrong.'; }
    p.sending = false;
    if (P === p) drawState();
  }
  const retry = () => { if (P && P.error && !P.sending) send(P); };
  window.addEventListener('online', retry);
  setInterval(retry, 20000);
  window.addEventListener('beforeunload', e => { if (waiting(P) || posting) { e.preventDefault(); e.returnValue = ''; } });
  function drawState() {
    const s = $('saveState');
    s.classList.toggle('bad', !!P.error);
    s.innerHTML = P.error ? `Not saved yet. ${esc(P.error)}<button type="button" id="retry">Try again</button>` : P.sending ? 'Saving…' : P.ver ? 'Saved' : '';
  }

  /* ---------- Projects ---------- */
  let files = {}; // project id: its snags and checklists, for the first screen; null = could not be loaded
  let filesRun = 0, box = ''; // box = the summary box whose list is showing
  async function loadProjects() {
    projects = await DB.siteProjects();
    const run = ++filesRun, got = {};
    drawHome();
    return { files: Promise.all(projects.map(async p => {
      try { got[p.id] = (await DB.studioFile(`site/${p.id}.json`)).data || blank(); } catch (x) { console.warn(p.id, x); got[p.id] = null; }
    })).then(() => { if (run === filesRun) { files = got; drawHome(); } }) }; // all at once, so the cards change places only once
  }
  const inDays = n => { const d = new Date(today() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const isLate = s => !s.fixed && !!s.due && s.due < today();
  const BOXES = [['late', 'Late snags', isLate], ['open', 'Open snags', s => !s.fixed], ['week', 'Fix in 7 days', s => !s.fixed && !!s.due && s.due >= today() && s.due <= inDays(7)]];
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  function drawHome() {
    const known = projects.filter(p => files[p.id]), failed = projects.filter(p => files[p.id] === null);
    const rows = f => known.flatMap(p => files[p.id].snags.filter(f).map(s => ({ p, s })));
    const tiles = BOXES.map(([k, name, f]) => {
      const r = rows(f), n = r.length, bad = k === 'late' && n > 0;
      return `<button type="button" class="ad-due-tile" data-box="${k}" aria-expanded="${box === k}" aria-controls="boxList">
        <span class="ad-due-name">${name} <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
        <span class="ad-due-big${bad ? ' late' : ''}"><b>${n}</b> <span class="st-box-in">${n ? `in ${plural(new Set(r.map(x => x.p.id)).size, 'project')}` : ''}</span></span></button>`;
    }).join('');
    const shown = BOXES.find(b => b[0] === box);
    const list = shown ? rows(shown[2]).sort((a, b) => bySnag(a.s, b.s)) : [];
    $('summary').innerHTML = !known.length && !failed.length ? '' : `<div class="ad-due-tiles st-boxes">${tiles}</div>
      <div class="ad-vdue" id="boxList"${shown ? '' : ' hidden'}>${!shown ? '' : list.map(({ p, s }) => `
        <button class="st-row" type="button" data-go="${esc(p.id)}" data-snagid="${esc(s.id)}"><span class="st-row-main"><b>${esc(s.title)}</b>
          <small>${esc([p.project.title || 'Untitled project', s.room, s.who || 'No one chosen to fix it'].filter(Boolean).join(' · '))}</small>
          <span class="st-chips">${dueChip(s)}</span></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`).join('') || '<p class="st-none">Nothing here.</p>'}</div>
      ${failed.length ? `<p class="st-failed" role="status">The snags of ${esc(failed.map(p => p.project.title || 'Untitled project').join(', '))} could not be loaded, so they are not counted here. Refresh the page to try again.</p>` : ''}`;
    const lateIn = p => files[p.id] ? files[p.id].snags.filter(isLate).length : 0;
    $('projectList').innerHTML = [...projects].sort((a, b) => lateIn(b) - lateIn(a)).map(p => `
      <button class="st-card" type="button" data-open="${esc(p.id)}"><span class="st-row-main"><b>${esc(p.project.title || 'Untitled project')}</b><small>${esc([p.project.client, p.project.location].filter(Boolean).join(' · '))}</small>
        <span class="st-chips">${homeChips(files[p.id], lateIn(p))}</span></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`).join('')
      || '<p class="pt-empty">No projects yet. Add one on the staff page first.</p>';
  }
  function homeChips(f, late) {
    if (f === undefined) return '<small>Loading snags…</small>';
    if (f === null) return '<small>Snags could not be loaded</small>';
    const open = f.snags.filter(s => !s.fixed).length, items = f.checks.flatMap(c => c.items), done = items.filter(i => i.done).length;
    return [late ? chip('bad', 'fa-circle-exclamation', `${late} late`) : '',
      open ? chip('idle', 'fa-circle', plural(open, 'open snag')) : f.snags.length ? chip('good', 'fa-circle-check', 'All snags fixed') : '',
      items.length ? chip(done === items.length ? 'good' : 'idle', done === items.length ? 'fa-circle-check' : 'fa-list-check', `Checklists ${done} of ${items.length}`) : ''].join('')
      || '<small>No snags or checklists yet</small>';
  }
  $('summary').addEventListener('click', async e => {
    const t = e.target.closest('[data-box]'), g = e.target.closest('[data-go]');
    if (t) { const k = t.dataset.box; box = box === k ? '' : k; drawHome(); refocus(`[data-box="${k}"]`); }
    else if (g && await openProject(g.dataset.go)) {
      const s = P.now.snags.find(x => x.id === g.dataset.snagid);
      if (s) editSnag(s); else toast('This snag has been deleted.');
    }
  });
  // the counts beside Enquiries and Notifications in the menu
  function menuCounts() {
    const put = (id, n) => { $(id).hidden = !n; $(id).textContent = n; };
    DB.enquiries().then(r => put('enqCount', r.list.filter(x => x.status === 'new').length)).catch(() => {});
    DB.logins().then(r => put('noteCount', r.list.filter(x => !x.seen_at).length)).catch(() => {});
  }
  let opening = false;
  async function openProject(id) {
    const pr = projects.find(p => p.id === id);
    if (!pr || opening) return false;
    opening = true;
    try {
      const file = `site/${id}.json`, [f, up] = await Promise.all([DB.studioFile(file), DB.siteUpdates(id)]), base = f.data || blank();
      await DB.signLibrary([...photosIn(base), ...updPhotos(up.updates)]);
      P = { id, file, title: pr.project.title || 'Untitled project', base, now: clone(base), ver: f.ver, todo: [], sending: false, error: '', rooms: [], vendors: [], updates: up.updates, stages: up.stages,
        shown: JSON.stringify(pr.snags.map(s => tidy(s, s.photos || []))) };
    } catch (x) { toast(`The project could not be opened. ${x.message}`); return false; }
    finally { opening = false; }
    tab = 'snags'; seg = 'open'; openChecks = new Set(); editing = null;
    $('pjTitle').textContent = P.title;
    history.replaceState(null, '', `?project=${encodeURIComponent(id)}`);
    draw(); drawState(); showView('projView');
    const p = P;
    DB.roomNames(id).then(r => { p.rooms = r; if (P === p) drawLists(); }).catch(() => {}); // only suggestions
    DB.siteVendors(id).then(v => { p.vendors = v; if (P === p) drawLists(); }).catch(() => {});
    if (waiting(P)) send(P); // what the client sees fell behind last time
    return true;
  }

  /* ---------- Drawing ---------- */
  const chip = (kind, icon, text) => `<span class="chip ${kind}"><i class="fa-solid ${icon}" aria-hidden="true"></i>${esc(text)}</span>`;
  const options = list => [...new Set(list.filter(Boolean))].map(x => `<option value="${esc(x)}">`).join('');
  const drawLists = () => {
    $('rooms').innerHTML = options([...P.rooms, ...P.now.snags.map(s => s.room), ...P.now.checks.map(c => c.room)]);
    $('people').innerHTML = options([...P.now.snags.map(s => s.who), ...P.vendors.map(v => v.name)]);
  };
  const doneIn = c => c.items.filter(i => i.done).length;
  function draw() {
    const openN = P.now.snags.filter(s => !s.fixed).length;
    document.querySelectorAll('#tabs button').forEach(b => {
      b.setAttribute('aria-selected', b.dataset.tab === tab);
      b.textContent = { snags: `Snags (${openN} open)`, checks: `Checklists (${P.now.checks.length})`, updates: `Updates (${P.updates.length})` }[b.dataset.tab];
    });
    $('addBtn').innerHTML = `<i class="fa-solid fa-plus" aria-hidden="true"></i> ${{ snags: 'Add snag', checks: 'Add checklist', updates: 'Post update' }[tab]}`;
    // a phone shows the pane of the chosen tab; a wide screen shows them all, side by side
    const pane = (k, name, add, html) => `<section class="st-pane${tab === k ? ' on' : ''}"><div class="st-pane-head"><h2>${name}</h2><button class="ad-btn small" type="button" data-add="${k}"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${add}</button></div>${html}</section>`;
    $('panel').innerHTML = pane('snags', 'Snags', 'Add snag', snagsHtml(openN)) + pane('checks', 'Checklists', 'Add checklist', checksHtml()) + pane('updates', 'Site updates', 'Post update', updatesHtml());
    drawLists();
  }
  const dueChip = s => s.fixed ? chip('good', 'fa-circle-check', `Fixed ${fmtDate(s.fixed)}`)
    : !s.due ? chip('idle', 'fa-circle', 'Open')
    : s.due < today() ? chip('bad', 'fa-circle-exclamation', `Late, was due ${fmtDate(s.due)}`)
    : chip('idle', 'fa-calendar', `Fix by ${fmtDate(s.due)}`);
  // open ones first, the most urgent on top; then the fixed ones, the latest on top
  const bySnag = (a, b) => !!a.fixed - !!b.fixed || (a.fixed ? b.fixed.localeCompare(a.fixed) : (a.due || '9999').localeCompare(b.due || '9999')) || b.no - a.no;
  function snagsHtml(openN) {
    const all = P.now.snags;
    if (!all.length) return '<p class="pt-empty">No snags yet. Add one when you see something that has to be fixed.</p>';
    const segs = [['open', `Open (${openN})`], ['fixed', `Fixed (${all.length - openN})`], ['all', `All (${all.length})`]];
    const list = all.filter(s => seg === 'all' || (seg === 'fixed') === !!s.fixed).sort(bySnag);
    return `<div class="st-snag-bar"><div class="ad-seg" role="tablist" aria-label="Show snags">${segs.map(([k, t]) => `<button type="button" role="tab" data-seg="${k}" aria-selected="${k === seg}">${t}</button>`).join('')}</div>
        ${openN ? '<button class="ad-btn ghost small" type="button" data-sendlist><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Send to vendor</button>' : ''}</div>
      <div class="st-list">${list.map(s => `
        <button class="st-row" type="button" data-snag="${esc(s.id)}">
          ${s.photos[0] && DB.photoUrl(s.photos[0]) ? `<img class="st-pic" src="${esc(DB.photoUrl(s.photos[0]))}" alt="" loading="lazy">` : '<span class="st-pic"><i class="fa-regular fa-image" aria-hidden="true"></i></span>'}
          <span class="st-row-main"><b>${s.no}. ${esc(s.title)}</b><small>${esc([s.room, s.who].filter(Boolean).join(' · '))}</small>
            <span class="st-chips">${dueChip(s)}${s.show ? chip('idle', 'fa-eye', 'Client sees') : ''}</span></span>
        </button>`).join('') || '<p class="pt-empty">Nothing here.</p>'}</div>`;
  }
  function updatesHtml() {
    if (!P.updates.length) return '<p class="pt-empty">No site updates yet. Post one with photos when there is progress to show the client.</p>';
    return `<div class="st-list">${[...P.updates].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(u => {
      const n = (u.photos || []).length, first = n && DB.photoUrl(u.photos[0]);
      return `<button class="st-row" type="button" data-upd="${esc(DB.updateKey(u))}">
          ${first ? `<img class="st-pic" src="${esc(first)}" alt="" loading="lazy">` : '<span class="st-pic"><i class="fa-regular fa-image" aria-hidden="true"></i></span>'}
          <span class="st-row-main"><b class="st-upd-note">${esc(u.note)}</b><small>${esc([fmtDate(u.date), u.stage || 'General', n && plural(n, 'photo')].filter(Boolean).join(' · '))}</small></span>
        </button>`; }).join('')}</div>`;
  }
  function checkItem(c, i, edit) {
    const key = `${esc(c.id)}:${esc(i.id)}`, t = esc(i.t);
    return `<div class="st-item">${edit
      ? `<input class="ad-in" data-text="${key}" value="${t}" aria-label="Item"><button class="ad-icon del" type="button" data-delitem="${key}" aria-label="Delete ${t}"><i class="fa-solid fa-trash"></i></button>`
      : `<label><input type="checkbox" data-tick="${key}"${i.done ? ' checked' : ''}><span>${t}${i.done ? `<small>Checked ${fmtDate(i.done)}</small>` : ''}</span></label><button class="ad-icon" type="button" data-tosnag="${key}" aria-label="Add a snag for: ${t}" title="Add a snag"><i class="fa-solid fa-triangle-exclamation"></i></button>`}</div>`;
  }
  function checksHtml() {
    if (!P.now.checks.length) return '<p class="pt-empty">No checklists yet. Add one for a trade, such as waterproofing or painting, and tick the items as you check them.</p>';
    return P.now.checks.map(c => {
      const id = esc(c.id), open = openChecks.has(c.id), n = doneIn(c), full = n > 0 && n === c.items.length, edit = editing === c.id;
      return `<div class="st-check">
        <button class="st-check-head" type="button" data-toggle="${id}" aria-expanded="${open}"><i class="fa-solid fa-chevron-${open ? 'down' : 'right'}" aria-hidden="true"></i>
          <span class="st-row-main"><b>${esc(c.name)}</b>${c.room ? `<small>${esc(c.room)}</small>` : ''}</span>${chip(full ? 'good' : 'idle', full ? 'fa-circle-check' : 'fa-list-check', `${n} of ${c.items.length}`)}</button>
        ${!open ? '' : `<div class="st-check-body">
          ${c.items.map(i => checkItem(c, i, edit)).join('')}
          ${edit ? `<form class="st-item" data-additem="${id}"><input class="ad-in" name="t" placeholder="Add an item" aria-label="Add an item" autocomplete="off"><button class="ad-icon" type="submit" aria-label="Add"><i class="fa-solid fa-plus"></i></button></form>` : ''}
          <div class="st-check-acts"><button class="ad-btn ghost small" type="button" data-edit="${id}">${edit ? 'Done' : 'Change the items'}</button>${edit ? `<button class="ad-btn danger small" type="button" data-delcheck="${id}">Delete checklist</button>` : ''}</div>
        </div>`}
      </div>`;
    }).join('');
  }

  /* ---------- Checklists ---------- */
  const itemOf = (d, key) => { const [c, i] = key.split(':'), list = d.checks.find(x => x.id === c); return list && list.items.find(x => x.id === i); };
  const refocus = sel => { const el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
  $('panel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.add) { tab = d.add; addNew(); }
    else if (d.seg) { seg = d.seg; draw(); refocus(`[data-seg="${seg}"]`); }
    else if (d.snag) editSnag(P.now.snags.find(s => s.id === d.snag));
    else if ('sendlist' in d) openSend();
    else if (d.upd) editUpdate(P.updates.find(u => DB.updateKey(u) === d.upd));
    else if (d.toggle) { if (!openChecks.delete(d.toggle)) openChecks.add(d.toggle); editing = null; draw(); refocus(`[data-toggle="${d.toggle}"]`); }
    else if (d.edit) { editing = editing === d.edit ? null : d.edit; draw(); refocus(`[data-edit="${d.edit}"]`); }
    else if (d.delitem) { const [c, i] = d.delitem.split(':'); change(x => { const l = x.checks.find(y => y.id === c); if (l) l.items = l.items.filter(y => y.id !== i); }); }
    else if (d.delcheck) {
      const c = P.now.checks.find(x => x.id === d.delcheck);
      if (confirm(`Delete the checklist “${c.name}${c.room ? `, ${c.room}` : ''}”?`)) { editing = null; change(x => { x.checks = x.checks.filter(y => y.id !== c.id); }); }
    }
    else if (d.tosnag) { const c = P.now.checks.find(x => x.id === d.tosnag.split(':')[0]); editSnag(null, { title: `${itemOf(P.now, d.tosnag).t}: `, room: c.room }); }
  });
  $('panel').addEventListener('change', e => {
    const { tick, text } = e.target.dataset;
    if (tick) {
      const done = e.target.checked ? today() : null;
      change(d => { const i = itemOf(d, tick); if (i) i.done = done; });
      refocus(`[data-tick="${tick}"]`);
    } else if (text) {
      const t = e.target.value.trim();
      if (!t) { e.target.value = itemOf(P.now, text).t; return; }
      // not redrawn: the next box may already have the cursor
      P.todo.push(d => { const i = itemOf(d, text); if (i) i.t = t; }); P.now = redo(P.base, P.todo); send(P);
    }
  });
  $('panel').addEventListener('submit', e => {
    e.preventDefault();
    const c = e.target.dataset.additem, t = e.target.elements.t.value.trim(), id = newId();
    if (!t) return;
    change(d => { const l = d.checks.find(y => y.id === c); if (l && !l.items.some(i => i.id === id)) l.items.push({ id, t, done: null }); });
    refocus(`[data-additem="${c}"] input`);
  });
  const checkBox = $('checkDialog'), checkForm = $('checkForm');
  checkForm.elements.kind.innerHTML = [...Object.keys(LISTS).map(k => `<option>${esc(k)}</option>`), '<option value="">A list of my own</option>'].join('');
  checkForm.elements.kind.addEventListener('change', e => { $('ownName').hidden = !!e.target.value; });
  checkForm.addEventListener('submit', e => {
    e.preventDefault();
    const f = checkForm.elements, kind = f.kind.value, name = kind || f.name.value.trim(), id = newId();
    if (!name) { f.name.focus(); return; }
    const c = { id, name, room: f.room.value.trim(), items: (LISTS[kind] || []).map((t, n) => ({ id: `${id}-${n}`, t, done: null })) };
    checkBox.close(); openChecks = new Set([id]); editing = kind ? null : id;
    change(d => { if (!d.checks.some(x => x.id === id)) d.checks.push(clone(c)); });
    document.querySelector(`[data-toggle="${id}"]`).scrollIntoView({ block: 'center' });
  });

  /* ---------- Snags ---------- */
  const snagBox = $('snagDialog'), snagForm = $('snagForm');
  let snag = null, pics = [], before = '', saving = false; // the snag being edited (null: a new one), and its photos: stored ones, or new ones as data
  const formText = () => JSON.stringify([...['title', 'room', 'who', 'due'].map(k => snagForm.elements[k].value), snagForm.elements.fixed.checked, snagForm.elements.show.checked, pics]);
  const snagSay = msg => { $('snagError').textContent = msg; $('snagError').hidden = !msg; };
  const picsHtml = list => list.map((s, k) => `<figure><img src="${esc(DB.photoUrl(s))}" alt="Photo ${k + 1}"><button type="button" data-unpic="${k}" aria-label="Remove photo ${k + 1}">✕</button></figure>`).join('');
  const drawPics = () => { $('snagPics').innerHTML = picsHtml(pics); };
  function editSnag(s, start = {}) {
    snag = s; pics = s ? [...s.photos] : [];
    const f = snagForm.elements, v = s || start;
    ['title', 'room', 'who', 'due'].forEach(k => { f[k].value = v[k] || ''; });
    f.fixed.checked = !!(s && s.fixed); f.show.checked = !!(s && s.show);
    $('snagTitle').textContent = s ? `Snag ${s.no}` : 'Add a snag'; $('snagDel').hidden = !s;
    snagSay(''); drawPics(); before = formText(); snagBox.showModal(); snagForm.scrollTop = 0;
  }
  const closeSnag = () => { if (!saving && (formText() === before || confirm('Close without saving this snag?'))) snagBox.close(); };
  snagBox.addEventListener('cancel', e => { if (e.target === snagBox) { e.preventDefault(); closeSnag(); } }); // the Escape key, or Back on a phone
  snagBox.querySelector('[data-close]').addEventListener('click', closeSnag);
  checkBox.querySelector('[data-close]').addEventListener('click', () => checkBox.close());
  $('snagPics').addEventListener('click', e => {
    const b = e.target.closest('[data-unpic]'), img = e.target.closest('img');
    if (b && !saving) { pics.splice(+b.dataset.unpic, 1); drawPics(); }
    else if (img && /^https?:/.test(img.src)) window.open(img.src, '_blank', 'noopener'); // full size
  });
  // smaller photos upload quicker on site, and the free storage lasts longer
  const shrink = file => new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not an image')); };
    img.src = url;
  });
  let reading = Promise.resolve();
  $('snagFile').addEventListener('change', e => {
    const files = [...e.target.files], mine = pics;
    e.target.value = '';
    reading = reading.then(async () => {
      for (const f of files) { try { mine.push(await shrink(f)); } catch (x) { snagSay(`${f.name} isn't a photo the browser can read.`); } }
      if (mine === pics) drawPics();
    });
  });
  snagForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (saving) return;
    const f = snagForm.elements, p = P, old = snag;
    if (!f.title.value.trim()) { snagSay('Write what is wrong.'); f.title.focus(); return; }
    saving = true; $('snagSave').disabled = $('snagDel').disabled = true; snagSay('');
    try {
      await reading;
      for (let k = 0; k < pics.length; k++) {
        if (!pics[k].startsWith('data:')) continue;
        $('snagSave').textContent = 'Uploading photos…';
        pics[k] = await DB.uploadSnagPhoto(p.id, pics[k]);
      }
    } catch (x) {
      snagSay(`The photos could not be uploaded, so the snag is not saved yet. ${/fetch|network/i.test(x.message) ? 'Check the connection' : x.message} and try again.`);
      return;
    } finally { saving = false; $('snagSave').disabled = $('snagDel').disabled = false; $('snagSave').textContent = 'Save snag'; }
    const v = { title: f.title.value.trim(), room: f.room.value.trim(), who: f.who.value.trim(), due: f.due.value || null, show: f.show.checked, photos: [...pics] };
    v.fixed = f.fixed.checked ? (old && old.fixed) || today() : null;
    const id = old ? old.id : newId(), raised = today();
    snagBox.close();
    change(d => {
      let s = d.snags.find(x => x.id === id);
      if (!s) {
        if (old) return; // deleted on another phone
        d.snags.push(s = { id, no: Math.max(0, ...d.snags.map(x => x.no)) + 1, raised });
      }
      Object.assign(s, clone(v));
    });
  });
  $('snagDel').addEventListener('click', () => {
    const { id, no } = snag;
    if (!confirm(`Delete snag ${no} and its photos?`)) return;
    snagBox.close(); change(d => { d.snags = d.snags.filter(x => x.id !== id); });
  });

  /* ---------- A vendor's open snags, as a PDF (snag-pdf.js) and a WhatsApp message ---------- */
  const sendBox = $('sendDialog'), whoKey = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const waNum = ph => { let d = String(ph || '').replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 10) d = '91' + d; return d.length >= 11 ? d : ''; };
  let sendRun = 0, sendFile = null; // the PDF is made as soon as a vendor is chosen: a phone allows sharing only right after a tap
  const sendRows = () => P.now.snags.filter(s => !s.fixed && whoKey(s.who) === $('sendWho').value).sort(bySnag);
  const sendName = () => $('sendWho').selectedOptions[0].dataset.name;
  function openSend() {
    const by = new Map(), open = P.now.snags.filter(s => !s.fixed), none = open.filter(s => !whoKey(s.who)).length;
    open.forEach(s => { const k = whoKey(s.who); if (k) by.set(k, { name: s.who.trim(), n: (by.get(k) || { n: 0 }).n + 1 }); });
    if (!by.size) return toast('First open a snag and fill in “Who will fix it”.');
    $('sendWho').innerHTML = [...by].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([k, v]) => `<option value="${esc(k)}" data-name="${esc(v.name)}">${esc(v.name)} (${plural(v.n, 'snag')})</option>`).join('');
    $('sendNone').hidden = !none; $('sendNone').textContent = `${plural(none, 'open snag')} ${none === 1 ? 'has' : 'have'} no one chosen to fix ${none === 1 ? 'it' : 'them'}, so no vendor gets ${none === 1 ? 'it' : 'them'}.`;
    sendBox.showModal(); makeSend();
  }
  async function makeSend() {
    const run = ++sendRun, rows = sendRows(), key = $('sendWho').value, who = sendName(), v = P.vendors.find(x => whoKey(x.name) === key);
    const say = (msg, bad) => { $('sendState').textContent = msg; $('sendState').classList.toggle('bad', !!bad); };
    $('sendList').innerHTML = rows.map(s => `<li><b>${s.no}. ${esc(s.title)}</b><small>${esc([s.room, s.due && `${isLate(s) ? 'Late, was due' : 'Fix by'} ${fmtDate(s.due)}`, s.photos.length && plural(s.photos.length, 'photo')].filter(Boolean).join(' · '))}</small></li>`).join('');
    $('sendPhone').value = (P.now.phones || {})[key] || (v && v.phone) || '';
    sendFile = null; $('sendShare').disabled = $('sendSave').disabled = true; say('Making the PDF…');
    try {
      const pr = projects.find(x => x.id === P.id), name = `Snags - ${P.title} - ${who} - ${today()}`.replace(/[\\/:*?"<>|\n]+/g, ' ').replace(/\s+/g, ' ') + '.pdf';
      const r = await window.snagPdf({ project: P.title, place: pr && pr.project.location, who, date: fmtDate(today()), name, snags: rows.map(s => ({ no: s.no, title: s.title, room: s.room, due: fmtDate(s.due), late: isLate(s), photos: s.photos.map(x => DB.photoUrl(x)) })) });
      if (run !== sendRun) return; // another vendor was chosen meanwhile
      sendFile = r.file;
      const can = !!(navigator.canShare && navigator.canShare({ files: [sendFile] })) && matchMedia('(pointer: coarse)').matches;
      $('sendShare').hidden = !can; $('sendSave').classList.toggle('ghost', can);
      $('sendShare').disabled = $('sendSave').disabled = false;
      say(r.missing ? `${plural(r.missing, 'photo')} could not be loaded, so ${r.missing === 1 ? 'it is' : 'they are'} not in the PDF. Refresh the page and try again before you send it.`
        : can ? 'The PDF is ready. Tap Share PDF, then choose WhatsApp and the vendor.' : 'The PDF is ready. Download it, open the chat, and attach it there.', !!r.missing);
    } catch (x) { console.warn(x); if (run === sendRun) say('The PDF could not be made. Refresh the page and try again. The WhatsApp message below still works.', true); }
  }
  $('sendWho').addEventListener('change', makeSend);
  sendBox.querySelector('[data-close]').addEventListener('click', () => sendBox.close());
  sendBox.addEventListener('close', () => { sendRun++; sendFile = null; });
  $('sendShare').addEventListener('click', async () => {
    try { await navigator.share({ files: [sendFile] }); } // the file alone: with a text beside it, some phones send only the text
    catch (x) { if (x.name !== 'AbortError') { console.warn(x); $('sendState').textContent = 'The phone could not share it. Download the PDF and attach it in WhatsApp.'; } }
  });
  $('sendSave').addEventListener('click', () => {
    const a = document.createElement('a'), url = URL.createObjectURL(sendFile);
    a.href = url; a.download = sendFile.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  $('sendChat').addEventListener('click', () => {
    const typed = $('sendPhone').value.trim(), num = waNum(typed), key = $('sendWho').value, rows = sendRows(), some = rows.slice(0, 25);
    if (typed && !num) { $('sendState').textContent = 'That number looks too short. Type all 10 digits.'; $('sendState').classList.add('bad'); $('sendPhone').focus(); return; }
    const msg = `Hello ${sendName()},\n\nPlease fix these at ${P.title}:\n\n${some.map(s => `${s.no}. ${s.title}${s.room ? ` (${s.room})` : ''}${s.due ? `, ${isLate(s) ? 'was due' : 'by'} ${fmtDate(s.due)}` : ''}`).join('\n')}${rows.length > 25 ? `\nand ${rows.length - 25} more, in the PDF` : ''}\n\nPlease send a photo here when each one is done.\n\nUrban Arch Studio`;
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener'); // no number: WhatsApp asks whom to send it to
    const v = P.vendors.find(x => whoKey(x.name) === key), known = (P.now.phones || {})[key] || (v && v.phone) || '';
    if (num && num !== waNum(known)) change(d => { d.phones = { ...d.phones, [key]: typed }; }); // kept for next time
  });

  /* ---------- Site updates ----------
     update: { id, date, stage, note, photos: ["sp:..."] }, in the project's row, where the client reads them */
  const updBox = $('updDialog'), updForm = $('updForm'), updPhotos = list => list.flatMap(u => u.photos || []);
  // the update being edited (null: a new one), its id, its photos, and the photos uploaded since the form was opened
  let upd = null, updId = '', updPics = [], updSent = [], updBefore = '', posting = false, updReading = Promise.resolve();
  const updText = () => JSON.stringify([...['note', 'stage', 'date'].map(k => updForm.elements[k].value), updPics]);
  const updSay = msg => { $('updError').textContent = msg; $('updError').hidden = !msg; };
  const drawUpdPics = () => { $('updPics').innerHTML = picsHtml(updPics); };
  const whyNot = x => navigator.onLine === false || /fetch|network/i.test(x.message) ? 'Check the connection and try again.' : x.message;
  function editUpdate(u) {
    upd = u; updId = (u && u.id) || newId(); updPics = u ? [...(u.photos || [])] : []; updSent = [];
    const f = updForm.elements, on = P.stages.find(s => s.actual && s.actual[0] && (+s.progress || 0) < 100); // under way now
    const stage = u ? u.stage || '' : on ? on.name : '';
    f.stage.innerHTML = [...new Set([...P.stages.map(s => s.name), stage].filter(Boolean))].map(s => `<option>${esc(s)}</option>`).join('') + '<option value="">General</option>';
    f.stage.value = stage; f.note.value = u ? u.note : ''; f.date.value = u ? u.date : today();
    $('updTitle').textContent = u ? 'Edit site update' : 'Post a site update'; $('updDel').hidden = !u;
    updLabel(); updSay(''); drawUpdPics(); updBefore = updText(); updBox.showModal(); updForm.scrollTop = 0;
  }
  const updLabel = t => { $('updSave').textContent = t || (upd ? 'Save changes' : 'Post to client'); };
  const updBusy = on => { posting = on; ['updSave', 'updDel', 'updFile', 'updGoogle'].forEach(id => { $(id).disabled = on; }); if (!on) updLabel(); };
  // the client's login can open its project's folder, so photos that no update uses don't stay there
  const clearPhotos = (list, photos) => { const used = new Set(updPhotos(list)), gone = photos.filter(x => !used.has(x)); return gone.length ? DB.removeFiles({ photos: gone }) : null; };
  function closeUpd() {
    if (posting || (updText() !== updBefore && !confirm(upd ? 'Close without saving the changes?' : 'Close without posting this update?'))) return;
    updBox.close();
    const p = P, sent = updSent;
    // a post that seemed to fail may have arrived: look at what is there before removing its photos
    if (sent.length) DB.siteUpdates(p.id).then(r => { p.updates = r.updates; if (P === p) draw(); return clearPhotos(r.updates, sent); }).catch(x => console.warn(x));
  }
  updBox.addEventListener('cancel', e => { if (e.target === updBox) { e.preventDefault(); closeUpd(); } });
  updBox.querySelector('[data-close]').addEventListener('click', closeUpd);
  $('updPics').addEventListener('click', e => {
    const b = e.target.closest('[data-unpic]'), img = e.target.closest('img');
    if (b && !posting) { updPics.splice(+b.dataset.unpic, 1); drawUpdPics(); }
    else if (img && /^https?:/.test(img.src)) window.open(img.src, '_blank', 'noopener');
  });
  $('updFile').addEventListener('change', e => {
    const files = [...e.target.files], mine = updPics;
    e.target.value = '';
    updReading = updReading.then(async () => {
      for (const f of files) { try { mine.push(await shrink(f)); } catch (x) { updSay(`${f.name} isn't a photo the browser can read.`); } }
      if (mine === updPics) drawUpdPics();
    });
  });
  const GP = window.UASGooglePhotos;
  $('updGoogle').hidden = !(GP && GP.on);
  $('updGoogle').addEventListener('click', async () => {
    const mine = updPics;
    updSay('');
    const { files, note } = await GP.pick();
    let bad = 0;
    updReading = updReading.then(async () => {
      for (const f of files) { try { mine.push(await shrink(f)); } catch (x) { bad++; } }
      if (mine !== updPics) return;
      drawUpdPics();
      if (bad || note) updSay([bad ? `${bad} of the photos could not be read.` : '', note].filter(Boolean).join(' '));
    });
  });
  // writes the list, then shows it as it is on the server, with what other phones posted
  async function saveUpdates(p, fn) {
    p.updates = await DB.changeUpdates(p.id, today(), fn);
    await DB.signLibrary(updPhotos(p.updates));
    draw();
  }
  updForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (posting) return;
    const f = updForm.elements, p = P, old = upd, key = old && DB.updateKey(old), note = f.note.value.trim();
    if (!note) { updSay('Write what happened.'); f.note.focus(); return; }
    updSay(''); updBusy(true);
    try {
      await updReading;
      const total = updPics.filter(x => x.startsWith('data:')).length;
      for (let k = 0, n = 0; k < updPics.length; k++) {
        if (!updPics[k].startsWith('data:')) continue;
        updLabel(`Uploading photo ${++n} of ${total}…`);
        updPics[k] = await DB.uploadPhoto(p.id, updPics[k]); updSent.push(updPics[k]);
      }
      updLabel(old ? 'Saving…' : 'Posting…');
      const v = { id: updId, date: f.date.value || today(), stage: f.stage.value, note, photos: [...updPics] };
      await saveUpdates(p, list => {
        const i = list.findIndex(u => u.id === updId || (old && DB.updateKey(u) === key));
        if (i >= 0) return list.map((u, k) => (k === i ? v : u));
        if (old) throw new Error('This update has been deleted on another phone or computer.');
        return [v, ...list];
      });
    } catch (x) { console.warn(x); updSay(`${old ? 'The changes are not saved' : 'The update is not posted'} yet. ${whyNot(x)}`); return; }
    finally { updBusy(false); }
    updBox.close();
    clearPhotos(p.updates, [...updSent, ...((old && old.photos) || [])]);
    toast(old ? 'Saved. The client sees the changes.' : 'Posted. The client can see it now.');
  });
  $('updDel').addEventListener('click', async () => {
    const p = P, old = upd, key = DB.updateKey(old);
    if (posting || !confirm('Delete this update and its photos? The client will no longer see it.')) return;
    updSay(''); updBusy(true);
    try { await saveUpdates(p, list => list.filter(u => DB.updateKey(u) !== key)); }
    catch (x) { console.warn(x); updSay(`The update is not deleted yet. ${whyNot(x)}`); return; }
    finally { updBusy(false); }
    updBox.close();
    clearPhotos(p.updates, [...updSent, ...(old.photos || [])]);
    toast('Update deleted.');
  });

  /* ---------- Page buttons and log in ---------- */
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.tab; editing = null; draw(); } });
  function addNew() {
    if (tab === 'snags') return editSnag(null);
    if (tab === 'updates') return editUpdate(null);
    checkForm.reset(); $('ownName').hidden = true; checkBox.showModal();
  }
  $('addBtn').addEventListener('click', addNew);
  $('saveState').addEventListener('click', e => { if (e.target.id === 'retry') retry(); });
  const toList = async () => {
    files[P.id] = P.base; // what is saved, until the files are read again
    try { await loadProjects(); } catch (x) { toast(x.message); return; }
    P = null; history.replaceState(null, '', location.pathname); showView('listView');
  };
  $('back').addEventListener('click', () => { if (!waiting(P) || confirm('Some changes are not saved yet and will be lost. Leave this project?')) toList(); });
  $('projectList').addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) openProject(b.dataset.open); });
  $('logout').addEventListener('click', async () => {
    if (waiting(P) && !confirm('Some changes are not saved yet and will be lost. Log out?')) return;
    await DB.logout('staff'); projects = []; files = {}; filesRun++; box = ''; $('summary').innerHTML = $('projectList').innerHTML = ''; P = null; $('loginForm').reset(); showView('loginView'); });
  async function start() {
    const loading = await loadProjects();
    menuCounts();
    const id = new URLSearchParams(location.search).get('project');
    if (id && await openProject(id)) return;
    await Promise.race([loading.files, new Promise(f => setTimeout(f, 2500))]); // a moment for the counts, so the cards don't move once they are on screen
    showView('listView');
  }
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('.pt-submit'), say = msg => { $('loginError').textContent = msg; $('loginError').hidden = !msg; };
    if (!f.username.value.trim() || !f.password.value) return say('Please enter your username and password.');
    if (!DB) return say('The login service didn\'t load. Check your internet connection and refresh the page.');
    btn.disabled = true; say('');
    try {
      await DB.login('staff', f.username.value, f.password.value);
      if (!(await DB.isStaff('staff'))) { await DB.logout('staff'); return say('This login isn\'t a studio staff login.'); }
      await start();
    } catch (x) {
      say(x.status === 400 || /invalid/i.test(x.message) ? 'That username and password don\'t match.' : /fetch|network/i.test(x.message) ? 'Couldn\'t reach the server. Check your internet connection and try again.' : x.message);
    } finally { btn.disabled = false; }
  });
  // the phone's back swipe: closes a pop-up first, then goes back to the list of projects (back.js)
  if (window.UASBack) window.UASBack([
    { on: $('projView'), open: () => !$('projView').hidden, close: () => $('back').click() },
    ...[...document.querySelectorAll('dialog')].map(window.UASBack.dialog)]);
  (async () => {
    try { if (DB && await DB.user('staff') && await DB.isStaff('staff')) return await start(); } catch (x) { console.warn(x); }
    showView('loginView');
  })();
})();

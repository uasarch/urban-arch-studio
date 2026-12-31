/* Studio admin. Staff log in against the studio's database (portal-db.js / Supabase) and edit the client
   projects stored there; clients see the changes in the portal. Client logins are created and changed by
   the server function "manage-client" (supabase/manage-client.ts), so passwords never sit in this page's data. */
(() => {
  if (!window.portalData) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rupees = n => '₹' + Math.round(n || 0).toLocaleString('en-IN');
  const now = new Date();
  const todayISO = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const fmtDate = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const randomPass = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from({ length: 8 }, () => c[Math.floor(Math.random() * c.length)]).join(''); };
  const DB = window.UASDB;
  const PH = src => (DB ? DB.photoUrl(src) : src); // private site photos -> signed links

  let data = { clients: [], projects: [] };
  let logins = { off: false, list: [] }; // client logins, newest first (Notifications)
  const reload = async () => {
    const next = await DB.load('staff');
    await DB.loadPrivate(next.projects);
    data = next; window.portalBoq.off = !!data.approvalsOff;
  };
  // a client is shown the studio's unsent BOQ only as a tentative schedule, so only then may it be in the project's row
  const draftShown = p => window.portalBoq.payState(p).state === 'tentative';
  // at log in: move private details out of any row that still has them (rows saved before the split, and a tentative
  // BOQ the client has approved since)
  async function splitRows() {
    let left = 0;
    for (const p of data.projects) {
      const stray = (p.vendorPays || []).some(v => !v.show && v.inv && v.inv.file && !v.inv.file.startsWith('studio-library/'));
      if (p.split && !stray && !(p.rowDraft && !draftShown(p))) continue;
      try {
        const old = await DB.placeInvoices(p);
        if (!(await DB.splitProject(p, draftShown(p)))) left++;
        else if (old.length) await DB.removeFiles({ drawings: old });
      } catch (x) { console.warn(p.id, x); left++; }
    }
    if (left) toast(`The private details of ${left} project${left === 1 ? '' : 's'} could not be moved yet. Refresh the page to try again.`);
  }
  // Client logins live in data.clients; a project names its login in project.login.username.
  // One client can have several projects on the same login.
  const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const clientOf = u => data.clients.find(c => same(c.username, u));
  const projectsOn = (u, exceptId) => data.projects.filter(p => p.id !== exceptId && same(p.login.username, u));
  let cur = null;        // project being edited (a working copy)
  let tab = 'details';
  let dirty = false;

  const toast = msg => {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, Math.max(2600, msg.length * 55));
  };
  // run one server job at a time; show its error, if any, and say whether it worked
  let working = false;
  const busy = async fn => {
    if (working) return false;
    working = true; document.body.classList.add('ad-busy');
    try { await fn(); return true; }
    catch (x) { toast(x && x.message ? x.message : 'Something went wrong. Please try again.'); return false; }
    finally { working = false; document.body.classList.remove('ad-busy'); }
  };
  const setDirty = v => {
    dirty = v;
    const s = $('saveState');
    s.textContent = v ? 'Unsaved changes' : (cur && cur.project.updated ? `Saved · updated ${fmtDate(cur.project.updated)}` : '');
    s.classList.toggle('dirty', v);
  };
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  const totals = pr => {
    const every = (pr.boq || []).flatMap(allItems);
    const contract = every.reduce((t, i) => t + (+i[1] || 0) * (+i[3] || 0), 0);
    const gstPct = Math.max(0, +((pr.project || {}).gst) || 0), gst = contract * gstPct / 100, total = contract + gst; // payments are shares of the total with GST
    const done = every.reduce((t, i) => t + (+i[1] || 0) * (+i[3] || 0) * (+i[4] || 0) / 100, 0);
    // the BOQ value the instalments follow: the studio's latest BOQ while the client hasn't approved it (a tentative
    // schedule), the approved one after (final); see portalBoq.payState in portal-report.js.
    // Without a BOQ the instalments are typed amounts (amt), and the payments' total is their sum
    const payContract = window.portalBoq.payContract(pr);
    const payBase = payContract > 0 ? payContract : (pr.payments || []).reduce((s, p) => s + Math.max(0, +p.amt || 0), 0);
    return { contract, gstPct, gst, total, payContract, payBase, progress: contract ? done / contract * 100 : 0 };
  };

  /* ---------- Views ---------- */
  const views = ['loginView', 'listView', 'editView', 'enqView', 'noteView', 'matView', 'reachView', 'todoView'];
  const showView = v => {
    views.forEach(id => { $(id).hidden = id !== v; });
    const inside = !!v && v !== 'loginView'; // logged in: the studio's menu takes the place of the website's
    $('siteNav').hidden = inside; $('studioNav').hidden = !inside; document.body.classList.toggle('ad-staff-in', inside);
    document.querySelectorAll('#studioNav [data-for]').forEach(b => {
      if (b.dataset.for.split(' ').includes(v)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.querySelector('.nav-links').classList.remove('open'); document.querySelector('.nav-toggle').setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
  };
  const toList = () => { setDirty(false); cur = null; renderList(); showView('listView'); };
  const mayLeave = () => !dirty || confirm('Leave without saving? Your changes to this project will be lost.');
  // the menu, before the button's own action: not while a job is running, and out of an open project first
  $('studioNav').addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    if (working || (!$('editView').hidden && !mayLeave())) { e.stopPropagation(); return; }
    if (!$('editView').hidden) toList();
  }, true);
  $('openList').addEventListener('click', toList);

  /* the home screen's lists of payments due, from every project: money to come in from clients (contract instalments
     and design fee stages) and money to pay vendors. Unpaid ones with a due date, soonest first (overdue on top),
     and a count of those still without one. Client amounts are worked out as in totals() */
  const dayDiff = d => Math.round((new Date(d + 'T00:00:00') - new Date(todayISO + 'T00:00:00')) / 864e5);
  const clientDues = pr => {
    const t = totals(pr), gp = t.gstPct, P = pr.project || {}, fee = Math.max(0, +P.designFee || 0), feeGst = Math.max(0, +P.designGst || 0);
    // total = what is still to come in: a stage received in parts counts only its balance
    const one = (p, base, g, seg, label) => {
      const s = window.portalPay(p, base * (1 + (p.noGst ? 0 : g) / 100) * (+p.pct || 0) / 100);
      return { pr, seg, due: p.due, paid: s.full, who: P.client || '', what: [label, p.milestone].filter(Boolean).join(': ') + (s.got && s.left ? ' (balance)' : ''), total: s.left };
    };
    return [...(pr.payments || []).map(p => one(p, t.payBase, gp, 'contract', '')), ...(pr.designPays || []).map(p => one(p, fee, feeGst, 'design', 'Design fee'))];
  };
  const vendorDues = pr => (pr.vendorPays || []).map(v => ({ pr, seg: 'vendors', due: v.due, paid: v.paid, who: v.vendor || '', what: v.work || '', total: vendorRow(v).total }));
  // purchases not yet received: to order (by the date it must be ordered, from Needed on site less the lead time),
  // or ordered and on the way (by the delivery date, or Needed on site). Read for every project after log in
  let allBuys = null; // { project id: purchases }
  async function loadAllBuys() {
    const got = {};
    await Promise.all(data.projects.map(async p => { try { const f = await DB.studioFile(buyFile(p.id)); got[p.id] = (f.data && f.data.items) || []; } catch (x) { console.warn(p.id, x); } }));
    allBuys = got;
    if (!$('listView').hidden) renderList();
  }
  const buyDues = pr => ((allBuys || {})[pr.id] || []).filter(x => buyState(x).seg !== 'got').map(x => {
    const on = !!x.ordered, d = on ? (isDate(x.due) ? x.due : isDate(x.need) ? x.need : '') : orderBy(x);
    return { pr, seg: 'purchases', due: d || null, paid: null, keep: true, who: x.vendor || '', total: priceOf(x),
      what: `${on ? 'Delivery' : 'Order'}: ${[x.name || 'Untitled item', +x.qty ? `${num(+x.qty)} ${x.unit || ''}`.trim() : ''].filter(Boolean).join(', ')}` };
  });
  function duePanel(key, title, intro, whoHead, all, none = 'unpaid payment') {
    all = all.filter(x => !x.paid && (x.total > 0 || x.keep));
    if (!all.length) return null;
    const dated = all.filter(x => x.due).sort((a, b) => a.due.localeCompare(b.due)), undated = all.length - dated.length;
    const sum = f => rupees(dated.filter(f).reduce((s, x) => s + x.total, 0));
    const when = d => { const n = dayDiff(d); return n < 0 ? `<span class="chip bad"><i class="fa-solid fa-circle-exclamation"></i>${-n} day${n === -1 ? '' : 's'} overdue</span>`
      : n === 0 ? '<span class="chip warn"><i class="fa-solid fa-clock"></i>Due today</span>' : n <= 7 ? `<span class="chip warn"><i class="fa-solid fa-clock"></i>In ${n} day${n === 1 ? '' : 's'}</span>` : `<span class="chip idle"><i class="fa-regular fa-calendar"></i>In ${n} days</span>`; };
    const row = x => `<tr>
        <td class="ad-vdue-when">${esc(fmtDate(x.due))} ${when(x.due)}</td>
        <td>${esc(x.who || '—')}</td>
        <td>${esc(x.what)}</td>
        <td>${esc(x.pr.project.title || 'Untitled project')}</td>
        <td class="n"><b>${rupees(x.total)}</b></td>
        <td><button class="ad-btn ghost small" data-due="${esc(x.pr.id)}:${x.seg}" type="button">Open</button></td></tr>`;
    const isLate = x => dayDiff(x.due) < 0, late = dated.filter(isLate).length, on = dueKey === key;
    const next = sum(x => { const n = dayDiff(x.due); return n >= 0 && n <= 30; });
    return {
      tile: `<button type="button" class="ad-due-tile" data-duekey="${key}" aria-expanded="${on}" aria-controls="dueList">
        <span class="ad-due-name">${title} <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
        <span class="ad-due-big${late ? ' late' : ''}"><b>${sum(isLate)}</b> ${late ? `<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${late} overdue` : 'overdue'}</span>
        <span class="ad-due-next">Next 30 days <b>${next}</b></span></button>`,
      list: !on ? '' : `<p class="ad-hint">${intro}${undated ? ` ${undated} ${none}${undated === 1 ? ' has' : 's have'} no date yet.` : ''}</p>
      ${dated.length ? `<div class="ad-table-wrap"><table class="ad-table">
        <thead><tr><th>Due date</th><th>${whoHead}</th><th>For</th><th>Project</th><th class="n">Amount with GST</th><th></th></tr></thead>
        <tbody>${dated.slice(0, 8).map(row).join('')}</tbody></table></div>
        ${dated.length > 8 ? `<details class="ad-vdue-more"><summary>Show ${dated.length - 8} more</summary><div class="ad-table-wrap"><table class="ad-table"><tbody>${dated.slice(8).map(row).join('')}</tbody></table></div></details>` : ''}` : ''}`
    };
  }
  // which panel's list is showing (one at a time), kept in this browser; none at first
  let dueKey = '';
  try { dueKey = localStorage.getItem('uas-due-list') || ''; } catch (x) { /* private mode */ }
  function renderVendorDue() {
    const panels = [duePanel('client', 'Client payments due', 'Payments still to come in from clients in every project (BOQ instalments and design fee), soonest first.', 'Client', data.projects.flatMap(clientDues)),
      duePanel('vendor', 'Vendor payments due', 'Unpaid payments to vendors in every project, soonest first.', 'Vendor', data.projects.flatMap(vendorDues)),
      allBuys && duePanel('buy', 'Purchases due', 'Purchases not yet received in every project: the date to order by, or the delivery date once ordered, soonest first.', 'Vendor', data.projects.flatMap(buyDues), 'purchase')].filter(Boolean);
    const list = panels.map(p => p.list).join('');
    $('vendorDue').innerHTML = panels.length ? `<div class="ad-due-tiles">${panels.map(p => p.tile).join('')}</div><div class="ad-vdue" id="dueList"${list ? '' : ' hidden'}>${list}</div>` : '';
  }
  $('vendorDue').addEventListener('click', e => {
    const t = e.target.closest('[data-duekey]');
    if (!t) return;
    const k = t.dataset.duekey;
    dueKey = dueKey === k ? '' : k;
    try { localStorage.setItem('uas-due-list', dueKey); } catch (x) { /* private mode */ }
    renderVendorDue();
    document.querySelector(`[data-duekey="${k}"]`).focus({ preventScroll: true });
  });
  $('vendorDue').addEventListener('click', e => {
    const b = e.target.closest('[data-due]');
    if (!b) return;
    const k = b.dataset.due.lastIndexOf(':'), id = b.dataset.due.slice(0, k), seg = b.dataset.due.slice(k + 1);
    openProject(id);
    if (!cur) return;
    if (seg === 'purchases') tab = 'purchases'; else { tab = 'payments'; paySeg = seg; }
    renderEditor();
  });
  const lastLogin = pr => (logins.list.find(v => same(v.client_username, pr.login.username)) || {}).visited_at; // newest first
  // the project list in groups, by type or by city; the choice is kept in this browser
  const GROUPS = [['type', 'Type'], ['place', 'Location'], ['none', 'No groups']];
  let groupBy = 'type';
  try { const g = localStorage.getItem('uas-list-group'); if (GROUPS.some(([k]) => k === g)) groupBy = g; } catch (x) { /* private mode */ }
  // the city is the last part of the location, leaving out a PIN code, the state and the country
  const NOT_CITY = /^(india|jharkhand|maharashtra|bihar|west bengal|odisha|orissa|chhattisgarh|goa|gujarat|karnataka|kerala|tamil nadu|telangana|andhra pradesh|madhya pradesh|uttar pradesh|uttarakhand|rajasthan|punjab|haryana|himachal pradesh|assam)$/i;
  const cityOf = loc => {
    const parts = String(loc || '').split(',').map(s => s.replace(/[-–\s]*\b\d{3}\s?\d{3}\b/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    return parts.filter(s => !NOT_CITY.test(s)).pop() || parts[0] || '';
  };
  // what a project is filed under, by type or by city: [key, name]; '-' when it isn't filled in
  const fileUnder = (pr, by) => {
    const t = pr.project.type, name = by === 'type' ? (TYPES[t] ? TYPES[t].label : '') : cityOf(pr.project.location);
    return [name.toLowerCase() || '-', name || (by === 'type' ? 'Type not chosen' : 'No location')];
  };
  function listGroups(list, by) {
    const types = Object.values(TYPES).map(t => t.label), m = new Map();
    list.forEach(pr => {
      const [key, name] = fileUnder(pr, by);
      if (!m.has(key)) m.set(key, { key, name, at: by === 'type' ? types.indexOf(name) : 0, list: [] });
      m.get(key).list.push(pr);
    });
    // types in their usual order, cities with the most projects first, and those with nothing filled in last
    return [...m.values()].sort((a, b) => (a.key === '-') - (b.key === '-') || a.at - b.at || (by === 'type' ? 0 : b.list.length - a.list.length) || a.name.localeCompare(b.name));
  }
  // the drop-downs above the list. Not kept after a reload, so no project stays hidden from an earlier day
  const listOnly = { type: '', place: '' };
  const listFiltered = () => !!(listOnly.type || listOnly.place);
  // the closed groups, as "type:interior design" or "place:mumbai", kept in this browser. While a drop-down is in use
  // the groups start open and what is closed then is not kept
  let shutKept = new Set(), shutNow = new Set();
  try { shutKept = new Set([].concat(JSON.parse(localStorage.getItem('uas-list-shut')) || [])); } catch (x) { /* private mode */ }
  const shutSet = () => (listFiltered() ? shutNow : shutKept);
  const setShut = (keys, shut) => {
    keys.forEach(k => shutSet()[shut ? 'add' : 'delete'](k));
    if (!listFiltered()) try { localStorage.setItem('uas-list-shut', JSON.stringify([...shutKept])); } catch (x) { /* private mode */ }
    document.querySelectorAll('#projectList [data-fold]').forEach(b => {
      const open = !shutSet().has(b.dataset.fold);
      b.setAttribute('aria-expanded', open);
      $(b.getAttribute('aria-controls')).hidden = !open;
    });
  };
  $('listGroup').addEventListener('change', e => {
    const by = e.target.dataset.only;
    if (!by) return;
    listOnly[by] = e.target.value;
    shutNow = new Set();
    renderList();
    document.querySelector(`[data-only="${by}"]`).focus({ preventScroll: true });
  });
  $('listGroup').addEventListener('click', e => {
    const all = e.target.closest('[data-foldall]');
    if (all) return setShut([...document.querySelectorAll('#projectList [data-fold]')].map(x => x.dataset.fold), all.dataset.foldall === 'shut');
    if (e.target.closest('[data-showall]')) return showAllProjects();
    const b = e.target.closest('[data-group]');
    if (!b) return;
    groupBy = b.dataset.group;
    try { localStorage.setItem('uas-list-group', groupBy); } catch (x) { /* private mode */ }
    renderList();
    document.querySelector(`[data-group="${groupBy}"]`).focus({ preventScroll: true });
  });
  const showAllProjects = () => {
    listOnly.type = listOnly.place = ''; shutNow = new Set();
    renderList();
    document.querySelector('[data-only="type"]').focus({ preventScroll: true });
  };
  const overdueOf = pr => clientDues(pr).filter(x => !x.paid && x.due && dayDiff(x.due) < 0).reduce((s, x) => s + x.total, 0);
  let listBarWas = ''; // the bar is redrawn only when it changes, so a refresh doesn't close an open drop-down
  function renderList() {
    renderVendorDue();
    const many = data.projects.length > 1;
    $('listGroup').hidden = !many;
    // a filter whose type or city no longer has a project is dropped
    ['type', 'place'].forEach(by => { if (!many || !data.projects.some(pr => fileUnder(pr, by)[0] === listOnly[by])) listOnly[by] = ''; });
    const shown = data.projects.filter(pr => ['type', 'place'].every(by => !listOnly[by] || fileUnder(pr, by)[0] === listOnly[by]));
    const groups = many && groupBy !== 'none' ? listGroups(shown, groupBy) : [];
    const only = (by, label, all) => `<label class="ad-list-only"><span>${label}</span><select class="ad-in" data-only="${by}"><option value="">${all}</option>${listGroups(data.projects, by).map(g => `<option value="${esc(g.key)}"${g.key === listOnly[by] ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>`;
    const bar = many ? `<div class="ad-list-row">${only('type', 'Type', 'All types')}${only('place', 'Location', 'All locations')}
        <span role="status">${listFiltered() ? `${shown.length} of ${data.projects.length} projects` : `${data.projects.length} projects`}</span>${listFiltered() ? '<button type="button" class="ad-link" data-showall>Show all</button>' : ''}</div>
      <div class="ad-list-row"><span id="listGroupL">Group by</span><div class="ad-seg" role="group" aria-labelledby="listGroupL">${GROUPS.map(([k, label]) => `<button type="button" data-group="${k}" aria-pressed="${k === groupBy}">${label}</button>`).join('')}</div>
        ${groups.length > 1 ? '<span class="ad-list-all"><button type="button" class="ad-link" data-foldall="open">Open all</button><button type="button" class="ad-link" data-foldall="shut">Close all</button></span>' : ''}</div>` : '';
    if (bar !== listBarWas) $('listGroup').innerHTML = listBarWas = bar;
    const card = pr => {
      const t = totals(pr), dues = clientDues(pr).filter(x => !x.paid && x.due), add = f => dues.filter(x => f(dayDiff(x.due))).reduce((s, x) => s + x.total, 0);
      const late = add(n => n < 0), next = add(n => n >= 0 && n <= 30);
      return `
      <article class="ad-card">
        <div>
          <h3><button type="button" class="ad-card-open" data-edit="${esc(pr.id)}">${esc(pr.project.title || 'Untitled project')}</button>${pr.sample ? ' <span class="chip idle"><i class="fa-solid fa-flask"></i>Sample</span>' : ''}</h3>
          <p>${esc([TYPES[pr.project.type] && TYPES[pr.project.type].label, pr.project.client, pr.project.location].filter(Boolean).join(' · ') || 'No client details yet')}</p>
          ${boqChips(pr)}
          ${pr.project.updated ? `<p>Updated ${fmtDate(pr.project.updated)}</p>` : ''}
          ${toldAt(pr.id) ? `<p>Client last notified: ${esc(toldAt(pr.id))}</p>` : ''}
          ${lastLogin(pr) ? `<p>Client last logged in: ${esc(window.portalBoq.when(lastLogin(pr)))}</p>` : ''}
        </div>
        <div class="ad-num">${window.portalParts(pr).progress ? `Progress<b>${Math.round(t.progress)}%</b><div class="meter thin"><span style="width:${t.progress}%"></span></div>` : ''}</div>
        ${late > 0 ? `<div class="ad-num late">Overdue<b>${rupees(late)}</b>${next > 0 ? `<small>Next 30 days ${rupees(next)}</small>` : ''}</div>` : `<div class="ad-num">Next 30 days<b>${rupees(next)}</b></div>`}
        <div class="ad-actions">
          <button class="ad-btn ghost small" data-view="${esc(pr.id)}" type="button"><i class="fa-solid fa-eye"></i> View as client</button>
          <details class="ad-menu">
            <summary class="ad-btn ghost small" aria-label="Download this project" title="Download this project"><i class="fa-solid fa-ellipsis"></i></summary>
            <div class="ad-menu-list">
              <button data-pdf="${esc(pr.id)}" type="button"><i class="fa-regular fa-file-pdf"></i> PDF report</button>
              <button data-xls="${esc(pr.id)}" type="button"><i class="fa-regular fa-file-excel"></i> Excel file</button>
            </div>
          </details>
        </div>
      </article>`;
    };
    const group = (g, i) => {
      const key = `${groupBy}:${g.key}`, open = !shutSet().has(key), late = g.list.reduce((s, pr) => s + overdueOf(pr), 0);
      return `<section>
        <h2 class="ad-list-head"><button type="button" data-fold="${esc(key)}" aria-expanded="${open}" aria-controls="listGroup${i}"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>${esc(g.name)} <span>${g.list.length} project${g.list.length === 1 ? '' : 's'}</span>${late > 0 ? ` <span class="late">${rupees(late)} overdue</span>` : ''}</button></h2>
        <div class="ad-list" id="listGroup${i}"${open ? '' : ' hidden'}>${g.list.map(card).join('')}</div>
      </section>`;
    };
    $('projectList').innerHTML = !data.projects.length ? '<p class="pt-empty">No projects yet. Click “New project” to add one.</p>'
      : !shown.length ? '<p class="pt-empty">No projects of this type in this location.</p>'
      : groups.length ? groups.map(group).join('') : shown.map(card).join('');
  }

  function openProject(id) {
    const pr = data.projects.find(p => p.id === id);
    if (!pr) return;
    cur = JSON.parse(JSON.stringify(pr));
    cur.login = { username: pr.login.username, password: '' }; // passwords can't be read back; type one to change it
    cur.savedLogin = pr.login.username; // the login it is saved under on the server
    // a login shared with other projects opens as "existing client"; a login of its own as "new login"
    cur.loginMode = projectsOn(pr.login.username, pr.id).length ? 'existing' : 'new';
    cur.loginOwn = cur.loginMode === 'new' ? pr.login.username : null; // its own login, which it may rename
    ['stages', 'boq', 'payments', 'designPays', 'vendorPays', 'updates', 'drawings', 'approvals', 'rooms', 'selections', 'choices'].forEach(k => { cur[k] = cur[k] || []; });
    giveIds(cur.boq);
    cur.boqDraft = giveIds(cur.boqDraft || JSON.parse(JSON.stringify(cur.boq))); // the BOQ tab edits this; Send revision copies it to boq
    freezePays(); // the amounts as they stand now; from here a BOQ change moves only the last instalment
    paySeg = window.portalParts(pr).boq ? 'contract' : 'design'; // no BOQ: usually only a design fee
    dwSeg = 'drawings';
    pickOff = new WeakSet(); pickOpen = false; // every BOQ item ticked for downloads
    cur.removed = { drawings: [], photos: [] }; // stored files to delete once the project is saved without them
    cur.updatesWere = cur.updates.map(DB.updateKey); // the site page can post updates too: see saveProject
    cur.savedInv = invFiles(cur); // invoices on the server, to clear away those no longer used after a Save
    roomOpen = new Set(cur.rooms.slice(0, 1).map(r => r.id));
    slOpen = new Set(); buyOpen = new Set(); workOpen = new Set(); buySeg = 'all'; // the purchases, changes and work orders load when their tab is opened
    tab = 'details'; paySel = null;
    setDirty(false);
    $('openSite').hidden = false; $('openSite').href = `site.html?project=${encodeURIComponent(id)}`;
    showView('editView');
    renderEditor();
  }

  // the tabs of the parts this project has (Details, "What this project includes")
  const partsOn = () => window.portalParts(cur);
  function showTabs() {
    const X = partsOn(), on = { timeline: X.timeline, boq: X.boq || cur.rooms.length > 0, updates: X.site };
    on.rooms = on.boq;
    // only designing (no BOQ, site progress or vendor payments): no purchases, changes or work orders either, unless
    // something is already in them. That is only known once they are read, so they are read here
    if (!X.boq && !X.site && !X.vendors) {
      if (!cur.buyLoad) loadBuys();
      if (!cur.worksLoad) loadWorks();
      const keep = (name, load, list) => load === 'error' || (load === 'ready' ? list().length > 0 : tab === name);
      on.purchases = keep('purchases', cur.buyLoad, () => cur.purchases);
      on.changes = keep('changes', cur.worksLoad, () => cur.works.changes);
      on.orders = keep('orders', cur.worksLoad, () => cur.works.orders);
    }
    document.querySelectorAll('#edTabs button').forEach(b => { b.hidden = on[b.dataset.tab] === false; });
    if (on[tab] === false) tab = 'details';
  }
  function renderEditor() {
    fixLast('payments');
    showTabs();
    $('edTitle').textContent = cur.project.title || 'Untitled project';
    $('edEyebrow').textContent = cur.sample ? 'Project · sample data' : 'Project';
    document.querySelectorAll('#edTabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
    const on = document.querySelector('#edTabs [aria-selected="true"]'), bar = $('edTabs'); // on a phone the tabs scroll sideways: bring the open one into view
    if (on && (on.offsetLeft < bar.offsetLeft + bar.scrollLeft || on.offsetLeft + on.offsetWidth > bar.offsetLeft + bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
    ({ details: tabDetails, timeline: tabTimeline, rooms: tabRooms, boq: tabBoq, payments: tabPayments, purchases: tabPurchases, changes: tabChanges, orders: tabOrders, selections: tabSelections, updates: tabUpdates, drawings: tabDrawings })[tab]();
    const part = DL_PARTS[tab];
    if (part) $('edPanel').insertAdjacentHTML('afterbegin', `
      <div class="ad-dlbar"><span>Download the ${part.what} of this project</span>
        <button class="ad-btn ghost small" data-dlpart="pdf" type="button"><i class="fa-regular fa-file-pdf"></i> PDF</button>
        <button class="ad-btn ghost small" data-dlpart="excel" type="button"><i class="fa-regular fa-file-excel"></i> Excel</button>
      </div>${tab === 'boq' ? pickPanel() : ''}`);
    if (tab === 'boq') pickSync();
  }

  /* ---------- BOQ downloads: choose which items go into the PDF / Excel ---------- */
  // Unticked items are remembered by the item itself (not its place), so moving or adding items keeps the choice.
  // Every item is ticked when a project opens; new items start ticked. The choice only affects downloads.
  let pickOff = new WeakSet(), pickOpen = false;
  const pickItems = (node, path) => [...(node.items || []).map((it, ii) => ({ it, path, ii })), ...subsOf(node).flatMap((sg, si) => pickItems(sg, `${path}.${si}`))];
  const pickPanel = () => {
    const every = cur.boqDraft.flatMap((g, gi) => pickItems(g, String(gi)));
    if (!every.length) return '';
    const box = (attrs, on, name, amount, cls, d) => `<label class="${cls}" style="--d:${d}"><input type="checkbox" ${attrs}${on ? ' checked' : ''}><span>${esc(name)} <small>${rupees(amount)}</small></span></label>`;
    const tree = (node, path, d) =>
      (node.items || []).map((it, ii) => box(`data-pick="${path}:${ii}"`, !pickOff.has(it), it[0] || 'Untitled item', amt(it), 'itm', d)).join('') +
      subsOf(node).map((sg, si) => !allItems(sg).length ? '' : box(`data-pickhead="${path}.${si}"`, false, sg.name || 'Other', sumOf(sg), 'sub', d) + tree(sg, `${path}.${si}`, d + 1)).join('');
    return `
      <div class="ad-pick">
        <div class="ad-pick-bar">
          <button type="button" class="ad-pick-toggle" id="pickToggle" aria-expanded="${pickOpen}" aria-controls="pickTree"><span id="pickCount"></span><span class="ad-pick-act">Choose items for the download <i class="fa-solid fa-chevron-down"></i></span></button>
          <button type="button" class="ad-pick-all" id="pickAll"></button>
        </div>
        <div class="ad-pick-tree" id="pickTree"${pickOpen ? '' : ' hidden'}>
          ${cur.boqDraft.map((g, gi) => !allItems(g).length ? '' : box(`data-pickhead="${gi}"`, false, g.group || 'Items', sumOf(g), 'grp', 0) + tree(g, String(gi), 1)).join('')}
        </div>
      </div>`;
  };
  const pickItemOf = key => { const [path, ii] = key.split(':'); return nodeAt(path).items[+ii]; };
  const pickBoxes = () => [...document.querySelectorAll('#pickTree input[data-pick]')];
  const pickUnder = head => pickBoxes().filter(b => { const p = b.dataset.pick.split(':')[0]; return p === head.dataset.pickhead || p.startsWith(head.dataset.pickhead + '.'); });
  function pickSync() {
    if (!$('pickTree')) return;
    document.querySelectorAll('#pickTree input[data-pickhead]').forEach(h => {
      const kids = pickUnder(h), on = kids.filter(b => b.checked).length;
      h.checked = on === kids.length; h.indeterminate = on > 0 && on < kids.length;
    });
    const all = pickBoxes(), on = all.filter(b => b.checked).length;
    $('pickCount').textContent = on === all.length ? `All ${all.length} items` : `${on} of ${all.length} items selected`;
    $('pickAll').textContent = on === all.length ? 'Clear all' : 'Select all';
  }
  const pickSet = (b, on) => { b.checked = on; const it = pickItemOf(b.dataset.pick); if (on) pickOff.delete(it); else pickOff.add(it); };
  $('edPanel').addEventListener('change', e => {
    const b = e.target;
    if (b.dataset.pick) pickSet(b, b.checked);
    else if (b.dataset.pickhead !== undefined) pickUnder(b).forEach(x => pickSet(x, b.checked));
    else return;
    pickSync();
  });
  $('edPanel').addEventListener('click', e => {
    if (e.target.closest('#pickToggle')) {
      pickOpen = !pickOpen;
      if (pickOpen) { const p = document.querySelector('.ad-pick'); p.outerHTML = pickPanel(); pickSync(); } // fresh names and amounts
      else { $('pickTree').hidden = true; $('pickToggle').setAttribute('aria-expanded', 'false'); }
    } else if (e.target.closest('#pickAll')) {
      const all = pickBoxes(), on = !all.every(b => b.checked);
      all.forEach(b => pickSet(b, on)); pickSync();
    }
  });
  // for the report: the same item keys portal-report.js gives each BOQ row
  const boqPickFor = pr => {
    const off = new Set();
    const walk = (node, gi, key) => {
      (node.items || []).forEach((it, n) => { if (pickOff.has(it)) off.add(`${gi}|${key || 'r'}:${n}`); });
      subsOf(node).forEach((sg, k) => walk(sg, gi, key ? `${key}.${k}` : String(k)));
    };
    (pr.boq || []).forEach((g, gi) => walk(g, gi, ''));
    return off.size ? (_, gi, i) => !off.has(`${gi}|${i.key}`) : null;
  };

  /* ---------- Downloads: one project, or one part of it ---------- */
  // what each editor tab downloads on its own; the payments tab takes the design fee and vendor payments too
  const DL_PARTS = {
    timeline: { label: 'Timeline', what: 'timeline', parts: ['timeline'] },
    boq: { label: 'BOQ', what: 'BOQ', parts: ['boq'] },
    payments: { label: 'Payments', what: 'payments (contract, design fee and vendors)', parts: ['payments', 'design', 'vendors'] }
  };
  function download(kind, pr, opts = {}) {
    const R = window.UASReport;
    if (!R) return toast("The download tool didn't load. Refresh the page and try again.");
    if (kind === 'pdf') {
      if (!R.pdf([pr], { photoUrl: PH, client: pr.project.client || '', ...opts })) toast('The report tab was blocked. Allow pop-ups for this site and try again.');
      return;
    }
    busy(async () => { await R.excel([pr], opts); toast('Excel file downloaded.'); });
  }
  // the open project downloads as it is on screen, unsaved changes included
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('[data-dlpart]'), part = DL_PARTS[tab];
    if (!b || !cur || !part) return;
    // the BOQ tab downloads the BOQ as it is on the tab, which may not be sent to the client yet
    const pr = tab === 'boq' ? { ...cur, boq: cur.boqDraft } : cur, unsent = tab === 'boq' && !boqSame(cur.boqDraft, cur.boq);
    const pick = tab === 'boq' && boqPickFor(pr);
    if (pick && !cur.boqDraft.some(g => pickItems(g, '').some(x => !pickOff.has(x.it)))) return toast('No BOQ items are ticked. Tick at least one to download.');
    download(b.dataset.dlpart, pr, { parts: part.parts, label: unsent ? 'BOQ (not yet sent to the client)' : part.label, ...(pick ? { boqPick: pick } : {}) });
  });

  /* ---------- Details ---------- */
  const TYPES = {
    architecture: { label: 'Architecture', icon: 'fa-building' },
    interior: { label: 'Interior Design', icon: 'fa-couch' },
    landscape: { label: 'Landscape Design', icon: 'fa-tree' },
    management: { label: 'Project Management', icon: 'fa-clipboard-list' }
  };
  // the client's GST number (project.billing.gstin), used on the invoices raised for this project
  const cgstBad = () => { const g = (cur.project.billing || {}).gstin; return !!g && !gstinOk(g); };
  function tabDetails() {
    const P = cur.project;
    $('edPanel').innerHTML = `
      <div class="ad-form">
        <label class="pt-field full"><span>Project title</span><input data-d="title" value="${esc(P.title)}" placeholder="e.g. 3BHK Residence Interiors"></label>
        <fieldset class="ad-choice full">
          <legend>Project type</legend>
          ${Object.entries(TYPES).map(([k, t]) => `
          <label><input type="radio" name="ptype" data-d="type" value="${k}"${P.type === k ? ' checked' : ''}><span><i class="fa-solid ${t.icon}"></i>${t.label}</span></label>`).join('')}
        </fieldset>
        <div class="pt-field ad-sug"><span id="cliLab">Client name</span><input data-d="client" value="${esc(P.client)}" role="combobox" aria-labelledby="cliLab" aria-autocomplete="list" aria-expanded="false" aria-controls="cliList" autocomplete="off"><div class="ad-sug-list" id="cliList" role="listbox" aria-label="Clients of the studio" hidden></div></div>
        <label class="pt-field"><span>Location</span><input data-d="location" value="${esc(P.location)}" placeholder="Area, City"></label>
        <label class="pt-field"><span>Project start date</span><input type="date" data-d="projectStart" value="${esc(P.projectStart)}"></label>
        <label class="pt-field"><span>Work started on site</span><input type="date" data-d="siteStart" value="${esc(P.siteStart)}"></label>
        <label class="pt-field"><span>Handover date</span><input type="date" data-d="handover" value="${esc(P.handover)}"></label>
        <label class="pt-field"><span>Revised handover (if it moved)</span><input type="date" data-d="handoverNow" value="${esc(P.handoverNow)}"></label>
        <label class="pt-field"><span>Handed over on</span><input type="date" data-d="handedOver" value="${esc(P.handedOver)}"></label>
        <label class="pt-field"><span>Project lead</span><input data-d="architect" value="${esc(P.architect)}"></label>
        <label class="pt-field"><span>Client email</span><input data-d="email" value="${esc(P.email)}" inputmode="email" autocomplete="off" placeholder="name@example.com"></label>
        <label class="pt-field"><span>Client WhatsApp number</span><input data-d="phone" value="${esc(P.phone)}" type="tel" autocomplete="off" placeholder="10-digit mobile number"></label>
        <label class="pt-field"><span>Client GST number (if any)</span><input data-cgst value="${esc((P.billing || {}).gstin)}" maxlength="20" autocomplete="off" autocapitalize="characters" placeholder="15 characters, e.g. 27ABCDE1234F1Z5"><small class="ad-bill-off" id="cgstBad"${cgstBad() ? '' : ' hidden'}>This GST number has a typing mistake. Please check it.</small></label>
        <p class="ad-hint full">The client sees the start dates, with the days elapsed and remaining, only if you fill them in here. Days elapsed are counted from the day work started on site, and days remaining to the handover date. If handover moves, keep the first date and fill in the revised one: the client sees both, with the difference in days.</p>
        <p class="ad-hint full">The email and WhatsApp number are used by “Notify client”. For two email addresses, put a comma between them.</p>
        <h3>Client login</h3>
        ${loginSection()}
        <h3>What this project includes</h3>
        <p class="ad-hint full">Switch off what this project doesn't have, for example when it is only designing. The client then doesn't see that part at all. Nothing is deleted, and you can switch it on again. With BOQ, Site progress and Payments to vendors all off, the Purchases, Changes and Work orders tabs are hidden here too, unless something is already in them.</p>
        <div class="ad-switches full">${[['noBoq', 'BOQ', 'Off: no BOQ and Rooms tabs here, and no BOQ for the client.'],
          ['noTimeline', 'Timeline', 'Off: no Timeline tab here, and no timeline for the client.'],
          ['noSite', 'Site progress', 'Off: no Site updates tab here, and the client sees no site updates or overall “% done”. A timeline, if there is one, still shows how far each stage is.'],
          ['noVendors', 'Payments to vendors', 'Off: no vendor payments under Payments.']].map(([k, t, hint]) => `
          <label class="ad-switch"><input type="checkbox" role="switch" data-dlon="${k}"${P[k] ? '' : ' checked'}><span class="ad-switch-dot" aria-hidden="true"></span><span><b>${t}</b><small>${hint}</small></span></label>`).join('')}
        </div>
        <h3>What the client can download</h3>
        <div class="ad-switches full">${[['noBoqDl', 'BOQ', 'Off: the client still sees the BOQ in the portal, with a watermark of their name and the date, but it is left out of their PDF and Excel downloads.'],
          ['noDrawDl', 'Drawings', 'Off: the client can still view PDFs and images, with a watermark of their name and the date, but there are no download buttons, and CAD files are not available.']].map(([k, t, hint]) => `
          <label class="ad-switch"><input type="checkbox" role="switch" data-dlon="${k}"${P[k] ? '' : ' checked'}><span class="ad-switch-dot" aria-hidden="true"></span><span><b>${t}</b><small>${hint}</small></span></label>`).join('')}
        </div>
        <h3>Remove project</h3>
        <div class="full"><button class="ad-btn danger" id="deleteProject" type="button"><i class="fa-solid fa-trash"></i> Delete this project</button></div>
      </div>`;
  }

  $('edPanel').addEventListener('change', e => {
    const k = e.target.dataset.dlon;
    if (!k) return;
    // a part that is already filled in can't be switched off: its amounts and photos would go missing
    const items = b => (b || []).flatMap(allItems).length;
    const why = e.target.checked ? '' : k === 'noBoq' && (items(cur.boq) || items(cur.boqDraft) || cur.rooms.length) ? 'This project already has BOQ items or rooms. Delete them first.'
      : k === 'noVendors' && cur.vendorPays.length ? 'This project already has vendor payments. Delete them first.'
      : k === 'noSite' && cur.updates.length ? 'This project already has site updates. Delete them first.' : '';
    if (why) { e.target.checked = true; toast(why); return; }
    if (e.target.checked) delete cur.project[k]; else cur.project[k] = true;
    if (k === 'noBoq') paySeg = e.target.checked ? 'contract' : 'design';
    setDirty(true); showTabs();
  });

  // Clients the studio already has: their names are suggested under "Client name", and choosing one (there or under
  // "Existing client") fills in the details from their other projects, the newest first
  const cliPast = c => projectsOn(c.username, cur.id).sort((a, b) => String(b.project.updated || '').localeCompare(String(a.project.updated || '')));
  const cliName = c => c.name || (cliPast(c).find(p => p.project.client) || { project: {} }).project.client || '';
  const cliOthers = () => data.clients.filter(c => !same(c.username, cur.loginOwn));
  const CLI_FILL = { email: 'email', phone: 'WhatsApp number', gstin: 'GST number', name: '', address: 'billing address', state: '' }; // the last four are project.billing
  // fills what is empty, or what was filled in from another client before; anything typed by hand stays. c = null takes it out again
  function cliFill(c, named) {
    const P = cur.project, was = cur.autoFill || {}, now = {}, said = [], past = c ? cliPast(c) : [];
    const put = (o, k, key, v) => { const old = String(o[k] || ''); if (old && old !== was[key]) return false; o[k] = v; if (v) now[key] = v; return !!v && v !== old; };
    if (named) { P.client = cliName(c); now.client = P.client; } else put(P, 'client', 'client', c ? cliName(c) : '');
    const B = { ...P.billing };
    Object.entries(CLI_FILL).forEach(([k, label]) => {
      const own = k === 'email' || k === 'phone', from = past.map(p => (own ? p.project : p.project.billing || {})[k]).find(Boolean) || '';
      if (put(own ? P : B, k, k, from) && label) said.push(label);
    });
    if (P.billing || Object.values(B).some(Boolean)) P.billing = B;
    cur.autoFill = now;
    return said;
  }
  function cliPick(c, named) {
    const fresh = !cur.savedLogin; // a saved project keeps its login when only the name is chosen
    if (!named || fresh) { cur.loginMode = 'existing'; cur.login = { username: c.username, password: '' }; }
    const said = cliFill(c, named), n = cliPast(c).length;
    setDirty(true); renderEditor();
    toast(`${named && fresh ? `This project goes under ${cliName(c) || c.username}'s login. ` : named ? 'The client login of this project stays the same. ' : ''}${said.length ? `Filled in from their other project${n === 1 ? '' : 's'}: ${said.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Please check.` : 'Client chosen.'}`);
  }
  let cliAt = -1;
  const cliBox = () => document.querySelector('[data-d="client"]');
  const cliHide = () => { const l = $('cliList'), b = cliBox(); cliAt = -1; if (l) l.hidden = true; if (b) { b.setAttribute('aria-expanded', 'false'); b.removeAttribute('aria-activedescendant'); } };
  function cliShow() {
    const box = cliBox(), q = box.value.trim().toLowerCase();
    const hits = cliOthers().map(c => ({ c, name: cliName(c) })).filter(x => x.name && (!q || ` ${x.name.toLowerCase()}`.includes(` ${q}`) || x.c.username.toLowerCase().startsWith(q)))
      .sort((a, b) => a.name.localeCompare(b.name, 'en')).slice(0, 8);
    cliHide();
    if (!hits.length) return;
    $('cliList').innerHTML = hits.map(({ c, name }, i) => `<button type="button" role="option" tabindex="-1" id="cli${i}" aria-selected="false" data-cli="${esc(c.username)}"><b>${esc(name)}</b><small>${esc([c.username, ...cliPast(c).slice(0, 2).map(p => p.project.title || 'Untitled project')].join(' · '))}</small></button>`).join('');
    $('cliList').hidden = false; box.setAttribute('aria-expanded', 'true');
  }
  $('edPanel').addEventListener('focusin', e => { if (e.target === cliBox() && !e.target.value.trim()) cliShow(); });
  $('edPanel').addEventListener('focusout', e => { if (e.target === cliBox()) cliHide(); });
  $('edPanel').addEventListener('input', e => { if (e.target === cliBox()) cliShow(); });
  $('edPanel').addEventListener('mousedown', e => { if (e.target.closest('[data-cli]')) e.preventDefault(); }); // keep the box in focus until the click lands
  $('edPanel').addEventListener('click', e => { const b = e.target.closest('[data-cli]'); if (b) cliPick(clientOf(b.dataset.cli), true); });
  $('edPanel').addEventListener('keydown', e => {
    const l = $('cliList');
    if (e.target !== cliBox() || !l || l.hidden) return;
    const L = [...l.children];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      cliAt = (cliAt + (e.key === 'ArrowDown' ? 1 : cliAt < 0 ? 0 : -1) + L.length) % L.length;
      L.forEach((b, i) => b.setAttribute('aria-selected', i === cliAt));
      e.target.setAttribute('aria-activedescendant', L[cliAt].id); L[cliAt].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && cliAt >= 0) { e.preventDefault(); L[cliAt].click(); }
    else if (e.key === 'Escape') { e.stopPropagation(); cliHide(); }
  });

  function loginSection() {
    const others = cliOthers(), none = cur.loginMode === 'existing' && !cur.login.username;
    const shared = cur.loginMode === 'existing' && !none ? projectsOn(cur.login.username, cur.id) : [];
    const label = c => {
      const n = projectsOn(c.username, cur.id).length;
      return `${cliName(c) || c.username} (${c.username}) · ${n} project${n === 1 ? '' : 's'}`;
    };
    return `
        <fieldset class="ad-choice full">
          <legend>Who logs in to see this project</legend>
          <label><input type="radio" name="lmode" data-lmode="new" value="new"${cur.loginMode === 'new' ? ' checked' : ''}><span><i class="fa-solid fa-user-plus"></i>New login</span></label>
          <label><input type="radio" name="lmode" data-lmode="existing" value="existing"${cur.loginMode === 'existing' ? ' checked' : ''}${others.length ? '' : ' disabled'}><span><i class="fa-solid fa-user-check"></i>Existing client</span></label>
        </fieldset>
        ${cur.loginMode === 'existing' ? `
        <label class="pt-field"><span>Client</span>
          <select data-lsel>${none ? '<option value="" selected>Choose the client</option>' : ''}${others.map(c => `<option value="${esc(c.username)}"${same(c.username, cur.login.username) ? ' selected' : ''}>${esc(label(c))}</option>`).join('')}</select>
        </label>` : `
        <label class="pt-field"><span>Username</span><input data-l="username" value="${esc(cur.login.username)}" autocomplete="off"></label>`}
        ${none ? '' : `<label class="pt-field"><span>${cur.loginMode === 'new' && !cur.loginOwn ? 'Password' : 'New password'}</span>
          <span class="ad-inline"><input data-l="password" value="${esc(cur.login.password)}" autocomplete="off"${cur.loginMode === 'new' && !cur.loginOwn ? '' : ' placeholder="Leave empty to keep it"'}>
          <button class="ad-btn ghost small" id="genPass" type="button" title="Make a new random password"><i class="fa-solid fa-dice"></i> New</button></span>
        </label>`}
        <p class="ad-hint full">${none ? 'Choose the client, and their name, email, WhatsApp number and GST number are filled in from their other projects.' : cur.loginMode === 'existing'
          ? `This project will show up in the same login as ${shared.length ? shared.map(p => `“${esc(p.project.title || 'Untitled project')}”`).join(', ') : 'this client\'s other projects'}. After logging in, the client chooses which project to look at. Changing the password changes it for all their projects.`
          : (others.length ? 'For a client who already has a project with the studio, choose “Existing client” so they see all their projects with one login. ' : '') + 'Share the username and password with the client.'} Passwords are stored securely and can't be shown again later, so note a new one down before sharing it. To reset a forgotten password, type a new one (or click “New”) and Save.</p>`;
  }

  /* ---------- Timeline ---------- */
  // the usual stages for each type of project (staff can rename, add or remove them)
  const STAGE_TEMPLATES = {
    architecture: ['Concept design', 'Approvals & permits', 'Working drawings', 'Foundation & plinth', 'Structure (RCC frame)', 'Masonry & plastering', 'Electrical & plumbing', 'Flooring & finishes', 'Painting & exterior', 'Handover'],
    interior: ['Design & approvals', 'Demolition & civil', 'Electrical & plumbing', 'False ceiling', 'Flooring & tiling', 'Carpentry & furniture', 'Painting & polish', 'Lights, fixtures & handover'],
    landscape: ['Site survey & concept', 'Design development', 'Earthwork & grading', 'Hardscape (paving, paths, walls)', 'Irrigation & drainage', 'Softscape (planting & lawn)', 'Lighting & features', 'Handover & maintenance'],
    management: ['Appointment & site start', 'Foundation up to 2nd slab', '3rd & 4th slab', '5th & 6th slab', '7th & 8th slab', '9th & 10th slab', 'Finishing & NOC', 'Handover']
  };
  // the usual payment schedule for each type of project: [milestone, share %]
  const PAY_TEMPLATES = {
    architecture: [['Booking advance', 10], ['Concept design approved', 10], ['Approvals & working drawings', 10], ['Foundation & plinth complete', 15],
      ['Structure (RCC frame) complete', 20], ['Masonry & plastering complete', 15], ['Finishes complete', 10], ['Handover', 10]],
    interior: [['Booking advance', 10], ['Design sign-off', 15], ['Civil & services complete', 25], ['Flooring & ceiling complete', 20],
      ['Carpentry complete', 20], ['Handover', 10]],
    landscape: [['Booking advance', 15], ['Design sign-off', 15], ['Earthwork & grading complete', 15], ['Hardscape complete', 25],
      ['Irrigation & planting complete', 20], ['Handover', 10]],
    // the studio's own schedule (Dec 2026): fixed amounts before GST, ₹2,00,000 in all; the shares follow from them
    management: [['Advance', 12.5, 25000], ['Completion of 2nd slab', 12.5, 25000], ['Completion of 4th slab', 12.5, 25000],
      ['Completion of 6th slab', 12.5, 25000], ['Completion of 8th slab', 12.5, 25000], ['Completion of 10th slab', 12.5, 25000],
      ['Retainer (after NOC)', 25, 50000]]
  };
  // [milestone, share %, amount]: the amount (if given) fills in a project with no BOQ, whose instalments are typed as amounts
  const sameStages = (st, type) => { const t = STAGE_TEMPLATES[type]; return !!t && t.length === st.length && t.every((n, i) => st[i].name === n); };
  // with a BOQ the shares apply to its value (the amounts are then fixed from them)
  const payTemplate = type => { const boq = totals(cur).payContract > 0; return (PAY_TEMPLATES[type] || []).map(([milestone, pct, amt]) => ({ milestone, pct, ...(amt && !boq ? { amt } : {}), due: null, paid: null })); };
  const samePct = (a, b) => Math.abs((+a || 0) - b) < 1e-6; // shares worked out from amounts can be off in the last decimals
  // still exactly one of the usual schedules, with no dates entered: safe to swap for another type's
  const isUsualSchedule = ps => !ps.length || Object.values(PAY_TEMPLATES).some(t => t.length === ps.length &&
    t.every(([m, pct], i) => ps[i].milestone === m && samePct(ps[i].pct, pct) && !ps[i].due && !ps[i].paid && !(ps[i].recs || []).length && !ps[i].bill));
  const sameAsUsual = (ps, type) => {
    const t = PAY_TEMPLATES[type];
    return !!t && t.length === ps.length && t.every(([m, pct], i) => ps[i].milestone === m && samePct(ps[i].pct, pct));
  };

  function tabTimeline() {
    const rows = cur.stages.map((s, i) => {
      const bad = s.planned[0] && s.planned[1] && s.planned[1] < s.planned[0];
      return `
      <tr${bad ? ' class="bad"' : ''}>
        <td class="wide" data-l="Stage ${i + 1}"><input class="w-name" data-st="${i}:name" value="${esc(s.name)}" aria-label="Stage name"></td>
        <td data-l="Planned start"><input type="date" data-st="${i}:ps" value="${esc(s.planned[0] || '')}" aria-label="Planned start"></td>
        <td data-l="Planned finish"><input type="date" data-st="${i}:pe" value="${esc(s.planned[1] || '')}" aria-label="Planned finish"></td>
        <td data-l="Actual start"><input type="date" data-st="${i}:as" value="${esc((s.actual || [])[0] || '')}" aria-label="Actual start"></td>
        <td data-l="Actual finish"><input type="date" data-st="${i}:ae" value="${esc((s.actual || [])[1] || '')}" aria-label="Actual finish"></td>
        <td data-l="% done"><input type="number" inputmode="numeric" min="0" max="100" step="5" class="w-pct" data-st="${i}:progress" value="${+s.progress || 0}" aria-label="Percent done"></td>
        <td class="btns"><div class="ad-row-btns">
          <button class="ad-icon" data-move="${i}:-1" type="button" aria-label="Move up"${i === 0 ? ' disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
          <button class="ad-icon" data-move="${i}:1" type="button" aria-label="Move down"${i === cur.stages.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
          <button class="ad-icon del" data-delstage="${i}" type="button" aria-label="Delete stage"><i class="fa-solid fa-trash"></i></button>
        </div></td>
      </tr>`;
    }).join('');
    const bad = cur.stages.some(s => s.planned[0] && s.planned[1] && s.planned[1] < s.planned[0]);
    $('edPanel').innerHTML = `
      <h2>Timeline</h2>
      <p class="ad-hint">Planned dates come from the schedule. Fill in actual dates as stages start and finish, and the % done as work moves. A stage at 100% counts as finished.</p>
      <p class="ad-warn" id="tlWarn"${bad ? '' : ' hidden'}><i class="fa-solid fa-circle-exclamation"></i>A stage finishes before it starts. Check its planned dates.</p>
      ${cur.stages.length ? `<div class="ad-table-wrap"><table class="ad-table ad-pay ad-stages">
        <thead><tr><th>Stage</th><th>Planned start</th><th>Planned finish</th><th>Actual start</th><th>Actual finish</th><th class="n">% done</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<p class="pt-empty">No stages yet.</p>'}
      <div class="ad-actions ad-add">
        <button class="ad-btn ghost small" id="addStage" type="button"><i class="fa-solid fa-plus"></i> Add stage</button>
        ${TYPES[cur.project.type]
          ? (sameStages(cur.stages, cur.project.type) ? '' : `<button class="ad-btn ghost small" id="stageTemplate" type="button"><i class="fa-solid fa-list"></i> ${cur.stages.length ? 'Replace with' : 'Start from'} the usual ${TYPES[cur.project.type].label.toLowerCase()} stages</button>`)
          : '<span class="ad-hint">Choose the project type in Details to start from its usual stages.</span>'}
      </div>`;
  }

  /* ---------- BOQ ---------- */
  // BOQ: a group (e.g. Carpentry) holds items of its own and/or sub-groups (e.g. Master bedroom), and a
  // sub-group holds items and/or sub-groups of its own (e.g. Wardrobe), as deep as needed.
  // A place in the tree is a path: the group's number, then each sub-group's, joined by dots ("0.2.1").
  const amt = it => (+it[1] || 0) * (+it[3] || 0);
  const subsOf = n => (n.subs || []);
  function allItems(n) { return [...(n.items || []), ...subsOf(n).flatMap(allItems)]; } // a declaration, as totals() above uses it
  const sumOf = n => allItems(n).reduce((s, i) => s + amt(i), 0);
  const nodeAt = path => { const [g, ...s] = String(path).split('.').map(Number); return s.reduce((n, i) => n.subs[i], cur.boqDraft[g]); };
  // Every item has a permanent id in it[5], so an item keeps its identity when it is renamed or moved; the
  // client's approvals are compared item by item through it (portalBoq.diff in portal-report.js).
  const newId = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 7);
  function giveIds(boq) { (boq || []).forEach(g => allItems(g).forEach(it => { if (!it[5]) it[5] = newId(); })); return boq; }
  const byId = (boq, id) => (id ? (boq || []).flatMap(allItems).find(it => it[5] === id) : null);
  // the same BOQ apart from "% done" (which goes to the client without a revision)?
  const bare = boq => JSON.stringify(boq || [], (k, v) => (Array.isArray(v) && typeof v[0] === 'string' ? [v[0].trim(), +v[1] || 0, String(v[2] || '').trim(), +v[3] || 0, v[5] || null] : v));
  const boqSame = (a, b) => bare(a) === bare(b);
  const apWhen = t => window.portalBoq.when(t);
  let apView = null; // the BOQ on the tab compared with the client's last approval, for the item tags
  // the tag on an item of the BOQ tab: new or changed since the client's last approval
  const apTag = (path, ii) => {
    if (!apView || !apView.diff) return '';
    const [gi, ...rest] = String(path).split('.'), t = apView.diff.items.get(`${gi}|${rest.length ? rest.join('.') : 'r'}:${ii}`);
    if (!t || t.status === 'same') return '';
    const b = t.before;
    return t.status === 'new' ? '<span class="boq-tag new" title="Added since the client\'s last approval">New</span>'
      : `<span class="boq-tag" title="${esc(`Client approved: ${b.name} · ${b.qty} ${b.unit || ''} × ${rupees(b.rate)} = ${rupees(b.amount)}`)}">Changed</span>`;
  };
  // the approval state shown on the project list
  const boqChips = pr => {
    const unsent = pr.boqDraft && !boqSame(pr.boqDraft, pr.boq), S = data.approvalsOff ? null : window.portalBoq.status(pr);
    const c = (k, i, t) => `<span class="chip ${k}"><i class="fa-solid ${i}"></i>${esc(t)}</span>`;
    const out = [unsent && c('idle', 'fa-pen', 'BOQ changes not sent'),
      S && S.state === 'approved' && c('good', 'fa-circle-check', `BOQ approved · v${S.last.version}`),
      S && S.state === 'pending' && c('warn', 'fa-clock', `BOQ: ${S.count} change${S.count === 1 ? '' : 's'} awaiting approval`),
      S && S.state === 'unapproved' && c('warn', 'fa-clock', 'BOQ awaiting approval')].filter(Boolean);
    return out.length ? `<p class="ad-chips">${out.join(' ')}</p>` : '';
  };
  // top of the BOQ tab: changes not sent yet, where the client's approval stands, and the approved versions
  function boqApPanel() {
    const unsent = !boqSame(cur.boqDraft, cur.boq), d = unsent ? window.portalBoq.diff(cur.boqDraft, cur.boq) : null;
    const sentAt = cur.project.boqSent ? ` (last sent ${apWhen(cur.project.boqSent)})` : '';
    const send = !unsent ? '' : `
      <div class="ad-ap send">
        <p><b>Not sent to the client yet.</b> ${d.count ? `${d.count} item change${d.count === 1 ? '' : 's'}` : 'Group names or order changed'} compared with the BOQ the client sees${sentAt}. ${draftShown(cur) ? 'The client can approve it only after you send it. But once you Save, they can already see it under Payments, marked “Tentative”, and the payment amounts follow it.' : 'Until you send this revision, the client keeps seeing the last sent BOQ, and the payments follow it.'}</p>
        <div class="ad-btn-row"><button class="ad-btn small" data-boqsend type="button"><i class="fa-solid fa-paper-plane"></i> Send revision to client</button><button class="ad-btn ghost small" data-boqdiscard type="button">Discard these changes</button></div>
      </div>`;
    if (data.approvalsOff) return send + '<p class="ad-ap off">Client approvals are not switched on yet: run <code>supabase/boq-approvals.sql</code> in the Supabase SQL Editor.</p>';
    const S = window.portalBoq.status(cur); // what the client sees now, against their last approval
    const line = {
      none: '',
      unapproved: '<i class="fa-solid fa-clock"></i> <b>Client: not approved yet.</b> The client is asked to approve the BOQ in the portal.',
      pending: S.last && `<i class="fa-solid fa-clock"></i> <b>Client: ${S.count} change${S.count === 1 ? '' : 's'} awaiting approval</b> since version ${esc(S.last.version)} (${esc(apWhen(S.last.approved_at))}).`,
      approved: S.last && `<i class="fa-solid fa-circle-check"></i> <b>Client approved version ${esc(S.last.version)}</b> on ${esc(apWhen(S.last.approved_at))} (${esc(S.last.signed_name)}, login ${esc(S.last.client_username)}).`
    }[S.state];
    const hist = !S.list.length ? '' : `
        <details class="boq-ap-hist"><summary>Approved versions (${S.list.length})</summary><ul>${[...S.list].reverse().map(a => `
          <li><span><b>Version ${esc(a.version)}</b> · ${esc(apWhen(a.approved_at))} · ${esc(a.signed_name)}</span><span class="n">${rupees(window.portalBoq.value(a.boq, a.gst))}</span>
          <button class="ad-btn ghost small" type="button" data-appdf="${esc(a.version)}"><i class="fa-regular fa-file-pdf"></i> PDF</button></li>`).join('')}</ul></details>`;
    return send + (line || hist ? `<div class="ad-ap ${S.state}">${line ? `<p>${line}${apView && apView.diff && apView.count ? ' Tags on the items below show what has changed since the client\'s last approval.' : ''}</p>` : ''}${hist}</div>` : '');
  }
  const parentOf = path => { const p = String(path).split('.'); const i = +p.pop(); return [p.join('.'), i]; };
  const nodeTick = (path, name) => (selecting('boq') ? `<input type="checkbox" class="ad-tick" data-selnode="${path}" aria-label="Select everything in ${esc(name || 'this group')}">` : '');
  const itemTable = (items, path) => !items.length ? '' : `
          <div class="ad-table-wrap"><table class="ad-table ad-pay ad-bq">
            <thead><tr><th>Item</th><th class="n">Qty</th><th>Unit</th><th class="n">Rate (₹)</th><th class="n">Amount</th><th class="n">% done</th><th></th></tr></thead>
            <tbody>${items.map((it, ii) => { const k = `${path}:${ii}`; return `
              <tr>
                <td class="wide">${selecting('boq') ? `<div class="ad-selcell">${selTick('boq', k, it, it[0] || 'this item')}` : ''}<input class="w-name" data-bi="${k}:0" value="${esc(it[0])}" aria-label="Item">${selecting('boq') ? '</div>' : ''}</td>
                <td data-l="Qty"><input type="number" inputmode="decimal" min="0" step="any" class="w-num" data-bi="${k}:1" value="${esc(it[1])}" aria-label="Quantity"></td>
                <td data-l="Unit"><input class="w-unit" data-bi="${k}:2" value="${esc(it[2])}" aria-label="Unit" list="units"></td>
                <td data-l="Rate (₹)"><input type="number" inputmode="decimal" min="0" step="any" class="w-num" data-bi="${k}:3" value="${esc(it[3])}" aria-label="Rate"></td>
                <td class="calc" data-l="Amount" data-calc="i${k}">${rupees(amt(it))}</td>
                <td data-l="% done"><input type="number" inputmode="numeric" min="0" max="100" step="5" class="w-pct" data-bi="${k}:4" value="${+it[4] || 0}" aria-label="Percent done"></td>
                <td class="btns"><div class="ad-row-btns">${apTag(path, ii)}<button class="ad-icon del" data-delitem="${k}" type="button" aria-label="Delete item"><i class="fa-solid fa-trash"></i></button></div></td>
              </tr>`; }).join('')}
            </tbody></table></div>`;
  // up/down buttons; attr is left open so the direction can be appended
  const moveBtns = (attr, i, n, what) => `<button class="ad-icon" ${attr}:-1" type="button" aria-label="Move ${what} up" title="Move up"${i === 0 ? ' disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button><button class="ad-icon" ${attr}:1" type="button" aria-label="Move ${what} down" title="Move down"${i === n - 1 ? ' disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>`;
  const swap = (a, i, j) => { if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]]; };
  const addBtn = (attr, label) => `<button class="ad-btn ghost small ad-add" ${attr} type="button"><i class="fa-solid fa-plus"></i> ${label}</button>`;
  // what sits inside a group or sub-group: its own items, then its sub-groups (each drawn the same way),
  // then the add buttons. below: the button that adds a sibling after this one ("Add group below"…)
  const boqBody = (node, path, below) => `
          ${allItems(node).length || subsOf(node).length ? '' : '<p class="ad-hint ad-empty-group">No items yet.</p>'}
          ${itemTable(node.items || [], path)}
          ${(node.items || []).length && subsOf(node).length ? `<div class="ad-group-btns">${addBtn(`data-additem="${path}"`, 'Add item')}</div>` : ''}
          ${subsOf(node).map((sg, si) => `
          <div class="ad-subgroup">
            <div class="ad-group-head">
              ${nodeTick(`${path}.${si}`, sg.name)}
              <input class="ad-in" data-bsn="${path}.${si}" value="${esc(sg.name)}" aria-label="Sub-group name" placeholder="Sub-group, e.g. ${path.includes('.') ? 'Wardrobe' : 'Master bedroom'}">
              <span class="ad-sub" data-calc="n${path}.${si}">${rupees(sumOf(sg))}</span>
              ${moveBtns(`data-smove="${path}.${si}`, si, subsOf(node).length, 'sub-group')}
              <button class="ad-icon del" data-delsub="${path}.${si}" type="button" aria-label="Delete sub-group"><i class="fa-solid fa-trash"></i></button>
            </div>
            ${boqBody(sg, `${path}.${si}`, addBtn(`data-addsub="${path}:${si + 1}"`, 'Add sub-group below'))}
          </div>`).join('')}
          <div class="ad-group-btns">
            ${(node.items || []).length && subsOf(node).length ? '' : addBtn(`data-additem="${path}"`, subsOf(node).length ? 'Add item (no sub-group)' : 'Add item')}
            ${addBtn(`data-addsub="${path}:${subsOf(node).length}"`, path.includes('.') ? 'Add sub-group inside' : 'Add sub-group')}
            ${below}
          </div>`;
  // on a phone each group folds away under its name and total (admin.css); on a computer they are always open.
  // They start folded, except an empty group (just added) or the only one; a group being worked in stays open.
  const boqOpen = new WeakSet();
  const boqShut = g => !boqOpen.has(g) && cur.boqDraft.length > 1 && allItems(g).length > 0;
  function tabBoq() {
    const t = totals({ ...cur, boq: cur.boqDraft });
    apView = data.approvalsOff ? null : window.portalBoq.status({ ...cur, boq: cur.boqDraft });
    $('edPanel').innerHTML = `
      <h2>Bill of quantities</h2>
      ${boqApPanel()}
      <button class="ad-help-btn" data-help type="button" aria-expanded="false" aria-controls="boqHelp"><i class="fa-regular fa-circle-question"></i> How the BOQ works</button>
      <p class="ad-hint ad-help" id="boqHelp">Make a group for each trade (Carpentry, False ceiling…). Inside a group you can add items directly, or add sub-groups for rooms (Master bedroom, Guest bedroom…) with their own items. A sub-group can hold sub-groups of its own too (Wardrobe, Bed back panel…). You can add all the groups first and fill in the items later. Amounts work out from quantity × rate. “% done” drives the client's overall progress. Empty groups are not shown to the client. The client can approve changes to items only after you click “Send revision to client”. Until they approve the BOQ, what you Save can already show under their Payments, marked “Tentative”; after they approve, later changes stay hidden until you send them. “% done” goes to the client when you Save.</p>
      ${selecting('boq') ? '' : selBar('boq')}
      ${cur.boqDraft.map((g, gi) => `
        <div class="ad-group ad-boqg${boqShut(g) ? ' shut' : ''}" data-boqg="${gi}">
          <div class="ad-group-head">
            <button class="ad-icon ad-fold" data-boqfold type="button" aria-expanded="${!boqShut(g)}" aria-label="Show the items of ${esc(g.group || 'this group')}"><i class="fa-solid fa-chevron-down"></i></button>
            ${nodeTick(String(gi), g.group)}
            <input class="ad-in" data-bg="${gi}" value="${esc(g.group)}" aria-label="Group name" placeholder="Group, e.g. Carpentry">
            <span class="ad-sub" data-calc="n${gi}">${rupees(sumOf(g))}</span>
            <span class="ad-fold-n">${allItems(g).length} item${allItems(g).length === 1 ? '' : 's'}</span>
            ${moveBtns(`data-gmove="${gi}`, gi, cur.boqDraft.length, 'group')}
            <button class="ad-icon del" data-delgroup="${gi}" type="button" aria-label="Delete group"><i class="fa-solid fa-trash"></i></button>
          </div>
          ${boqBody(g, String(gi), addBtn(`data-addgroupafter="${gi}"`, 'Add group below'))}
        </div>`).join('')}
      ${selecting('boq') ? selBar('boq') : ''}
      <datalist id="units"><option value="sq ft"><option value="rft"><option value="nos"><option value="LS"><option value="points"><option value="sets"><option value="cu m"></datalist>
      <div class="ad-btn-row">
        <button class="ad-btn ghost small" id="addGroup" type="button"><i class="fa-solid fa-plus"></i> Add group</button>
        <label class="ad-btn ghost small ad-file" title="Adds every row of the file that has a quantity"><i class="fa-regular fa-file-excel"></i> Upload Excel<input type="file" id="boqFile" accept=".xlsx,.xls,.csv" aria-label="Upload a BOQ Excel file"></label>
      </div>
      <p class="ad-hint">Upload Excel adds the rows that have a quantity, from the studio's BOQ master or a BOQ downloaded from here, into matching groups and sub-groups.</p>
      <div class="ad-sum"><span>Total contract value</span><b data-calc="total">${rupees(t.contract)}</b></div>
      <div class="ad-sum ad-gst"><label for="gstPct">GST</label><span class="ad-gst-in"><input id="gstPct" type="number" min="0" max="100" step="any" data-gst value="${t.gstPct || ''}" placeholder="0" aria-label="GST percent"> %</span><b data-calc="gst">${rupees(t.gst)}</b></div>
      <div class="ad-sum ad-grand"><span>Total including GST</span><b data-calc="grand">${rupees(t.total)}</b></div>`;
    if (selecting('boq')) selNodes();
  }

  function showBoqTotals() {
    const t = totals({ ...cur, boq: cur.boqDraft }), put = (k, n) => { const e = document.querySelector(`[data-calc="${k}"]`); if (e) e.textContent = rupees(n); };
    put('total', t.contract); put('gst', t.gst); put('grand', t.total);
    fixLast('payments'); // a new BOQ value changes only the last instalment
  }

  /* ---------- Rooms: sizes and finishes of each room, worked out into BOQ items ---------- */
  // room: { id, name, l, w, h, area, peri (both only when taken from an outline in a drawing; used instead of l and w), opens: [{ kind: 'door'|'window', w, h, n }], lines: [...], gone: [ids of BOQ items whose line was deleted] }
  // line: { id, on, group, sub, name, unit, rate, waste, w, h, n, bid, sent }. "on" is what its quantity is measured from.
  // Sizes are kept as typed, in feet: 12.5 or 12'6". In the BOQ a line goes under its trade, in a sub-group named after the room.
  // bid is the id of the line's BOQ item, and sent holds the values last put there. An update changes only the values
  // that differ from sent, so a quantity or rate corrected by hand on the BOQ tab stays unless the same value changed here.
  const ROOM_ON = { floor: ['Floor area', 'sq ft'], ceiling: ['Ceiling area', 'sq ft'], wall: ['Wall area', 'sq ft'], skirting: ['Skirting length', 'rft'], size: ['Width × height', 'sq ft'], length: ['Length', 'rft'], count: ['Number', ''] };
  const TRADES = ['Civil', 'Electrical', 'Plumbing', 'False ceiling', 'Carpentry', 'Painting', 'HVAC'];
  let roomOpen = new Set();
  const feet = v => { // NaN: not a size
    const s = String(v ?? '').trim().replace(/[’′]/g, "'").replace(/[”″]|''/g, '"');
    if (!s) return 0;
    if (/^(\d+\.?\d*|\.\d+)$/.test(s)) return +s;
    let m = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?)?$/i);
    if (m) return +m[1] + (+m[2] || 0) / 12;
    m = s.match(/^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)$/i);
    return m ? +m[1] / 12 : NaN;
  };
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const roomSizes = r => {
    const l = feet(r.l), w = feet(r.w), h = feet(r.h), run = r.area ? feet(r.peri) : l && w ? 2 * (l + w) : 0, floor = r.area ? feet(r.area) : l * w;
    const opens = r.opens.map(o => ({ door: o.kind === 'door', w: feet(o.w), h: feet(o.h), n: +o.n || 0 }));
    const cut = opens.reduce((s, o) => s + o.w * o.h * o.n, 0), doors = opens.reduce((s, o) => s + (o.door ? o.w * o.n : 0), 0);
    return { floor, ceiling: floor, wall: run * h ? Math.max(0, run * h - cut) : 0, skirting: Math.max(0, run - doors) };
  };
  const lineQty = (r, x) => {
    const base = x.on === 'size' ? feet(x.w) * feet(x.h) : x.on === 'length' ? feet(x.w) : x.on === 'count' ? +x.n || 0 : roomSizes(r)[x.on];
    return round2(base * (1 + (x.on === 'count' ? 0 : Math.max(0, +x.waste || 0)) / 100));
  };
  const sizesOf = r => [...(r.area ? [r.area, r.peri] : [r.l, r.w]), r.h, ...r.opens.flatMap(o => [o.w, o.h]), ...r.lines.flatMap(x => (x.on === 'size' ? [x.w, x.h] : x.on === 'length' ? [x.w] : []))];
  const roomBad = r => sizesOf(r).some(v => Number.isNaN(feet(v)));
  const lineVals = (r, x) => ({ name: x.name.trim(), qty: lineQty(r, x), unit: x.unit, rate: +x.rate || 0, group: x.group, room: r.name.trim() });
  const roomSum = r => r.lines.reduce((s, x) => s + (x.name ? (lineQty(r, x) || 0) * (+x.rate || 0) : 0), 0);
  const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  // what putting this room in the BOQ would do now
  function roomPlan(r) {
    const add = [], change = [], remove = new Set((r.gone || []).filter(id => byId(cur.boqDraft, id)));
    r.lines.forEach(x => {
      const v = lineVals(r, x), it = byId(cur.boqDraft, x.bid);
      if (!v.name || !(v.qty > 0)) { if (it) remove.add(x.bid); return; }
      if (!it) { add.push({ x, v }); return; }
      const was = x.sent || {}, keys = Object.keys(v).filter(k => v[k] !== was[k]);
      if (keys.length) change.push({ x, v, it, was, keys });
    });
    return { add, change, remove: [...remove], any: add.length + change.length + remove.size > 0 };
  }
  const roomChip = r => {
    const c = (k, i, t) => `<span class="chip ${k}"><i class="fa-solid ${i}"></i>${t}</span>`;
    if (roomBad(r)) return c('bad', 'fa-triangle-exclamation', 'Check the sizes');
    const p = roomPlan(r), inBoq = r.lines.some(x => byId(cur.boqDraft, x.bid)) || p.remove.length;
    return p.any ? (inBoq ? c('warn', 'fa-rotate', 'Room changed, update BOQ?') : c('idle', 'fa-pen', 'Not in the BOQ yet')) : inBoq ? c('good', 'fa-circle-check', 'In the BOQ') : c('idle', 'fa-ruler-combined', 'No items yet');
  };
  const num = n => (Number.isNaN(n) ? '–' : round2(n).toLocaleString('en-IN'));
  const roomFacts = r => { const s = roomSizes(r); return `Floor and ceiling <b>${num(s.floor)} sq ft</b> · Walls <b>${num(s.wall)} sq ft</b> · Skirting <b>${num(s.skirting)} rft</b>`; };
  const unitWarn = x => { const u = ROOM_ON[x.on][1]; return x.name && u && !sameText(x.unit, u) ? `Priced per ${x.unit || '?'}, measured in ${u}` : ''; };
  const sizeIn = (attr, v, label, ph) => `<input class="w-size" ${attr} value="${esc(v)}" placeholder="${ph}" aria-label="${label}" autocomplete="off"${Number.isNaN(feet(v)) ? ' aria-invalid="true"' : ''}>`;
  const newLine = on => ({ id: newId(), on, group: '', sub: '', name: '', unit: '', rate: 0, waste: 0, w: '', h: '', n: 1 });
  const newRoom = () => ({ id: newId(), name: '', l: '', w: '', h: '10', opens: [{ kind: 'door', w: '3', h: '7', n: 1 }], gone: [],
    lines: ['floor', 'skirting', 'wall', 'ceiling'].map(newLine) });

  function roomCard(r, ri) {
    const open = roomOpen.has(r.id), name = esc(r.name || 'this room');
    return `
      <div class="ad-group ad-room" data-room="${ri}">
        <div class="ad-group-head">
          <button class="ad-icon" data-rmtoggle="${ri}" type="button" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${name}"><i class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></i></button>
          <input class="ad-in" data-rm="${ri}:name" value="${esc(r.name)}" aria-label="Room name" placeholder="Room, e.g. Master bedroom">
          <span data-rmchip="${ri}">${roomChip(r)}</span>
          <span class="ad-sub" data-rmsum="${ri}">${rupees(roomSum(r))}</span>
          <button class="ad-icon" data-rmcopy="${ri}" type="button" aria-label="Copy ${name}" title="Copy room"><i class="fa-regular fa-copy"></i></button>
          <button class="ad-icon del" data-rmdel="${ri}" type="button" aria-label="Delete ${name}" title="Delete room"><i class="fa-solid fa-trash"></i></button>
        </div>
        ${!open ? '' : `
        <div class="ad-room-size">
          ${[...(r.area ? [['area', 'Floor area (sq ft)'], ['peri', 'Around the walls (ft)']] : [['l', 'Length (ft)'], ['w', 'Width (ft)']]), ['h', 'Height (ft)']].map(([k, t]) => `<label><span>${t}</span>${sizeIn(`data-rm="${ri}:${k}"`, r[k], t, k === 'h' ? '10' : "12'6&quot;")}</label>`).join('')}
        </div>
        ${r.opens.map((o, oi) => `
        <div class="ad-room-open">
          <select class="ad-in" data-ro="${ri}:${oi}:kind" aria-label="Door or window"><option value="door"${o.kind === 'door' ? ' selected' : ''}>Door</option><option value="window"${o.kind === 'window' ? ' selected' : ''}>Window</option></select>
          ${sizeIn(`data-ro="${ri}:${oi}:w"`, o.w, 'Opening width in feet', 'Width')}<span>×</span>${sizeIn(`data-ro="${ri}:${oi}:h"`, o.h, 'Opening height in feet', 'Height')}<span>ft, number</span>
          <input class="w-size" type="number" inputmode="numeric" min="0" step="1" data-ro="${ri}:${oi}:n" value="${esc(o.n)}" aria-label="How many">
          <button class="ad-icon del" data-rodel="${ri}:${oi}" type="button" aria-label="Delete opening"><i class="fa-solid fa-trash"></i></button>
        </div>`).join('')}
        <div class="ad-group-btns">${addBtn(`data-roadd="${ri}:door"`, 'Add door')}${addBtn(`data-roadd="${ri}:window"`, 'Add window')}</div>
        <p class="ad-room-facts" data-rmfacts="${ri}">${roomFacts(r)}</p>
        ${!r.lines.length ? '' : `
        <div class="ad-table-wrap"><table class="ad-table ad-pay ad-room-lines">
          <thead><tr><th>Measured from</th><th>Item</th><th class="n">Wastage %</th><th class="n">Qty</th><th>Unit</th><th class="n">Rate (₹)</th><th class="n">Amount</th><th></th></tr></thead>
          <tbody>${r.lines.map((x, li) => { const k = `${ri}:${li}`; return `
            <tr>
              <td class="wide" data-l="Measured from"><select data-rl="${k}:on" aria-label="Measured from">${Object.entries(ROOM_ON).map(([v, [t]]) => `<option value="${v}"${x.on === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
                ${x.on === 'size' ? `<div class="ad-room-wh">${sizeIn(`data-rl="${k}:w"`, x.w, 'Width in feet', 'Width')}<span>×</span>${sizeIn(`data-rl="${k}:h"`, x.h, 'Height in feet', 'Height')}</div>` : ''}
                ${x.on === 'length' ? `<div class="ad-room-wh">${sizeIn(`data-rl="${k}:w"`, x.w, 'Length in feet', 'Length')}</div>` : ''}
                ${x.on === 'count' ? `<div class="ad-room-wh"><input class="w-size" type="number" min="0" step="any" data-rl="${k}:n" value="${esc(x.n)}" aria-label="Number"></div>` : ''}</td>
              <td class="wide" data-l="Item"><button class="ad-room-item" data-rlpick="${k}" type="button">${x.name ? `${esc(x.name)}<small>${esc([x.group, x.sub].filter(Boolean).join(' › '))}</small>` : 'Choose an item'}</button></td>
              <td data-l="Wastage %">${x.on === 'count' ? '' : `<input type="number" inputmode="decimal" min="0" step="any" class="w-pct" data-rl="${k}:waste" value="${esc(x.waste)}" aria-label="Wastage percent">`}</td>
              <td class="calc" data-l="Qty" data-rlqty="${k}">${num(lineQty(r, x))}</td>
              <td data-l="Unit">${esc(x.unit)}<small class="ad-room-warn">${esc(unitWarn(x))}</small></td>
              <td data-l="Rate (₹)"><input type="number" inputmode="decimal" min="0" step="any" class="w-num" data-rl="${k}:rate" value="${esc(x.rate)}" aria-label="Rate"${x.name ? '' : ' disabled'}></td>
              <td class="calc" data-l="Amount" data-rlamt="${k}">${rupees(x.name ? lineQty(r, x) * (+x.rate || 0) : 0)}</td>
              <td class="btns"><button class="ad-icon del" data-rldel="${k}" type="button" aria-label="Delete line"><i class="fa-solid fa-trash"></i></button></td>
            </tr>`; }).join('')}</tbody></table></div>`}
        <div class="ad-group-btns">
          ${addBtn(`data-rladd="${ri}:size"`, 'Add joinery (width × height)')}${addBtn(`data-rladd="${ri}:count"`, 'Add lights, points or fittings')}${addBtn(`data-rladd="${ri}:floor"`, 'Add another finish')}
        </div>
        <div class="ad-btn-row"><button class="ad-btn small" data-rmsend="${ri}" type="button"><i class="fa-solid fa-arrow-right"></i> Put this room in the BOQ</button></div>`}
      </div>`;
  }
  function tabRooms() {
    $('edPanel').innerHTML = `
      <h2>Rooms</h2>
      <p class="ad-hint">Enter each room's size and choose its finishes; the quantities work themselves out. Type sizes in feet, as 12.5 or 12'6". Doors and windows are taken off the walls, and doors off the skirting. If a rate already includes wastage, leave wastage at 0. The client never sees this tab. Once you put a room in the BOQ and Save, its items can show to the client under Payments, marked “Tentative”, until they approve the BOQ. After they approve, later changes stay hidden until you send the BOQ revision.</p>
      ${libBar()}
      ${cur.rooms.map(roomCard).join('') || '<p class="pt-empty">No rooms yet.</p>'}
      <div class="ad-btn-row">
        <button class="ad-btn ghost small" id="addRoom" type="button"><i class="fa-solid fa-plus"></i> Add room</button>
        <label class="ad-btn ghost small ad-file" title="Reads room names and sizes from a drawing saved as DXF"><i class="fa-solid fa-ruler-combined"></i> Rooms from AutoCAD<input type="file" id="cadFile" accept=".dxf,.dwg" aria-label="Upload an AutoCAD drawing saved as DXF"></label>
        ${cur.rooms.length > 1 ? '<button class="ad-btn small" data-rmsend="all" type="button"><i class="fa-solid fa-arrow-right"></i> Put all rooms in the BOQ</button>' : ''}
      </div>
      ${cur.rooms.length ? `<div class="ad-sum ad-grand"><span>All rooms, before GST</span><b id="roomsTotal">${rupees(cur.rooms.reduce((s, r) => s + roomSum(r), 0))}</b></div>` : ''}`;
    loadLib();
  }
  /* rooms from an AutoCAD drawing (cad-rooms.js finds them; nothing is uploaded) */
  let cadRooms = [];
  const cadBox = $('cadDialog'), roomNamed = n => cur.rooms.find(r => sameText(r.name, n));
  const cadSame = (x, r) => (x.area ? +r.area === x.area && +r.peri === x.peri : !r.area && Math.abs(feet(r.l) - x.l) < 0.02 && Math.abs(feet(r.w) - x.w) < 0.02);
  const cadSize = x => (x.area ? `${num(x.area)} sq ft, outline` : `${num(x.l)} × ${num(x.w)} ft = ${num(x.l * x.w)} sq ft`);
  const cadCount = () => { const n = cadBox.querySelectorAll('[data-cad]:checked').length; $('cadAdd').disabled = !n; $('cadAdd').textContent = n ? `Use ${n} room${n === 1 ? '' : 's'}` : 'Tick a room'; };
  $('edPanel').addEventListener('change', async e => {
    if (e.target.id !== 'cadFile') return;
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    await busy(async () => {
      const found = window.readCadRooms(await f.text());
      if (!found.length) throw new Error('No rooms were found. Each room needs a label with its size, such as BEDROOM 4267X3657, placed directly in the drawing and not inside a block.');
      const used = new Set(), times = {};
      found.forEach(x => { const k = x.name.toLowerCase(); times[k] = (times[k] || 0) + 1; });
      cadRooms = found.map(x => { // two different bedrooms both labelled BEDROOM become Bedroom 1 and Bedroom 2
        let name = x.name, n = 1;
        const many = times[x.name.toLowerCase()] > 1;
        if (many) do name = /\d$/.test(x.name) ? `${x.name} (${n++})` : `${x.name} ${n++}`; while (used.has(name.toLowerCase()) || times[name.toLowerCase()]);
        used.add(name.toLowerCase());
        const old = roomNamed(name), same = old && cadSame(x, old);
        return { ...x, name, old, same, on: !same && !(old && many) && !/^sh[\s.-]*\d/i.test(name) }; // shafts start unticked
      });
      $('cadNote').textContent = `${found.length} room${found.length === 1 ? '' : 's'} found in ${f.name}. Untick any you don't need. Each new room starts with one 3 × 7 ft door, so check the doors and windows afterwards.`;
      $('cadList').innerHTML = cadRooms.map((x, i) => `
        <label class="ad-cad-row"><input type="checkbox" data-cad="${i}"${x.on ? ' checked' : ''}${x.same ? ' disabled' : ''}>
          <span>${esc(x.name)}<small>${[x.same ? 'Already in Rooms with this size' : x.old ? `Updates the size of ${esc(x.old.name)} (now ${num(roomSizes(x.old).floor)} sq ft)` : '', x.count > 1 ? `Drawn ${x.count} times` : ''].filter(Boolean).join(' · ')}</small></span>
          <b>${cadSize(x)}</b></label>`).join('');
      cadCount(); cadBox.showModal();
    });
  });
  $('cadList').addEventListener('change', cadCount);
  $('cadClose').addEventListener('click', () => cadBox.close());
  $('cadAdd').addEventListener('click', () => {
    const h = $('cadHeight').value.trim();
    if (!(feet(h) > 0)) { toast(`The height can't be read. Type it as 10 or 9'6".`); $('cadHeight').focus(); return; }
    const pick = [...cadBox.querySelectorAll('[data-cad]:checked')].map(c => cadRooms[+c.dataset.cad]);
    let added = 0, updated = 0;
    cadBox.close();
    restructure(() => pick.forEach(x => {
      const r = x.old || Object.assign(newRoom(), { name: x.name, h });
      if (x.old) updated++; else { cur.rooms.push(r); added++; }
      r.l = String(x.l || ''); r.w = String(x.w || '');
      if (x.area) { r.area = String(x.area); r.peri = String(x.peri); } else { delete r.area; delete r.peri; }
    }));
    toast(`${[added && `${added} room${added === 1 ? '' : 's'} added`, updated && `${updated} updated`].filter(Boolean).join(', ')}. Check the doors and windows, then choose the finishes.`);
  });
  // refresh the worked-out figures in place, so the box being typed in keeps its focus
  function roomSync(ri) {
    const r = cur.rooms[ri], put = (sel, html) => { const e = document.querySelector(sel); if (e) e.innerHTML = html; };
    put(`[data-rmchip="${ri}"]`, roomChip(r)); put(`[data-rmsum="${ri}"]`, rupees(roomSum(r))); put(`[data-rmfacts="${ri}"]`, roomFacts(r));
    r.lines.forEach((x, li) => {
      const q = lineQty(r, x);
      put(`[data-rlqty="${ri}:${li}"]`, num(q)); put(`[data-rlamt="${ri}:${li}"]`, rupees(x.name ? q * (+x.rate || 0) : 0));
    });
    put('#roomsTotal', rupees(cur.rooms.reduce((s, y) => s + roomSum(y), 0)));
  }
  $('edPanel').addEventListener('input', e => {
    const el = e.target, key = el.dataset.rm || el.dataset.ro || el.dataset.rl;
    if (!key) return;
    const p = key.split(':'), r = cur.rooms[+p[0]], f = p[p.length - 1];
    const on = el.dataset.rm ? r : el.dataset.ro ? r.opens[+p[1]] : r.lines[+p[1]];
    on[f] = el.type === 'number' ? Math.max(0, +el.value || 0) : el.value;
    setDirty(true);
    if (el.dataset.rl && f === 'on') { renderEditor(); document.querySelector(`[data-rl="${key}"]`)?.focus(); return; }
    if (el.classList.contains('w-size') && el.type !== 'number') { if (Number.isNaN(feet(el.value))) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
    roomSync(+p[0]);
  });
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset, R = cur && cur.rooms;
    const add = (r, at) => { R.splice(at, 0, r); roomOpen = new Set([r.id]); };
    if (b.id === 'addRoom') { restructure(() => add(newRoom(), R.length)); document.querySelector(`[data-rm="${R.length - 1}:name"]`)?.focus(); }
    else if (d.rmtoggle) { const id = R[+d.rmtoggle].id; if (!roomOpen.delete(id)) roomOpen.add(id); renderEditor(); document.querySelector(`[data-rmtoggle="${d.rmtoggle}"]`)?.focus(); }
    else if (d.rmcopy) {
      const i = +d.rmcopy, c = JSON.parse(JSON.stringify(R[i]));
      c.id = newId(); c.name = `${c.name || 'Room'} copy`; c.gone = [];
      c.lines.forEach(x => { x.id = newId(); delete x.bid; delete x.sent; }); // the copy gets BOQ items of its own
      restructure(() => add(c, i + 1));
      document.querySelector(`[data-rm="${i + 1}:name"]`)?.select();
    }
    else if (d.rmdel) {
      const r = R[+d.rmdel], n = r.lines.filter(x => byId(cur.boqDraft, x.bid)).length;
      if (confirm(`Delete ${r.name ? `“${r.name}”` : 'this room'}?${n ? ` Its ${n} item${n === 1 ? '' : 's'} already in the BOQ stay there; delete them on the BOQ tab if they aren't needed.` : ''}`)) restructure(() => R.splice(+d.rmdel, 1));
    }
    else if (d.roadd) { const [i, kind] = d.roadd.split(':'); restructure(() => R[+i].opens.push({ kind, w: kind === 'door' ? '3' : '4', h: kind === 'door' ? '7' : '4', n: 1 })); }
    else if (d.rodel) { const [i, o] = d.rodel.split(':'); restructure(() => R[+i].opens.splice(+o, 1)); }
    else if (d.rladd) { const [i, on] = d.rladd.split(':'); restructure(() => R[+i].lines.push(newLine(on))); }
    else if (d.rldel) {
      const [i, l] = d.rldel.split(':'), r = R[+i];
      restructure(() => { const [x] = r.lines.splice(+l, 1); if (x.bid) r.gone = [...(r.gone || []), x.bid]; });
    }
    else if (d.rlpick) openPicker(d.rlpick);
    else if (d.rmsend) sendRooms(d.rmsend === 'all' ? R : [R[+d.rmsend]]);
  });

  /* rooms -> the BOQ draft */
  const boqHome = id => { // the list that holds a BOQ item
    const look = n => ((n.items || []).some(it => it[5] === id) ? n.items : subsOf(n).reduce((f, s) => f || look(s), null));
    return cur.boqDraft.reduce((f, g) => f || look(g), null);
  };
  const takeOut = id => { const list = boqHome(id); return list ? list.splice(list.findIndex(it => it[5] === id), 1)[0] : null; };
  function roomPlace(v) { // Trade › Room, made if it isn't there
    const trade = v.group || 'Items';
    let g = cur.boqDraft.find(y => sameText(y.group, trade));
    if (!g) { g = { group: trade, items: [], subs: [] }; cur.boqDraft.push(g); }
    g.subs = subsOf(g);
    let s = g.subs.find(y => sameText(y.name, v.room));
    if (!s) { s = { name: v.room, items: [] }; g.subs.push(s); }
    s.items = s.items || [];
    return s.items;
  }
  function sendRooms(list) {
    const bad = list.find(roomBad), unnamed = list.find(r => !r.name.trim());
    const show = (r, msg) => { roomOpen.add(r.id); renderEditor(); toast(msg); };
    if (unnamed) return show(unnamed, 'Give the room a name first. It becomes the sub-group in the BOQ.');
    if (bad) return show(bad, `A size in “${bad.name}” can't be read. Type it as 12.5 or 12'6".`);
    const plans = list.map(r => ({ r, p: roomPlan(r) })).filter(x => x.p.any);
    if (!plans.length) return toast(list.some(r => r.lines.some(x => byId(cur.boqDraft, x.bid))) ? 'The BOQ already matches.' : 'Nothing to put in the BOQ yet. Enter the sizes and choose an item first.');
    // values corrected by hand on the BOQ tab that this update would replace, and items it would take out
    const at = { name: 0, qty: 1, unit: 2, rate: 3 };
    const hand = plans.flatMap(({ p }) => p.change.flatMap(c => c.keys.filter(k => k in at && c.it[at[k]] !== c.was[k] && c.it[at[k]] !== c.v[k]).map(k => `${c.it[0]}: ${k === 'qty' ? 'quantity' : k} ${c.it[at[k]]} becomes ${c.v[k]}`)));
    const out = plans.flatMap(({ p }) => p.remove.map(id => byId(cur.boqDraft, id)[0]));
    const some = a => a.slice(0, 8).map(s => `• ${s}`).join('\n') + (a.length > 8 ? `\n…and ${a.length - 8} more` : '');
    if ((hand.length || out.length) && !confirm([hand.length && `You changed these on the BOQ tab. The room's values will replace them:\n${some(hand)}`, out.length && `These are no longer in the room and will be removed from the BOQ:\n${some(out)}`, 'Update the BOQ?'].filter(Boolean).join('\n\n'))) return;
    let added = 0, changed = 0;
    const tidy = (trade, room) => { // drop a room's sub-group that the update left empty
      const g = cur.boqDraft.find(y => sameText(y.group, trade));
      if (g) g.subs = subsOf(g).filter(s => !sameText(s.name, room) || allItems(s).length || subsOf(s).length);
    };
    restructure(() => plans.forEach(({ r, p }) => {
      p.change.forEach(({ x, v, it, was, keys }) => {
        keys.forEach(k => { if (k in at) it[at[k]] = v[k]; });
        if (keys.includes('group') || keys.includes('room')) { const item = takeOut(x.bid); roomPlace(v).push(item); tidy(was.group, was.room); }
        x.sent = v; changed++;
      });
      p.add.forEach(({ x, v }) => { x.bid = newId(); x.sent = v; roomPlace(v).push([v.name, v.qty, v.unit, v.rate, 0, x.bid]); added++; });
      p.remove.forEach(takeOut);
      if (p.remove.length) cur.boqDraft.forEach(g => tidy(g.group, r.name));
    }));
    toast(`BOQ updated: ${[added && `${added} added`, changed && `${changed} changed`, out.length && `${out.length} removed`].filter(Boolean).join(', ')}. Check the BOQ tab, then send the revision to the client.`);
  }
  // after "Discard these changes" the BOQ is back at older values: compare the rooms with those
  const roomsResync = () => cur.rooms.forEach(r => r.lines.forEach(x => {
    const it = byId(cur.boqDraft, x.bid);
    if (it && x.sent) x.sent = { ...x.sent, name: it[0], qty: it[1], unit: it[2], rate: it[3] };
  }));

  /* the studio's rate list (BOQ master), kept in private storage that only staff can read: { name, date, items: [[trade, part, item, unit, rate]] } */
  let lib = null, libState = ''; // '' not asked yet · loading · ready · none · error
  const libBar = () => `
      <div class="ad-dlbar" id="libBar"><span>${libState === 'ready' ? `Rates from ${esc(lib.name)}: ${lib.items.length.toLocaleString('en-IN')} items, uploaded ${fmtDate(lib.date)}`
        : libState === 'none' ? 'No rate list yet. Upload your BOQ master once, and every project can use it.'
        : libState === 'error' ? 'The rate list could not be loaded. Check the internet connection and open this tab again.' : 'Loading the rate list…'}</span>
        <label class="ad-btn ghost small ad-file"><i class="fa-regular fa-file-excel"></i> ${libState === 'ready' ? 'Replace' : 'Upload'} BOQ master<input type="file" id="libFile" accept=".xlsx,.xls,.csv" aria-label="Upload the BOQ master"></label>
      </div>`;
  const showLib = () => { const e = $('libBar'); if (e) e.outerHTML = libBar(); };
  async function loadLib() {
    if (libState === 'loading' || libState === 'ready' || libState === 'none') return;
    libState = 'loading'; showLib();
    try { lib = await DB.rateList(); libState = lib ? 'ready' : 'none'; } catch (x) { console.warn(x); libState = 'error'; }
    showLib();
  }
  $('edPanel').addEventListener('change', async e => {
    if (e.target.id !== 'libFile') return;
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    await busy(async () => {
      const items = (await readBoqRows(f)).map(x => [x.group, x.sub, x.name, x.unit, x.rate]);
      if (!items.length) throw new Error('No items were found in this file.');
      if (lib && !confirm(`Replace the rate list (${lib.items.length} items) with ${f.name} (${items.length} items)?\n\nItems already chosen in rooms keep their rates.`)) return;
      const next = { name: f.name, date: todayISO, items };
      await DB.saveRateList(next);
      lib = next; libState = 'ready'; showLib();
      toast(`Rate list saved: ${items.length} items. It is ready for every project.`);
    });
  });

  /* choosing an item for a line */
  let pickFor = null;
  const picker = $('itemDialog');
  function openPicker(key) {
    const [ri, li] = key.split(':').map(Number);
    pickFor = cur.rooms[ri].lines[li];
    const trades = lib ? [...new Set(lib.items.map(i => i[0]).filter(Boolean))] : TRADES;
    $('itemTrade').innerHTML = `<option value="">All trades</option>${trades.map(t => `<option${sameText(t, pickFor.group || (pickFor.on === 'size' ? 'Carpentry' : '')) ? ' selected' : ''}>${esc(t)}</option>`).join('')}`;
    $('itemSearch').value = '';
    drawPicker(); picker.showModal(); $('itemSearch').focus();
  }
  function drawPicker() {
    const own = $('itemSearch').value.trim(), words = own.toLowerCase().split(/\s+/).filter(Boolean), trade = $('itemTrade').value, unit = ROOM_ON[pickFor.on][1];
    const hits = (lib ? lib.items : []).map((i, n) => ({ i, n })).filter(({ i }) => (!trade || i[0] === trade) && words.every(w => `${i[0]} ${i[1]} ${i[2]}`.toLowerCase().includes(w)));
    if (unit) hits.sort((a, b) => sameText(b.i[3], unit) - sameText(a.i[3], unit) || a.n - b.n); // items priced in the line's unit first
    $('itemList').innerHTML = (hits.length ? hits.slice(0, 60).map(({ i, n }) => `<button type="button" data-lib="${n}"><span>${esc(i[2])}<small>${esc([i[0], i[1]].filter(Boolean).join(' › '))}</small></span><b>${rupees(i[4])} / ${esc(i[3])}</b></button>`).join('')
      : `<p class="ad-hint">${lib ? 'No item matches.' : 'No rate list is loaded. Upload your BOQ master on the Rooms tab, or type a name to add your own item.'}</p>`)
      + (hits.length > 60 ? `<p class="ad-hint">Showing 60 of ${hits.length}. Type more words to narrow it down.</p>` : '');
    $('itemOwn').hidden = !own;
    $('itemOwn').textContent = trade ? `Add “${own}” as your own ${trade} item` : `To add “${own}” as your own item, choose a trade first`;
    $('itemOwn').disabled = !trade;
  }
  const pickDone = v => { picker.close(); restructure(() => Object.assign(pickFor, v)); };
  $('itemSearch').addEventListener('input', drawPicker);
  $('itemTrade').addEventListener('change', drawPicker);
  $('itemClose').addEventListener('click', () => picker.close());
  $('itemOwn').addEventListener('click', () => pickDone({ group: $('itemTrade').value, sub: '', name: $('itemSearch').value.trim(), unit: ROOM_ON[pickFor.on][1] || 'nos', rate: 0 }));
  $('itemList').addEventListener('click', e => {
    const b = e.target.closest('[data-lib]');
    if (b) { const [group, sub, name, unit, rate] = lib.items[+b.dataset.lib]; pickDone({ group, sub, name, unit, rate }); }
  });

  /* ---------- Payments ---------- */
  const pct2 = n => +(+n || 0).toFixed(2); // shares are kept exact, shown to 2 decimals
  const pctOk = sum => Math.abs(sum - 100) < 0.01;
  /* Payments has three parts:
     payments   = the contract, instalments as shares of the BOQ value
     designPays = the design fee, instalments as shares of a typed lump sum (project.designFee, with its own GST project.designGst)
     vendorPays = payments to vendors, typed amounts; each one is either shown to the client or kept for the studio */
  let paySeg = 'contract';
  // the comment box of a vendor payment: opened or closed with its button; one with a comment starts open
  const vpNotes = new WeakMap(), vpNoteOpen = v => vpNotes.has(v) ? vpNotes.get(v) : !!(v.note || '').trim();
  // vendor payments are listed newest first: by the day paid, or the due date until then; ones without a date (just added) are on top
  const vpDate = v => v.paid || v.due || '9999-99-99';
  const vpOrder = () => cur.vendorPays.map((v, i) => i).sort((a, b) => vpDate(cur.vendorPays[b]).localeCompare(vpDate(cur.vendorPays[a])) || b - a);
  const SCHED = {
    payments: { base: () => totals(cur).payBase, gstPct: () => totals(cur).gstPct, word: 'instalment' },
    designPays: { base: () => Math.max(0, +cur.project.designFee || 0), gstPct: () => Math.max(0, +cur.project.designGst || 0), word: 'stage' }
  };
  // one instalment's figures: before GST, its GST (none if it is marked "no GST") and its total
  const payRow = (key, p) => { const base = SCHED[key].base() * (+p.pct || 0) / 100, g = p.noGst ? 0 : base * SCHED[key].gstPct() / 100; return { base, gst: g, total: base + g }; };
  // a project with no BOQ yet: the contract instalments are typed as amounts, and their shares follow from them
  const byAmount = key => key === 'payments' && !(totals(cur).payContract > 0);
  // the last instalment is never typed: it is always what is left of 100% (typed amounts: every share is worked out)
  // Contract with a BOQ: each instalment keeps its rupee amount (amt) and its share follows from it, so a change to the
  // BOQ value moves only the last instalment.
  const fixLast = key => {
    const ps = cur[key], last = ps.length - 1;
    if (byAmount(key)) { const s = ps.reduce((t, x) => t + Math.max(0, +x.amt || 0), 0); if (s > 0) ps.forEach(x => { x.pct = Math.max(0, +x.amt || 0) / s * 100; }); return; }
    if (key === 'payments' && last >= 0) {
      const c = totals(cur).payContract;
      ps.forEach((p, i) => {
        if (i === last) return;
        if (p.amt == null || p.amt === '') p.amt = c * (+p.pct || 0) / 100; // a new row, or one from a schedule template
        p.pct = Math.max(0, +p.amt || 0) / c * 100;
      });
      const rest = Math.max(0, 100 - ps.slice(0, last).reduce((s, x) => s + (+x.pct || 0), 0));
      ps[last].pct = rest; ps[last].amt = c * rest / 100;
      return;
    }
    if (last >= 0) ps[last].pct = Math.max(0, 100 - ps.slice(0, last).reduce((s, x) => s + (+x.pct || 0), 0));
  };
  // when a project opens, or a schedule is swapped in: fix each contract instalment's amount at today's BOQ value
  const freezePays = () => { const c = totals(cur).payContract; if (c > 0) cur.payments.forEach(p => { p.amt = c * (+p.pct || 0) / 100; }); };
  const put = (k, txt) => { const e = document.querySelector(`[data-calc="${k}"]`); if (e) e.textContent = txt; };
  // after a share, amount or GST box changes, refresh every row and the totals (but not the box being typed in)
  function balancePays(key, el) {
    fixLast(key);
    const sum = { pct: 0, base: 0, gst: 0, total: 0 };
    cur[key].forEach((p, k) => {
      const a = document.querySelector(`[data-py="${key}:${k}:pct"]`), b = document.querySelector(`[data-py="${key}:${k}:amt"]`), r = payRow(key, p);
      if (a && a !== el) a.value = pct2(p.pct);
      if (b && b !== el) b.value = Math.round(r.base);
      put(`${key}-g${k}`, rupees(r.gst)); put(`${key}-t${k}`, rupees(r.total));
      sum.pct += +p.pct || 0; sum.base += r.base; sum.gst += r.gst; sum.total += r.total;
    });
    put(`${key}-pct`, `${pct2(sum.pct)}%`); put(`${key}-sumPct`, `${pct2(sum.pct)}%`);
    put(`${key}-sumAmt`, rupees(sum.base)); put(`${key}-sumGst`, rupees(sum.gst)); put(`${key}-sumTot`, rupees(sum.total));
    showReceipts(key);
    const w = $(`${key}-warn`); if (w) w.hidden = pctOk(sum.pct) || byAmount(key);
  }
  // money received against a stage: in one go (p.paid, a date), or in parts (p.recs = [{ date, amt }]); see portalPay
  const balText = s => s.over ? `<b class="ad-over">${rupees(s.over)} more than this stage</b>` : s.left ? `Balance receivable <b>${rupees(s.left)}</b>` : '<b class="ad-ok"><i class="fa-solid fa-circle-check"></i> Fully received</b>';
  const gotCell = s => `<span class="ad-got-cell">Balance <b>${rupees(s.left)}</b><small>Received ${rupees(s.got)}</small></span>`;
  // after an amount or date changes: every receipt's balance, the stage's own balance, and the totals above the table
  function showReceipts(key) {
    const all = cur[key].map(p => window.portalPay(p, payRow(key, p).total));
    all.forEach((s, i) => {
      s.rows.forEach((r, j) => { const e = document.querySelector(`[data-calc="rc-${key}-${i}-${j}"]`); if (e) e.innerHTML = balText(r); });
      const c = document.querySelector(`[data-calc="got-${key}-${i}"]`), b = document.querySelector(`[data-paidtoday="${key}:${i}"]`), part = document.querySelector(`.ad-part[data-addrec="${key}:${i}"]`);
      if (c) c.innerHTML = gotCell(s);
      if (b) b.hidden = s.full; if (part) part.hidden = s.full;
    });
    drawSel();
    put(`${key}-gotSum`, rupees(all.reduce((t, s) => t + s.got, 0))); put(`${key}-leftSum`, rupees(all.reduce((t, s) => t + s.left, 0)));
  }
  // architecture: the design fee is the area × the agreed rate per sq ft, once both are typed; otherwise the fee itself is typed
  const feeByArea = () => cur.project.type === 'architecture' && +cur.project.designArea > 0 && +cur.project.designRate > 0;
  // the names the studio bills in, for each design fee stage (p.billTo). The first is the usual one: a stage without billTo is billed in it
  const BILL_NAMES = ['Urban Arch Studio', 'Urban Creations', 'Utkarsh Raipat'];
  // choosing several instalments, vendor payments, BOQ items ('boq'), purchases ('buys') or drawings, to do one thing to all of them:
  // paySel = { key, on: the chosen rows, act: what to do, date, arg: a %, place, vendor or text } while it is open. An invoice is frozen once raised, so its stage's GST, name and row stay as they are
  let paySel = null;
  const SEL_DATED = { due: 'Due date', paid: 'Date', ordered: 'Ordered on', got: 'Received on', need: 'Needed on site by', eta: 'Expected on', date: 'Date of the drawings' };
  const SEL_NUM = { done: ['Percent done', '0 to 100', 'min="0" max="100"'], rate: ['Change the rates by this percent', 'e.g. 5 or -5', ''] };
  const SEL_TEXT = { cat: ['Type of drawing', 'e.g. Structural', 'list="dwCats"'], rev: ['Revision', 'e.g. R1', ''] };
  const SEL_LIST = { move: ['Group to move to', () => boqPlaces()], vendor: ['Vendor', () => [...vens].map(([k, v]) => [k, v.name]).sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }))] };
  // every group and sub-group of the BOQ as [path, name with the groups around it]
  const boqPlaces = () => { const walk = (n, path, names) => { const at = [...names, (names.length ? n.name : n.group) || 'No name']; return [[path, at.join(' › ')], ...subsOf(n).flatMap((s, i) => walk(s, `${path}.${i}`, at))]; }; return cur.boqDraft.flatMap((g, i) => walk(g, String(i), [])); };
  const selRows = key => (key === 'boq' ? cur.boqDraft.flatMap(allItems) : key === 'buys' ? buyIn(buySeg) : key === 'drawings' ? dwIn(dwSeg) : cur[key]);
  const selFind = (key, ref) => { if (key === 'boq') { const [path, i] = ref.split(':'); return nodeAt(path).items[+i]; } return (key === 'buys' ? cur.purchases : cur[key])[+ref]; };
  const selTick = (key, ref, x, name) => `<input type="checkbox" class="ad-tick" data-paysel="${key}:${ref}"${paySel.on.has(x) ? ' checked' : ''} aria-label="Select ${esc(name)}">`;
  const selecting = key => !!paySel && paySel.key === key && selRows(key).length > 1;
  const selActs = key => (key === 'drawings' ? [['get', 'Download as one ZIP'], ['cat', in3d() ? 'Set the room or view' : 'Set the type'], ['rev', 'Set the revision'], ['date', 'Set the date'], ['swap', in3d() ? 'Move to Drawings' : 'Move to 3D views'], ['del', 'Delete']]
    : key === 'boq' ? [['done', 'Set % done'], ['rate', 'Raise or lower the rates by %'], ['move', 'Move to a group'], ['del', 'Delete']]
    : key === 'buys' ? [['ordered', 'Mark as ordered'], ['got', 'Mark as received'], ['unordered', 'Mark as not ordered'], ['ungot', 'Mark as not received'], ['need', 'Set “needed on site by”'], ['eta', 'Set the expected delivery date'], ...(vens.size ? [['vendor', 'Set the vendor']] : []), ['del', 'Delete']]
    : key === 'vendorPays'
    ? [['paid', 'Mark as paid'], ['unpaid', 'Mark as not paid'], ['due', 'Set the due date'], ['mode:cash', 'Paid by cash'], ['mode:online', 'Paid online'], ['show', 'Show to the client'], ['hide', 'Keep for the studio only'], ['del', 'Delete']]
    : [['paid', 'Mark as received'], ['unpaid', 'Mark as not received'], ['due', 'Set the due date'], ['gst', 'Charge GST'], ['nogst', 'No GST'],
      ...(key === 'designPays' ? BILL_NAMES.map((n, i) => [`bill:${i}`, `Billed to ${n}`]) : []), ['del', 'Delete']]);
  const selOn = key => (paySel && paySel.key === key ? selRows(key).filter(p => paySel.on.has(p)) : []);
  const selSum = key => {
    const L = selOn(key), ven = key === 'vendorPays';
    if (!L.length) return `Tick the ${key === 'boq' ? 'items' : key === 'buys' ? 'purchases' : key === 'drawings' ? (in3d() ? '3D views' : 'drawings') : 'payments'} you want`;
    if (key === 'drawings') { const size = L.reduce((s, d) => s + (+d.size || 0), 0); return `<b>${L.length} selected</b>${size ? ` · ${esc(fileSize(size))}` : ''}`; }
    if (key === 'boq' || key === 'buys') return `<b>${L.length} selected</b> · ${rupees(L.reduce((s, x) => s + (key === 'boq' ? amt(x) : priceOf(x)), 0))}`;
    const s = L.reduce((a, p) => { const total = (ven ? vendorRow(p) : payRow(key, p)).total; return { total: a.total + total, left: a.left + (ven ? (p.paid ? 0 : total) : window.portalPay(p, total).left) }; }, { total: 0, left: 0 });
    return `<b>${L.length} selected</b> · ${rupees(s.total)}${s.left ? ` · ${rupees(s.left)} still to ${ven ? 'pay' : 'receive'}` : ''}`;
  };
  const selBar = key => {
    const all = selRows(key).length;
    if (all < 2) return '';
    if (!paySel || paySel.key !== key) return `<div class="ad-btn-row ad-selbar"><button class="ad-btn ghost small" data-selstart="${key}" type="button"><i class="fa-regular fa-square-check"></i> Select several</button></div>`;
    const n = selOn(key).length, { act, date, arg } = paySel, num1 = SEL_NUM[act], text = act === 'cat' && in3d() ? ['Room or view', 'e.g. Living room', 'list="dwCats"'] : SEL_TEXT[act], list = SEL_LIST[act];
    return `<div class="ad-btn-row ad-selbar on${['boq', 'buys', 'drawings'].includes(key) ? ' stick' : ''}">
      <button class="ad-btn ghost small" data-selall="${key}" type="button">${n === all ? 'Clear all' : 'Select all'}</button>
      <span class="ad-selsum" aria-live="polite">${selSum(key)}</span>
      <select data-selact aria-label="What to do with the selected ones"><option value="">Choose what to do</option>${selActs(key).map(([k, l]) => `<option value="${k}"${k === act ? ' selected' : ''}>${l}</option>`).join('')}</select>
      ${SEL_DATED[act] ? `<input type="date" data-seldate value="${esc(date)}" aria-label="${SEL_DATED[act]}">` : ''}${num1 ? `<span class="ad-selpct"><input type="number" step="any" ${num1[2]} data-selarg value="${esc(arg)}" placeholder="${num1[1]}" aria-label="${num1[0]}"> %</span>` : ''}${text ? `<input data-selarg value="${esc(arg)}" placeholder="${text[1]}" aria-label="${text[0]}" ${text[2]} autocomplete="off">` : ''}${list ? `<select data-selarg aria-label="${list[0]}"><option value="">Choose</option>${list[1]().map(([k, l]) => `<option value="${esc(k)}"${k === arg ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
      <button class="ad-btn ${act === 'del' ? 'danger' : 'ghost'} small" data-selgo="${key}" type="button"${n && act ? '' : ' disabled'}>${act === 'del' ? '<i class="fa-solid fa-trash"></i> Delete' : act === 'get' ? '<i class="fa-solid fa-download"></i> Download' : 'Apply'}</button>
      <button class="ad-btn ghost small" data-seloff type="button">Done</button></div>`;
  };
  const drawSel = () => { const e = paySel && document.querySelector('.ad-selbar.on'); if (e) e.outerHTML = selBar(paySel.key); selNodes(); };
  // the tick on a BOQ group or sub-group: all of its items, some or none
  const selNodes = () => document.querySelectorAll('[data-selnode]').forEach(b => { const L = allItems(nodeAt(b.dataset.selnode)), n = L.filter(x => paySel.on.has(x)).length; b.checked = n > 0 && n === L.length; b.indeterminate = n > 0 && n < L.length; b.disabled = !L.length; });
  $('edPanel').addEventListener('change', e => {
    const d = e.target.dataset;
    if (!paySel) return;
    if (d.paysel !== undefined) { const [key, ...ref] = d.paysel.split(':'); paySel.on[e.target.checked ? 'add' : 'delete'](selFind(key, ref.join(':'))); drawSel(); }
    else if (d.selnode !== undefined) {
      const at = document.querySelectorAll(`[data-paysel^="boq:${d.selnode}:"], [data-paysel^="boq:${d.selnode}."]`);
      allItems(nodeAt(d.selnode)).forEach(x => paySel.on[e.target.checked ? 'add' : 'delete'](x));
      at.forEach(b => { b.checked = e.target.checked; }); drawSel();
    }
    else if (d.selarg !== undefined) paySel.arg = e.target.value;
    else if (d.selact !== undefined) { paySel.act = e.target.value; paySel.arg = ''; drawSel(); document.querySelector('[data-selact]').focus(); }
    else if (d.seldate !== undefined) paySel.date = e.target.value;
  });
  // the whole amount, or what is left of a stage received in parts
  const markReceived = (key, p, date) => {
    const left = window.portalPay(p, payRow(key, p).total).left;
    if ((p.recs || []).length) { p.recs = p.recs.filter(r => +r.amt > 0); p.recs.push({ date, amt: Math.round(left) }); } else p.paid = date;
  };
  function applyDrawings() {
    const L = selOn('drawings'), { act } = paySel, box = document.querySelector('[data-seldate], [data-selarg]'), v = box ? box.value.trim() : '';
    const word = dwWord;
    if (!L.length || !act) return;
    if (box && (act === 'date' ? !isDate(v) : !v)) { toast(act === 'date' ? 'Choose the date first.' : `Type the ${act === 'rev' ? 'revision' : in3d() ? 'room or view' : 'type of drawing'} first.`); box.focus(); return; }
    if (act === 'get') {
      const n = L.filter(d => d.file).length, none = L.length - n;
      if (!n) { toast('The selected ones have no files to download.'); return; }
      toast('Preparing the drawings…');
      busy(async () => {
        await window.UASReport.drawingsZip([{ ...cur, drawings: L }], d => DB.drawingBlob('staff', d), (k, all) => toast(`Downloading drawings: ${k} of ${all}…`));
        toast(`${word(n)} downloaded as one ZIP file.${none ? ` ${none} had no file.` : ''}`);
      });
      return;
    }
    if (act === 'del') {
      if (!confirm(`Delete ${word(L.length)}?\n\n${L.slice(0, 8).map(d => `• ${d.name || d.fname}`).join('\n')}${L.length > 8 ? `\nand ${L.length - 8} more` : ''}\n\nThe client won't see ${L.length === 1 ? 'it' : 'them'} any more once you Save.`)) return;
      paySel = null;
      restructure(() => { cur.removed.drawings.push(...L.flatMap(dwFiles)); cur.drawings = cur.drawings.filter(d => !L.includes(d)); }); // the files go when it is saved
    } else if (act === 'swap') {
      const to = in3d() ? 'Drawings' : '3D views', said = word(L.length);
      paySel = null;
      restructure(() => L.forEach(d => { if (d.is3d) delete d.is3d; else d.is3d = true; }));
      toast(`${said} moved to ${to}. Click Save to keep the change.`);
      return;
    } else {
      paySel.act = ''; paySel.arg = ''; paySel.date = todayISO;
      restructure(() => L.forEach(d => { d[act] = v; }));
      document.querySelector('[data-selact]')?.focus({ preventScroll: true });
    }
    toast(`${word(L.length)} ${act === 'del' ? 'deleted' : 'changed'}. Click Save to keep the change.`);
  }
  // BOQ items and purchases
  function applyItems(key) {
    const L = selOn(key), { act } = paySel, boq = key === 'boq', box = document.querySelector('[data-seldate], [data-selarg]'), v = box ? box.value : '';
    const word = n => `${n} ${boq ? 'item' : 'purchase'}${n === 1 ? '' : 's'}`, need = msg => { toast(msg); box.focus(); };
    if (!L.length || !act) return;
    if (SEL_DATED[act] && !isDate(v)) return need('Choose the date first.');
    if (SEL_LIST[act] && !v) return need(act === 'move' ? 'Choose the group first.' : 'Choose the vendor first.');
    if (act === 'done' && (v === '' || +v < 0 || +v > 100)) return need('Type a number from 0 to 100.');
    if (act === 'rate' && (!+v || +v <= -100 || +v > 1000)) return need('Type by how much to change the rates, for example 5, or -5 to lower them.');
    const place = act === 'move' ? nodeAt(v) : null, isGot = x => buyState(x).seg === 'got';
    const [skip, why] = act === 'move' ? [x => (place.items || []).includes(x), 'already in that group']
      : act === 'rate' ? [x => !(+x[3] > 0), 'without a rate']
      : act === 'ordered' ? [x => buyState(x).seg !== 'todo', 'already ordered or received']
      : act === 'got' ? [isGot, 'already received']
      : act === 'unordered' ? [x => buyState(x).seg !== 'way' || +x.gotQty > 0, 'not ordered yet, or already received']
      : act === 'ungot' ? [x => !isGot(x), 'not received yet'] : [() => false, ''];
    const go = L.filter(x => !skip(x)), left = L.length - go.length, rest = left ? ` ${left} left as ${left === 1 ? 'it was' : 'they were'} (${why}).` : '';
    if (!go.length) return toast(`Nothing changed.${rest}`);
    if (act === 'del') {
      const has = f => go.filter(f).length, rooms = new Set(cur.rooms.flatMap(m => m.lines.map(l => l.bid)).filter(Boolean));
      const a = boq ? has(x => +x[4] > 0) : has(x => x.ordered && !isGot(x)), b = boq ? has(x => rooms.has(x[5])) : has(isGot);
      const lost = [a && `${a} ${boq ? 'with work already done' : 'already ordered'}`, b && `${b} ${boq ? 'that came from the Rooms tab' : 'already received'}`].filter(Boolean).join(' and ');
      if (!confirm(`Delete ${word(go.length)} worth ${rupees(go.reduce((s, x) => s + (boq ? amt(x) : priceOf(x)), 0))}?${lost ? `\n\nThis includes ${lost}.` : ''}`)) return;
    }
    const gone = new Set(go), takeOut = n => { if (n.items) n.items = n.items.filter(x => !gone.has(x)); subsOf(n).forEach(takeOut); };
    const run = boq ? restructure : buyChange;
    run(() => {
      if (boq && (act === 'del' || act === 'move')) { cur.boqDraft.forEach(takeOut); if (place) { place.items = [...(place.items || []), ...go]; boqOpen.add(cur.boqDraft[+v.split('.')[0]]); } }
      else if (act === 'del') cur.purchases = cur.purchases.filter(x => !gone.has(x));
      else go.forEach(x => {
        if (act === 'done') { x[4] = +v; const live = byId(cur.boq, x[5]); if (live) live[4] = +v; } // goes to the client on Save, as when it is typed
        else if (act === 'rate') { const n = +x[3] * (1 + +v / 100); x[3] = Number.isInteger(+x[3]) && +x[3] >= 20 ? Math.round(n) : round2(n); } // whole rupees stay whole
        else if (act === 'ordered') { x.ordered = v; if (!x.due && +x.lead) x.due = addDays(v, Math.min(3650, Math.round(+x.lead))); }
        else if (act === 'got') { x.got = v; x.gotQty = +x.qty || 0; }
        else if (act === 'unordered') { x.ordered = null; x.due = null; }
        else if (act === 'ungot') { x.got = null; x.gotQty = 0; }
        else if (act === 'need') x.need = v;
        else if (act === 'eta') x.due = v;
        else if (act === 'vendor') { const n = vens.get(v); x.vendor = n.name; x.phone = n.phone || ''; venTyping.delete(x); }
      });
      if (act === 'del') paySel = null; else { paySel.act = ''; paySel.arg = ''; paySel.date = todayISO; }
    });
    document.querySelector('[data-selact]')?.focus({ preventScroll: true });
    toast(`${word(go.length)} ${act === 'del' ? 'deleted' : act === 'move' ? 'moved' : 'changed'}.${rest} Click Save to keep the change${boq && act !== 'done' ? '; the client sees it after you send the revision' : ''}.`);
  }
  function applySel(key) {
    if (key === 'drawings') return applyDrawings();
    if (key === 'boq' || key === 'buys') return applyItems(key);
    const L = selOn(key), ven = key === 'vendorPays', { act } = paySel, date = SEL_DATED[act] ? document.querySelector('[data-seldate]').value : '';
    const word = n => `${n} ${ven ? 'vendor payment' : SCHED[key].word}${n === 1 ? '' : 's'}`;
    if (!L.length || !act) return;
    if (SEL_DATED[act] && !isDate(date)) { toast('Choose the date first.'); document.querySelector('[data-seldate]').focus(); return; }
    const full = p => (ven ? !!p.paid : window.portalPay(p, payRow(key, p).total).full), parts = p => !ven && (p.recs || []).length > 0;
    // the ones it can't be done to, and why
    const [skip, why] = act === 'paid' ? [full, `already ${ven ? 'paid' : 'received'}`]
      : act === 'unpaid' ? [parts, 'received in parts: delete those receipts one by one']
      : !ven && (act === 'del' || /gst$|^bill:/.test(act)) ? [p => !!p.bill, 'with an invoice raised: cancel the invoice first'] : [() => false, ''];
    const go = L.filter(p => !skip(p)), left = L.length - go.length, rest = left ? ` ${left} left as ${left === 1 ? 'it was' : 'they were'} (${why}).` : '';
    if (!go.length) { toast(`Nothing changed.${rest}`); return; }
    if (act === 'del') {
      const has = f => go.filter(f).length, money = has(p => p.paid || (!ven && window.portalPay(p, payRow(key, p).total).got > 0)), files = has(p => p.inv && p.inv.file), notes = ven ? has(p => (p.note || '').trim()) : 0;
      const lost = [money && (ven ? `${money} already paid` : `${money} with a payment received`), files && `${files} with an invoice file attached`, notes && `${notes} with a comment`].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
      if (!confirm(`Delete ${word(go.length)}?${lost ? `\n\nThis includes ${lost}.` : ''}${rest ? `\n\n${rest.trim()}` : ''}`)) return;
      paySel = null;
    }
    restructure(() => {
      if (act === 'del') { cur[key] = cur[key].filter(p => !go.includes(p)); return; }
      go.forEach(p => {
        if (act === 'paid') { if (ven) p.paid = date; else markReceived(key, p, date); }
        else if (act === 'unpaid') p.paid = null;
        else if (act === 'due') p.due = date;
        else if (act === 'gst') delete p.noGst;
        else if (act === 'nogst') p.noGst = true;
        else if (act === 'show' || act === 'hide') p.show = act === 'show';
        else if (act.startsWith('mode:')) p.mode = act.slice(5);
        else if (act.startsWith('bill:')) p.billTo = +act.slice(5) ? BILL_NAMES[+act.slice(5)] : '';
      });
      paySel.act = ''; paySel.date = todayISO;
    });
    document.querySelector('[data-selact]')?.focus();
    toast(`${word(go.length)} ${act === 'del' ? 'deleted' : 'changed'}.${rest} Click Save to keep the change.`);
  }
  // the instalment table shared by the contract and the design fee
  function schedTable(key) {
    const list = cur[key], last = list.length - 1, base = SCHED[key].base(), gp = SCHED[key].gstPct(), word = SCHED[key].word;
    const before = last >= 0 ? list[last].pct : null;
    fixLast(key);
    if (last >= 0 && Math.abs((+before || 0) - list[last].pct) > 1e-9) setDirty(true);
    const sum = list.reduce((s, p) => s + (+p.pct || 0), 0), rows = list.map(p => payRow(key, p)), S = k => rows.reduce((s, r) => s + r[k], 0);
    const am = byAmount(key), bills = key === 'designPays', sel = paySel && paySel.key === key && list.length > 1;
    list.forEach(p => { if (p.recs && p.recs.length > 1) p.recs.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')); });
    const pay = list.map((p, i) => window.portalPay(p, rows[i].total)), P = k => pay.reduce((s, x) => s + x[k], 0);
    const lock = ' readonly tabindex="-1" title="The last one is what is left of the total"', pctLock = ' readonly tabindex="-1" title="Worked out from the amounts"';
    return `
      <p class="ad-warn" id="${key}-warn"${pctOk(sum) || !list.length || am ? ' hidden' : ''}><i class="fa-solid fa-circle-exclamation"></i><span>The shares add up to <b data-calc="${key}-pct">${pct2(sum)}%</b>; they should add up to 100%.</span></p>
      ${list.length ? `<div class="ad-form ad-fee ad-got"><div class="pt-field"><span>Received so far</span><b class="ad-fee-total" data-calc="${key}-gotSum">${rupees(P('got'))}</b></div><div class="pt-field"><span>Balance receivable</span><b class="ad-fee-total" data-calc="${key}-leftSum">${rupees(P('left'))}</b></div></div>
      ${selBar(key)}
      <div class="ad-table-wrap"><table class="ad-table ad-pay ad-sch${bills ? ' ad-df' : ''}">
        <thead><tr><th>${key === 'payments' ? 'Milestone' : 'Stage'}</th><th class="n">Share %</th><th class="n">Amount (₹)</th><th class="n">GST${gp ? ` ${gp}%` : ''}</th><th class="n">Total</th><th>Due date</th><th>Received on</th>${bills ? '<th>Billed to</th>' : ''}<th>Invoice</th><th></th></tr></thead>
        <tbody>${list.map((p, i) => { const k = `${key}:${i}`; return `
          <tr>
            <td class="wide" data-l="${key === 'payments' ? 'Milestone' : 'Stage'} ${i + 1}">${sel ? `<div class="ad-selcell"><input type="checkbox" class="ad-tick" data-paysel="${k}"${paySel.on.has(p) ? ' checked' : ''} aria-label="Select ${esc(p.milestone || `this ${word}`)}">` : ''}<input class="w-name" data-py="${k}:milestone" value="${esc(p.milestone)}" aria-label="${word}">${sel ? '</div>' : ''}</td>
            <td data-l="Share %"><input type="number" inputmode="decimal" min="0" max="100" step="any" class="w-pct" data-py="${k}:pct" value="${pct2(p.pct)}" aria-label="Share percent"${am ? pctLock : i === last ? lock : ''}></td>
            <td data-l="Amount (₹)"><input type="number" inputmode="numeric" min="0" step="1" class="w-num" data-py="${k}:amt" value="${Math.round(rows[i].base)}" aria-label="Amount before GST, in rupees"${am ? '' : i === last ? lock : base ? '' : ` disabled title="${key === 'payments' ? 'Fill in the BOQ first' : 'Type the design fee first'}"`}></td>
            <td class="calc" data-l="GST${gp ? ` ${gp}%` : ''}"><label class="ad-gst-tick" title="Charge GST on this ${word}"><input type="checkbox" data-py="${k}:gst"${p.noGst ? '' : ' checked'} aria-label="GST on ${esc(p.milestone || `this ${word}`)}"><span data-calc="${key}-g${i}">${rupees(rows[i].gst)}</span></label></td>
            <td class="calc" data-l="Total"><b data-calc="${key}-t${i}">${rupees(rows[i].total)}</b></td>
            <td data-l="Due date"><input type="date" data-py="${k}:due" value="${esc(p.due || '')}" aria-label="Due date"></td>
            <td data-l="${pay[i].rows.length ? 'Received' : 'Received on'}">${pay[i].rows.length ? `<div data-calc="got-${key}-${i}">${gotCell(pay[i])}</div>` : `<input type="date" data-py="${k}:paid" value="${esc(p.paid || '')}" aria-label="Date received"><button class="ad-part" data-addrec="${k}" type="button"${p.paid ? ' hidden' : ''}>+ Part payment</button>`}</td>${bills ? `
            <td class="wide" data-l="Billed to"><select class="w-bill" data-py="${k}:billTo" aria-label="Billed to, for ${esc(p.milestone || `this ${word}`)}">${BILL_NAMES.map((n, j) => `<option value="${j ? n : ''}"${(p.billTo || '') === (j ? n : '') ? ' selected' : ''}>${n}</option>`).join('')}</select></td>` : ''}
            <td class="ad-center" data-l="Invoice">${invCell(key, i, p)}</td>
            <td class="btns"><div class="ad-row-btns">
              <button class="ad-btn ghost small" data-paidtoday="${k}" type="button" title="${pay[i].rows.length ? 'The balance' : 'The whole amount'} was received today"${pay[i].full ? ' hidden' : ''}>Received today</button>
              ${am ? moveBtns(`data-pmove="${k}`, i, list.length, word) : i < last ? moveBtns(`data-pmove="${k}`, i, last, word) : ''}
              <button class="ad-icon del" data-delpay="${k}" type="button" aria-label="Delete ${word}"><i class="fa-solid fa-trash"></i></button>
            </div></td>
          </tr>${pay[i].rows.length ? `
          <tr class="ad-recs"><td class="wide" colspan="${bills ? 10 : 9}">${pay[i].rows.map((r, j) => `
            <div class="ad-rec"><span class="ad-rec-n">Receipt ${j + 1}</span>
              <input type="date" data-rc="${k}:${j}:date" value="${esc(r.date || '')}" aria-label="Receipt ${j + 1}, date">
              <input type="number" inputmode="numeric" min="0" step="any" data-rc="${k}:${j}:amt" value="${r.amt || ''}" placeholder="Amount (₹)" aria-label="Receipt ${j + 1}, amount received in rupees, with GST">
              <span class="ad-rec-bal" data-calc="rc-${key}-${i}-${j}">${balText(r)}</span>
              <button class="ad-icon del" data-delrec="${k}:${j}" type="button" aria-label="Delete receipt ${j + 1}"><i class="fa-solid fa-trash"></i></button></div>`).join('')}
            <button class="ad-btn ghost small ad-add" data-addrec="${k}" type="button"><i class="fa-solid fa-plus"></i> Add receipt</button></td></tr>` : ''}`; }).join('')}
        </tbody>
        <tfoot><tr class="ad-foot"><td>Total</td><td class="calc" data-l="Share" data-calc="${key}-sumPct">${pct2(sum)}%</td><td class="calc" data-l="Before GST" data-calc="${key}-sumAmt">${rupees(S('base'))}</td><td class="calc" data-l="GST" data-calc="${key}-sumGst">${rupees(S('gst'))}</td><td class="calc" data-l="With GST"><b data-calc="${key}-sumTot">${rupees(S('total'))}</b></td><td colspan="${bills ? 5 : 4}"></td></tr></tfoot></table></div>` : `<p class="pt-empty">No ${word}s yet.</p>`}`;
  }
  const DESIGN_TEMPLATE = [['Advance on signing', 20], ['Concept design approved', 25], ['Working drawings issued', 35], ['Site visits & handover', 20]];
  // an invoice attached to a payment row: kept in the drawings store under the project's folder, as p.inv {file, fname, size, mime}
  // a stage of the contract or design fee can also have an invoice raised here (p.bill)
  const billCell = (key, i, p) => {
    if (key === 'vendorPays') return '';
    if (!p.bill) return `<button class="ad-part" data-bill="${key}:${i}" type="button" title="Raise an invoice for this ${SCHED[key].word}">+ Invoice</button>`;
    const off = Math.abs(window.UASReport.billSums(p.bill).total - payRow(key, p).total) >= 1;
    return `<div class="ad-inv"><button class="ad-part" data-billopen="${key}:${i}" type="button" title="Open the invoice PDF">No. ${esc(p.bill.no)}</button><button class="ad-icon del" data-billoff="${key}:${i}" type="button" title="Cancel this invoice" aria-label="Cancel invoice ${esc(p.bill.no)}"><i class="fa-solid fa-xmark"></i></button></div>${off ? '<small class="ad-bill-off" title="This stage’s amount isn’t the same as on the invoice">Amount changed</small>' : ''}`;
  };
  const invCell = (key, i, p) => fileCell(key, i, p) + billCell(key, i, p);
  const fileCell = (key, i, p) => p.inv && p.inv.file
    ? `<div class="ad-inv"><button class="ad-icon" data-invopen="${key}:${i}" type="button" title="Download ${esc(p.inv.fname || 'invoice')}" aria-label="Download invoice ${esc(p.inv.fname || '')}"><i class="fa-solid fa-file-invoice"></i></button><button class="ad-icon del" data-invdel="${key}:${i}" type="button" title="Remove invoice" aria-label="Remove invoice"><i class="fa-solid fa-xmark"></i></button></div>`
    : `<label class="ad-icon ad-file ad-inv-up" title="Attach invoice (PDF or photo)"><i class="fa-solid fa-paperclip"></i><input type="file" data-invup="${key}:${i}" accept=".pdf,image/*" aria-label="Attach invoice"></label>`;
  const invFiles = p => ['payments', 'designPays', 'vendorPays'].flatMap(k => (p[k] || []).map(x => x.inv && x.inv.file).filter(Boolean));
  /* ---------- Invoices raised here, one for each stage ---------- */
  // p.bill = the invoice as raised, frozen, so its PDF never changes: { id, no, date, name, gstin, pan, address, bank, gst (GST invoice or
  // not), to: { name, address, gstin, state }, pos (state code of the site), desc, sac, base, pct, remark }. The client sees it once saved.
  // studio-library/invoices.json (staff only): { firms: { key: { gstin, pan, address, bank } }, list: [{ id, firm, fy, seq, pid, key, stage,
  // project, bill, cancelled }] }. Numbers run on for each firm and financial year; one that was cancelled isn't used again.
  const BILLS = 'invoices.json';
  const FIRMS = [
    { key: 'uas-mh', name: 'Urban Arch Studio', label: 'Urban Arch Studio (Maharashtra GST)', gst: true, state: '27', bill: '' },
    { key: 'uas-jh', name: 'Urban Arch Studio', label: 'Urban Arch Studio (Jharkhand GST)', gst: true, state: '20', bill: '' },
    { key: 'uc', name: 'Urban Creations', label: 'Urban Creations (GST)', gst: true, state: '27', bill: 'Urban Creations' },
    { key: 'ur', name: 'Utkarsh Raipat', label: 'Utkarsh Raipat (without GST)', gst: false, state: '', bill: 'Utkarsh Raipat' }
  ];
  const billBox = $('billDialog'), billForm = $('billForm'), bf = billForm.elements;
  let billReg = { firms: {}, list: [] }, billFor = null; // billFor: { key, p }
  const fyOf = d => { const y = +d.slice(0, 4); return +d.slice(5, 7) >= 4 ? y : y - 1; };
  // a GSTIN's last character is a check on the other 14, so a typing mistake is caught
  const gstinOk = g => {
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(g)) return false;
    const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const sum = [...g.slice(0, 14)].reduce((s, c, i) => { const x = C.indexOf(c) * (i % 2 ? 2 : 1); return s + Math.floor(x / 36) + x % 36; }, 0);
    return C[(36 - sum % 36) % 36] === g[14];
  };
  const readBills = async () => { const f = await DB.studioFile(BILLS), d = f.data || {}; billReg = { firms: d.firms || {}, list: d.list || [] }; return f.ver; };
  // changes the register on top of what is there now; fn may throw to stop
  async function writeBills(fn) {
    for (let tries = 0; ; tries++) {
      const ver = await readBills();
      fn(billReg);
      try { await DB.saveStudioFile(BILLS, billReg, ver); return; } catch (x) { if (!x.conflict || tries > 3) throw x; }
    }
  }
  const nextSeq = (firm, date) => Math.max(0, ...billReg.list.filter(b => b.firm === firm && b.fy === fyOf(date)).map(b => b.seq)) + 1;
  const billFirm = () => FIRMS.find(f => f.key === bf.firm.value);
  const upper = s => String(s || '').toUpperCase().replace(/\s/g, '');
  const billDefault = (key, type) => (key === 'payments'
    ? { architecture: ['Construction Work', ''], interior: ['Interior Work', '995429'] }
    : { architecture: ['Architectural Consultancy', '998322'], interior: ['Interior Design Consultancy', '998391'], landscape: ['Landscape Design Consultancy', ''], management: ['Project Management Consultancy', ''] })[type] || ['', ''];
  // the invoice as the form has it now
  function billNow() {
    const f = billFirm(), { key, p } = billFor, v = n => bf[n].value.trim();
    return {
      id: newId(), no: String(+bf.seq.value || ''), date: bf.date.value, name: f.name, gstin: f.gst ? upper(bf.fGstin.value) : '', pan: upper(bf.fPan.value), address: v('fAddress'), bank: v('fBank'), gst: f.gst,
      to: { name: v('toName'), address: v('toAddress'), gstin: upper(bf.toGstin.value), state: bf.toState.value }, pos: f.gst ? bf.pos.value : '',
      desc: v('desc'), sac: f.gst ? v('sac') : '', base: Math.round(payRow(key, p).base), pct: f.gst ? SCHED[key].gstPct() : 0, remark: v('remark')
    };
  }
  function drawBill() {
    const f = billFirm(), { key, p } = billFor, b = billNow(), s = window.UASReport.billSums(b), was = payRow(key, p).total;
    billForm.querySelectorAll('[data-gstonly]').forEach(e => { e.hidden = !f.gst; });
    $('billFirmSum').textContent = `Details of ${f.label.replace(/ \((GST|without GST)\)/, '')}`;
    $('billSum').innerHTML = `<div class="ad-sum"><span>Amount</span><b>${rupees(s.base)}</b></div>${s.taxes.map(t => `<div class="ad-sum"><span>${t.name} ${t.pct}%</span><b>${rupees(t.amt)}</b></div>`).join('')}
      <div class="ad-sum"><span>Invoice total</span><b>${rupees(s.total)}</b></div>
      ${Math.abs(s.total - was) >= 1 && !(f.gst && !b.pct) ? `<p class="ad-hint">${f.gst ? 'GST will be switched on for this stage' : 'This name bills without GST, so GST will be switched off for this stage'}: its total changes from ${rupees(was)} to ${rupees(s.total)}.</p>` : ''}
      ${key === 'payments' && window.portalBoq.payState(cur).state === 'tentative' ? '<p class="ad-hint">The client hasn’t approved the latest BOQ yet, so this amount can still change.</p>' : ''}`;
  }
  // another name chosen: its own details and next number
  function billFirmPicked() {
    const f = billFirm(), d = billReg.firms[f.key] || {};
    bf.fGstin.value = d.gstin || ''; bf.fPan.value = d.pan || ''; bf.fAddress.value = d.address || ''; bf.fBank.value = d.bank || '';
    bf.seq.value = nextSeq(f.key, bf.date.value || todayISO);
    $('billFirmPart').open = f.gst ? !d.gstin : !d.address;
    drawBill();
  }
  async function openBill(key, i) {
    const p = cur[key][i];
    if (!cur.savedLogin) { toast('Save the project first, then raise the invoice.'); return; }
    if (!(payRow(key, p).base > 0)) { toast(`This ${SCHED[key].word} has no amount yet.`); return; }
    if (!(await busy(readBills))) return;
    // an invoice in the register that no stage has: the project wasn't saved after it was raised
    const have = [...cur.payments, ...cur.designPays].map(x => x.bill && x.bill.id);
    const lost = billReg.list.find(b => b.pid === cur.id && b.key === key && b.stage === (p.milestone || '') && !b.cancelled && !have.includes(b.id));
    if (lost) {
      if (!confirm(`Invoice no. ${lost.bill.no} was already raised for this ${SCHED[key].word}, but the project wasn't saved after it. Put it back?`)) return;
      putBill(p, lost); await save(); return;
    }
    billFor = { key, p };
    const P = cur.project, B = P.billing || {}, opts = `<option value="">Choose</option>${Object.entries(window.UASReport.STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}`;
    const site = B.site || (/ranchi|jharkhand/i.test(P.location) ? '20' : /mumbai|thane|pune|maharashtra/i.test(P.location) ? '27' : '');
    bf.firm.innerHTML = FIRMS.map(f => `<option value="${f.key}">${f.label}</option>`).join('');
    bf.pos.innerHTML = opts; bf.toState.innerHTML = opts;
    bf.firm.value = p.billTo ? FIRMS.find(f => f.bill === p.billTo).key : site === '20' ? 'uas-jh' : 'uas-mh';
    bf.date.value = todayISO; [bf.desc.value, bf.sac.value] = billDefault(key, P.type);
    bf.pos.value = site; bf.remark.value = p.milestone || '';
    bf.toName.value = B.name || P.client || ''; bf.toAddress.value = B.address || ''; bf.toGstin.value = B.gstin || ''; bf.toState.value = B.state || site;
    $('billToPart').open = !B.address; $('billMsg').hidden = true;
    billFirmPicked(); billBox.showModal();
  }
  // what is wrong with the form, and the box to go to
  function billFault(b) {
    const f = billFirm(), yes = (name, msg) => ({ name, msg });
    if (!Number.isInteger(+bf.seq.value) || +bf.seq.value < 1) return yes('seq', 'Type the invoice number.');
    if (!b.date) return yes('date', 'Choose the invoice date.');
    if (!b.desc) return yes('desc', 'Type what the work is.');
    if (f.gst && !b.pct) return yes('firm', `A GST invoice needs the GST rate. Close this and fill in “${billFor.key === 'payments' ? 'GST on contract' : 'GST on design fee'} (%)” first.`);
    if (f.gst && !/^\d{4,8}$/.test(b.sac)) return yes('sac', 'Type the HSN/SAC code (4 to 8 digits). Your accountant can confirm it.');
    if (f.gst && !b.pos) return yes('pos', 'Choose the state where the site is.');
    if (!b.to.name) return yes('toName', 'Type the client’s name.');
    if (f.gst && !b.to.address) return yes('toAddress', 'Type the client’s address.');
    if (b.to.gstin && !gstinOk(b.to.gstin)) return yes('toGstin', 'The client’s GSTIN has a typing mistake.');
    if (f.gst && !b.to.state) return yes('toState', 'Choose the client’s state.');
    if (b.to.gstin && b.to.state && b.to.gstin.slice(0, 2) !== b.to.state) return yes('toState', 'The client’s state doesn’t match their GSTIN.');
    if (f.gst && !gstinOk(b.gstin)) return yes('fGstin', b.gstin ? 'Your GSTIN has a typing mistake.' : 'Type your GSTIN.');
    if (f.gst && b.gstin.slice(0, 2) !== f.state) return yes('fGstin', `This GSTIN isn’t from ${window.UASReport.STATES[f.state]}.`);
    if (!b.address) return yes('fAddress', 'Type your address.');
    return null;
  }
  function billChecked() {
    const b = billNow(), x = billFault(b), m = $('billMsg');
    m.hidden = !x;
    if (!x) return b;
    m.textContent = x.msg;
    const box = bf[x.name], part = box.closest('details'); if (part) part.open = true;
    box.focus();
    return null;
  }
  // puts a raised invoice on its stage; the stage's name and GST follow it
  function putBill(p, e) {
    const f = FIRMS.find(x => x.key === e.firm);
    p.bill = e.bill;
    if (f.bill) p.billTo = f.bill; else delete p.billTo;
    if (f.gst) delete p.noGst; else p.noGst = true;
    cur.project.billing = { ...e.bill.to, site: e.bill.pos || (cur.project.billing || {}).site || '' };
    setDirty(true); renderEditor();
  }
  billForm.addEventListener('submit', async e => {
    e.preventDefault();
    const bill = billChecked();
    if (!bill) return;
    const f = billFirm(), { key, p } = billFor, fy = fyOf(bill.date), seq = +bill.no;
    const entry = { id: bill.id, firm: f.key, fy, seq, pid: cur.id, key, stage: p.milestone || '', project: cur.project.title || '', bill };
    let clash = false;
    const ok = await busy(() => writeBills(r => {
      clash = r.list.some(b => b.firm === f.key && b.fy === fy && b.seq === seq);
      if (clash) throw new Error(`Invoice no. ${seq} is already used in this name. The next free one is ${nextSeq(f.key, bill.date)}.`);
      r.firms[f.key] = { gstin: bill.gstin, pan: bill.pan, address: bill.address, bank: bill.bank };
      r.list.push(entry);
    }));
    if (!ok) { if (clash) bf.seq.value = nextSeq(f.key, bill.date); $('billMsg').textContent = $('toast').textContent; $('billMsg').hidden = false; return; }
    billBox.close();
    putBill(p, entry);
    if (await save()) toast(`Invoice no. ${bill.no} is raised. Press its number to open the PDF. The client can open it too.`);
    else toast(`Invoice no. ${bill.no} is raised, but the project isn't saved yet (${$('toast').textContent.replace(/\.$/, '')}). Press Save again.`);
  });
  $('billPreview').addEventListener('click', () => { const b = billChecked(); if (b && !window.UASReport.invoice(b, true)) toast('The PDF tab was blocked. Allow pop-ups for this site and try again.'); });
  bf.firm.addEventListener('change', billFirmPicked);
  bf.date.addEventListener('change', () => { if (bf.date.value) bf.seq.value = nextSeq(billFirm().key, bf.date.value); });
  billForm.addEventListener('input', e => { if (e.target !== bf.firm) drawBill(); });
  $('billClose').addEventListener('click', () => billBox.close());
  async function cancelBill(key, i) {
    const p = cur[key][i], id = p.bill.id;
    if (!confirm(`Cancel invoice no. ${p.bill.no}?\n\nThe client won't see it any more, and its number won't be used again. If it is already in a GST return, ask your accountant first: it may need a credit note.`)) return;
    if (!(await busy(() => writeBills(r => { const b = r.list.find(x => x.id === id); if (b) b.cancelled = todayISO; })))) return;
    delete p.bill; setDirty(true); renderEditor();
    if (await save()) toast('Invoice cancelled. You can raise a new one for this stage.');
  }

  const vendorRow = v => { const base = Math.max(0, +v.amount || 0), g = base * Math.max(0, +v.gst || 0) / 100; return { base, gst: g, total: base + g }; };
  // the vendor payments added up for each vendor (names matched ignoring case and spaces): paid (by cash, online, or not set), still to pay, total
  function vendorTotals() {
    const by = new Map();
    cur.vendorPays.forEach(v => {
      const name = String(v.vendor || '').trim().replace(/\s+/g, ' '), k = name.toLowerCase() || '—', t = vendorRow(v).total;
      const g = by.get(k) || by.set(k, { name: name || 'No vendor name', n: 0, paid: 0, cash: 0, online: 0, unset: 0, due: 0 }).get(k);
      g.n++; if (v.paid) { g.paid += t; g[v.mode === 'cash' || v.mode === 'online' ? v.mode : 'unset'] += t; } else g.due += t;
    });
    if (by.size < 1) return '';
    const L = [...by.values()].sort((a, b) => (b.paid + b.due) - (a.paid + a.due)), sum = k => L.reduce((s, g) => s + g[k], 0);
    const cols = [['paid', 'Paid'], ['cash', 'Paid by cash'], ['online', 'Paid online'], ...(sum('unset') ? [['unset', 'Paid, mode not set']] : []), ['due', 'Still to pay']];
    const cells = f => cols.map(([k, t]) => `<td class="n" data-l="${t}">${rupees(f(k))}</td>`).join('');
    return `<h3>Totals by vendor</h3>
      <p class="ad-hint">A payment counts as paid once it has a “Paid on” date.</p>
      <div class="ad-table-wrap"><table class="ad-table ad-pay">
        <thead><tr><th>Vendor</th><th class="n">Payments</th>${cols.map(([, t]) => `<th class="n">${t}</th>`).join('')}<th class="n">Total</th></tr></thead>
        <tbody>${L.map(g => `<tr><td>${esc(g.name)}</td><td class="n" data-l="Payments">${g.n}</td>${cells(k => g[k])}<td class="n" data-l="Total"><b>${rupees(g.paid + g.due)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr class="ad-foot"><td>All vendors</td><td class="n" data-l="Payments">${cur.vendorPays.length}</td>${cells(sum)}<td class="n" data-l="Total"><b>${rupees(sum('paid') + sum('due'))}</b></td></tr></tfoot>
      </table></div>`;
  }
  function showVendorSums() {
    const byV = $('vpByVendor'); if (byV) byV.innerHTML = vendorTotals();
    const rows = cur.vendorPays.map(vendorRow), S = (k, f = () => true) => rows.reduce((s, r, i) => s + (f(cur.vendorPays[i]) ? r[k] : 0), 0);
    rows.forEach((r, i) => { put(`vp-g${i}`, rupees(r.gst)); put(`vp-t${i}`, rupees(r.total)); });
    put('vp-sumAmt', rupees(S('base'))); put('vp-sumGst', rupees(S('gst'))); put('vp-sumTot', rupees(S('total')));
    put('vp-client', rupees(S('total', v => v.show)));
  }
  // tentative or final: the contract schedule follows the studio's latest BOQ until the client approves it (portalBoq.payState)
  function schedBanner(t) {
    const st = window.portalBoq.payState(cur), unsent = !boqSame(cur.boqDraft, cur.boq);
    if (st.state === 'tentative') return `<div class="ad-ap unapproved"><p><i class="fa-solid fa-hourglass-half"></i> <b>Tentative schedule.</b> The amounts follow your latest BOQ (${rupees(t.payContract)} before GST)${unsent ? ', including changes not sent to the client yet' : ''}. Once you Save, the client sees this schedule marked as tentative. It becomes final by itself when the client approves the BOQ${unsent ? ', so send the revision from the BOQ tab when it is ready' : ''}.</p></div>`;
    if (st.state === 'final') return `<div class="ad-ap approved"><p><i class="fa-solid fa-circle-check"></i> <b>Final schedule,</b> as per the BOQ the client approved on ${esc(apWhen(st.at))} (version ${esc(st.version)}).${unsent ? ' Your BOQ changes not sent yet don’t change it. Once you send them, the schedule follows the new BOQ and is tentative again until the client approves.' : ''}</p></div>`;
    return unsent ? `<p class="ad-hint ad-warn"><i class="fa-solid fa-circle-info"></i> The BOQ tab has changes not sent to the client yet. The payments follow the BOQ the client sees (${rupees(t.payContract)}) until you send the revision.</p>` : '';
  }
  function tabPayments() {
    const t = totals(cur);
    const X = partsOn(), SEGS = [['contract', X.boq ? 'Contract (BOQ)' : 'Contract'], ['design', 'Design fee'], ...(X.vendors ? [['vendors', 'Payments to vendors']] : [])];
    if (paySeg === 'vendors' && !X.vendors) paySeg = 'design';
    let body = '';
    if (paySeg === 'contract') body = `
      ${schedBanner(t)}
      <p class="ad-hint">${t.payContract > 0
        ? `Each instalment is a share of the contract value from the BOQ (${rupees(t.payContract)}${t.gstPct ? `, plus ${t.gstPct}% GST = ${rupees(t.payContract * (1 + t.gstPct / 100))}` : ''}). Type either the share or the amount before GST. The last instalment can't be typed: it is always what is left, so the total tallies.`
        : `This project has no BOQ yet, so type each instalment's amount before GST, the last one too. The contract value is their total, and the shares are worked out for you. Once a BOQ is added, the instalments become the same shares of the BOQ value.`} Untick GST on an instalment that is paid without GST. Enter the date when a payment is received; if it comes in parts, press “Part payment” and add each amount (with GST) as it comes, and the balance is worked out after each one. Attach its invoice with the clip (PDF or photo); the client can open it once you Save. Or press “+ Invoice” to raise one here.</p>
      <div class="ad-form ad-fee">
        <label class="pt-field"><span>GST on contract (%)</span><input type="number" min="0" max="100" step="any" data-gst value="${t.gstPct || ''}" placeholder="e.g. 18"></label>
        <p class="ad-hint">The same GST as on the BOQ tab: changing it here changes it there too.</p>
      </div>
      ${schedTable('payments')}
      <div class="ad-btn-row">
        <button class="ad-btn ghost small ad-add" data-addpay="payments" type="button"><i class="fa-solid fa-plus"></i> Add instalment</button>
        ${!TYPES[cur.project.type] ? (cur.payments.length ? '' : '<span class="ad-hint">Choose the project type in Details to start from its usual payment schedule.</span>')
          : sameAsUsual(cur.payments, cur.project.type) ? ''
          : `<button class="ad-btn ghost small ad-add" id="payTemplate" type="button"><i class="fa-solid fa-list"></i> ${cur.payments.length ? 'Replace with' : 'Start from'} the usual ${TYPES[cur.project.type].label.toLowerCase()} schedule</button>`}
      </div>`;
    else if (paySeg === 'design') {
      const fee = SCHED.designPays.base(), dg = SCHED.designPays.gstPct();
      body = `
      <p class="ad-hint">The design fee is separate from the BOQ. ${cur.project.type === 'architecture' ? 'Type the area and the agreed rate per sq ft, and the fee is worked out; or leave them empty and type the fee before GST. Then split' : 'Type the fee before GST, then split'} it into stages by share or amount, as with the contract. The client sees it in its own section. If a stage is paid in parts, press “Part payment” and add each amount (with GST) as it comes; the balance is worked out after each one, and the client sees it too. “Billed to” is the name you bill that stage in; press “+ Invoice” to raise the invoice in that name, with GST for Urban Arch Studio and Urban Creations and without it for Utkarsh Raipat. The client can open the invoice. Leave the fee empty if this project has no separate design fee.</p>
      <div class="ad-form ad-fee">
${cur.project.type === 'architecture' ? `
        <label class="pt-field"><span>Area of the project (sq ft)</span><input type="number" inputmode="decimal" min="0" step="any" data-df="designArea" value="${cur.project.designArea || ''}" placeholder="e.g. 5000"></label>
        <label class="pt-field"><span>Agreed rate (₹ per sq ft)</span><input type="number" inputmode="decimal" min="0" step="any" data-df="designRate" value="${cur.project.designRate || ''}" placeholder="e.g. 60"></label>` : ''}
        <label class="pt-field"><span>Design fee before GST (₹)</span><input type="number" min="0" step="1" data-df="designFee" value="${fee || ''}" placeholder="e.g. 300000"${feeByArea() ? ' readonly title="Area × agreed rate"' : ''}></label>
        <label class="pt-field"><span>GST on design fee (%)</span><input type="number" min="0" max="100" step="any" data-df="designGst" value="${dg || ''}" placeholder="e.g. 18"><small class="ad-gst-odd" id="dgOdd"${dg && dg !== 18 ? '' : ' hidden'}>Usually 18%. Please check.</small></label>
        <div class="pt-field"><span>Total with GST</span><b class="ad-fee-total" data-calc="df-total">${rupees(fee * (1 + dg / 100))}</b></div>
      </div>
      ${schedTable('designPays')}
      <div class="ad-btn-row">
        <button class="ad-btn ghost small ad-add" data-addpay="designPays" type="button"><i class="fa-solid fa-plus"></i> Add stage</button>
        ${cur.designPays.length ? '' : '<button class="ad-btn ghost small ad-add" id="designTemplate" type="button"><i class="fa-solid fa-list"></i> Start from the usual stages</button>'}
      </div>`;
    }
    else {
      const rows = cur.vendorPays.map(vendorRow), S = (k, f = () => true) => rows.reduce((s, r, i) => s + (f(cur.vendorPays[i]) ? r[k] : 0), 0);
      const sel = paySel && paySel.key === 'vendorPays' && rows.length > 1;
      body = `
      <p class="ad-hint">Payments to vendors and contractors, such as a kitchen or furniture supplier. The newest is on top, by the day paid, or the due date until then; ones without a date come first. The due date is optional: for a payment already made, “Paid on” alone is enough. Tick “Client sees” for the ones the client pays or should know about; the others stay on this page for the studio only. Attach a vendor's invoice with the clip; the client sees it only on payments they can see. “Paid by” (cash or online) and comments (the speech bubble on each payment) are for the studio only; the client never sees them.</p>
      <div class="ad-btn-row"><button class="ad-btn ghost small ad-add" data-addvendor type="button"><i class="fa-solid fa-plus"></i> Add vendor payment</button></div>
      ${selBar('vendorPays')}
      ${cur.vendorPays.length ? `<div class="ad-table-wrap"><table class="ad-table ad-pay ad-vp">
        <thead><tr><th>Vendor</th><th>Work</th><th class="n">Amount (₹)</th><th class="n">GST %</th><th class="n">GST</th><th class="n">Total</th><th>Due date</th><th>Paid on</th><th>Paid by</th><th>Invoice</th><th>Client sees</th><th></th></tr></thead>
        <tbody>${vpOrder().map(i => [cur.vendorPays[i], i]).map(([v, i]) => `
          <tr data-vprow="${i}">
            <td class="wide" data-l="Vendor">${sel ? `<div class="ad-selcell"><input type="checkbox" class="ad-tick" data-paysel="vendorPays:${i}"${paySel.on.has(v) ? ' checked' : ''} aria-label="Select ${esc(v.vendor || 'this vendor payment')}">` : ''}<input class="w-cat" data-vp="${i}:vendor" value="${esc(v.vendor || '')}" aria-label="Vendor" placeholder="Vendor name">${sel ? '</div>' : ''}</td>
            <td class="wide" data-l="Work"><input class="w-cat" data-vp="${i}:work" value="${esc(v.work || '')}" aria-label="Work" placeholder="e.g. Modular kitchen"></td>
            <td data-l="Amount (₹)"><input type="number" inputmode="numeric" min="0" step="1" class="w-num" data-vp="${i}:amount" value="${+v.amount || ''}" aria-label="Amount before GST"></td>
            <td data-l="GST %"><input type="number" inputmode="decimal" min="0" max="100" step="any" class="w-pct" data-vp="${i}:gst" value="${+v.gst || ''}" aria-label="GST percent" placeholder="0"></td>
            <td class="calc" data-l="GST" data-calc="vp-g${i}">${rupees(rows[i].gst)}</td>
            <td class="calc" data-l="Total"><b data-calc="vp-t${i}">${rupees(rows[i].total)}</b></td>
            <td data-l="Due date"><input type="date" data-vp="${i}:due" value="${esc(v.due || '')}" aria-label="Due date"></td>
            <td data-l="Paid on"><input type="date" data-vp="${i}:paid" value="${esc(v.paid || '')}" aria-label="Paid on"></td>
            <td data-l="Paid by"><select class="w-mode" data-vp="${i}:mode" aria-label="Paid by, cash or online">${[['', 'Not set'], ['cash', 'Cash'], ['online', 'Online']].map(([k, t]) => `<option value="${k}"${(v.mode || '') === k ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
            <td class="ad-center" data-l="Invoice">${invCell('vendorPays', i, v)}</td>
            <td class="ad-center" data-l="Client sees"><input type="checkbox" class="ad-tick" data-vp="${i}:show"${v.show ? ' checked' : ''} aria-label="Client sees this payment"></td>
            <td class="btns"><div class="ad-row-btns"><button class="ad-icon ad-vp-cmt${(v.note || '').trim() ? ' has' : ''}" data-vnote="${i}" type="button" aria-expanded="${vpNoteOpen(v)}" aria-label="Comment on this payment" title="${vpNoteOpen(v) ? 'Hide the comment' : 'Write a comment'}"><i class="fa-${(v.note || '').trim() ? 'solid' : 'regular'} fa-comment"></i></button><button class="ad-icon del" data-delvendor="${i}" type="button" aria-label="Delete vendor payment"><i class="fa-solid fa-trash"></i></button></div></td>
          </tr>${vpNoteOpen(v) ? `
          <tr class="ad-vp-note"><td class="wide" colspan="12" data-l="Comment (studio only)"><textarea rows="2" data-vp="${i}:note" aria-label="Comment on this payment, studio only" placeholder="Write a comment. Only the studio sees it.">${esc(v.note || '')}</textarea></td></tr>` : ''}`).join('')}
        </tbody>
        <tfoot><tr class="ad-foot"><td colspan="2">Total</td><td class="calc" data-l="Before GST" data-calc="vp-sumAmt">${rupees(S('base'))}</td><td></td><td class="calc" data-l="GST" data-calc="vp-sumGst">${rupees(S('gst'))}</td><td class="calc" data-l="With GST"><b data-calc="vp-sumTot">${rupees(S('total'))}</b></td><td colspan="6" class="ad-muted">Client sees <b data-calc="vp-client">${rupees(S('total', v => v.show))}</b></td></tr></tfoot></table></div>` : '<p class="pt-empty">No vendor payments yet. Add them only if this project needs them.</p>'}
      <div id="vpByVendor">${vendorTotals()}</div>`;
    }
    $('edPanel').innerHTML = `
      <h2>Payments</h2>
      <div class="ad-seg" role="tablist" aria-label="Payment type">${SEGS.map(([k, label]) => `<button type="button" role="tab" data-payseg="${k}" aria-selected="${k === paySeg}">${label}</button>`).join('')}</div>
      ${body}`;
  }

  /* ---------- Material library and purchases (studio only) ---------- */
  // Buying prices never go in the project's own record, because a client's login can read that whole record. They are
  // files in the studio-library folder of private storage, which only staff can read (see DB.studioFile).
  // material: { id, name, cat, brand, code, size, unit, price, pack, per, gst, vendor, phone, lead, link, note, photo }
  // purchase: { id, name, room, vendor, phone, qty, unit, rate, ru (the unit the rate is per; empty: the quantity's), pack, per, pu, wo, wid, woNo, gst, need, lead, ordered, due, gotQty, got, note, mid, bid, bq }
  //   mid = the material it came from; bid = its BOQ item, and bq the BOQ quantity when it was brought in.
  //   Its state isn't stored: it follows from the dates and the quantity received.
  const MATS = 'materials.json', buyFile = id => `purchases/${id}.json`;
  const addDays = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const isDate = s => /^[12]\d{3}-\d\d-\d\d$/.test(s || ''); // false while a year is still being typed
  // quantity × rate, the quantity first turned into the unit the rate is per (ru), e.g. sheets into sq ft (portal-report.js)
  const lineAmt = x => window.UASReport.lineAmt(x);
  const priceOf = x => lineAmt(x) * (1 + (+x.gst || 0) / 100);
  // Sold by the piece, priced by area (or the other way round): pack = what one piece is called (sheet, box…) and
  // per = how much one is, in pu (sq ft, rft, kg, litre…). A purchase keeps its quantity in its own unit; the other figure
  // is worked out. Older entries have no pu: they were sq ft, or the price unit when priced by measure.
  const sameU = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const packOf = x => String(x.pack || '').trim() || 'piece';
  const plural = w => (/(s|x|ch|sh)$/i.test(w) ? `${w}es` : `${w}s`);
  const byPack = x => +x.per > 0 && sameU(x.unit, packOf(x)); // the quantity counts pieces, not area
  const puOf = x => String(x.pu || '').trim() || (byPack(x) || !String(x.unit || '').trim() ? 'sq ft' : String(x.unit).trim());
  const rupees2 = n => '₹' + round2(n || 0).toLocaleString('en-IN');
  const qtyText = x => {
    const q = +x.qty || 0, per = +x.per || 0;
    return `${num(q)} ${x.unit || ''}${!per || !q ? '' : byPack(x) ? ` (${num(q * per)} ${puOf(x)})` : ` (${num(q / per)} ${plural(packOf(x))})`}`;
  };
  // "600 × 1200 mm", "8 x 4 ft", "8' x 4'", "2440 x 1220 x 18": the area of one in sq ft, or 0. No unit: mm if large, else feet.
  const sizeArea = s => {
    const U = `((?:mm|cm|m|ft|feet|inch|in)\\b|['"])?`;
    const m = String(s || '').toLowerCase().replace(/,/g, '').match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}\\s*[x×*]\\s*(\\d+(?:\\.\\d+)?)\\s*${U}`));
    if (!m) return 0;
    const u = m[4] || m[2] || (Math.max(+m[1], +m[3]) >= 100 ? 'mm' : 'ft');
    const f = { mm: 1 / 304.8, cm: 1 / 30.48, m: 1 / 0.3048, ft: 1, feet: 1, "'": 1, in: 1 / 12, inch: 1 / 12, '"': 1 / 12 }[u];
    return round2(+m[1] * f * +m[3] * f);
  };
  const orderBy = x => (isDate(x.need) ? addDays(x.need, -Math.min(3650, Math.round(+x.lead || 0))) : '');
  const buyState = x => {
    const got = +x.gotQty || 0;
    if (x.got || (got > 0 && got >= (+x.qty || 0))) return { seg: 'got', k: 'good', i: 'fa-circle-check', t: 'Received' };
    if (x.ordered) {
      const by = isDate(x.due) ? x.due : isDate(x.need) ? x.need : '', some = got ? `${num(got)} of ${num(+x.qty || 0)} received` : '';
      if (by && by < todayISO) return { seg: 'way', k: 'bad', i: 'fa-triangle-exclamation', t: `Late, due ${fmtDate(by)}${some ? `, ${some}` : ''}` };
      return { seg: 'way', k: 'idle', i: 'fa-truck', t: `${some || 'Ordered'}${by ? `, due ${fmtDate(by)}` : ''}` };
    }
    const by = orderBy(x);
    if (!by) return { seg: 'todo', k: 'idle', i: 'fa-pen', t: 'To order' };
    return by < todayISO ? { seg: 'todo', k: 'bad', i: 'fa-triangle-exclamation', t: `Order was due ${fmtDate(by)}` }
      : { seg: 'todo', k: by <= addDays(todayISO, 7) ? 'warn' : 'idle', i: 'fa-calendar', t: `Order by ${fmtDate(by)}` };
  };
  const chipOf = s => `<span class="chip ${s.k}"><i class="fa-solid ${s.i}"></i>${esc(s.t)}</span>`;

  let mats = [], matsVer = null; // the library, and the version of its file it was read from
  async function loadMats() {
    const f = await DB.studioFile(MATS);
    mats = (f.data && f.data.items) || []; matsVer = f.ver;
    await DB.signLibrary(mats.map(m => m.photo).filter(Boolean));
  }

  /* ---------- Vendors already used: the Vendor list in the material library, purchases and work orders ---------- */
  // From the library, and from the purchases, work orders and vendor payments of every project. One entry per name,
  // however it was typed; a number in the library comes first, then the newest one found
  const VEN_NEW = '+new', VEN_HAS = ['phone', 'gstin', 'address'], venKey = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  let otherVens = [], libVens = [], vens = new Map();
  const venTyping = new WeakSet(); // purchases and work orders where a new vendor's name is being typed
  async function loadVens() {
    const read = (f, pick) => DB.studioFile(f).then(r => pick(r.data || {}) || []).catch(() => []); // one that can't be read is left out
    const [lib, ...got] = await Promise.all([read(MATS, d => d.items), ...data.projects.flatMap(p => [read(workFile(p.id), d => d.orders), read(buyFile(p.id), d => d.items)])]);
    libVens = lib; otherVens = got.flatMap(l => [...l].reverse());
    if (matBox.open) venList();
    // lists already on the screen, updated in place so nothing being typed is lost
    venBuild();
    document.querySelectorAll('[data-venpick]').forEach(el => { const was = el.value, x = venRow(el.dataset.venpick); el.innerHTML = venOpts(x && x.vendor); el.value = was; });
  }
  function venBuild() {
    vens = new Map();
    const add = (x, newer) => {
      const k = venKey(x.vendor), v = vens.get(k) || { name: String(x.vendor || '').trim().replace(/\s+/g, ' ') };
      if (!k) return;
      VEN_HAS.forEach(f => { const t = String(x[f] || '').trim(); if (t && (newer || !v[f])) v[f] = t; });
      vens.set(k, v);
    };
    (mats.length ? mats : libVens).forEach(m => add(m, true)); // the number entered last
    if (cur) [...((cur.works || {}).orders || []), ...(cur.purchases || []), ...(cur.vendorPays || [])].reverse().forEach(x => add(x));
    [...otherVens, ...data.projects.flatMap(p => p.vendorPays || [])].forEach(x => add(x));
  }
  const venOpts = own => `<option value="">No vendor yet</option>${[...vens].sort((a, b) => a[1].name.localeCompare(b[1].name, 'en', { numeric: true })).map(([k, v]) => `<option value="${esc(k)}">${esc(k === venKey(own) ? own : v.name)}</option>`).join('')}<option value="${VEN_NEW}">+ Add a new vendor…</option>`;
  // a purchase or work order: the list, and a box for the name when the vendor is new. kind = 'by' or 'wo', i = its place
  const venRow = at => { const [kind, i] = at.split(':'); return (kind === 'by' ? cur && cur.purchases : cur && cur.works && cur.works.orders || [])[+i]; };
  function venCell(kind, i, x) {
    const typing = venTyping.has(x) && !String(x.vendor || '').trim(), sel = typing ? VEN_NEW : venKey(x.vendor);
    return `<div class="ad-buy-f"><span>Vendor</span><select class="ad-in" data-venpick="${kind}:${i}" aria-label="Vendor">${venOpts(x.vendor).replace(`value="${esc(sel)}"`, '$& selected')}</select>
      ${typing ? `<input class="ad-in" data-${kind}="${i}:vendor" data-vennew value="" placeholder="New vendor’s name" aria-label="New vendor’s name" autocomplete="off">` : ''}</div>`;
  }
  // before a tab with these lists is drawn; the other projects' vendors are read once each time a project is opened
  const venReady = () => { venBuild(); if (!cur.vensAsked) { cur.vensAsked = true; loadVens(); } };
  $('edPanel').addEventListener('change', e => {
    const el = e.target, at = el.dataset.venpick;
    if (at) {
      const [kind, i] = at.split(':'), x = venRow(at), k = el.value, v = vens.get(k) || {};
      (kind === 'by' ? buyChange : workChange)(() => {
        x.vendor = v.name || '';
        (kind === 'by' ? ['phone'] : VEN_HAS).forEach(f => { x[f] = v[f] || ''; });
        if (k === VEN_NEW) venTyping.add(x); else venTyping.delete(x);
      });
      document.querySelector(k === VEN_NEW ? `[data-${kind}="${i}:vendor"]` : `[data-venpick="${at}"]`)?.focus();
    } else if ('vennew' in el.dataset) {
      // a "new" vendor who is already on the list: take the name and details from there. Nothing is redrawn, so a click that ended the typing still counts
      const kind = el.dataset.by ? 'by' : 'wo', i = el.dataset[kind].split(':')[0], x = venRow(`${kind}:${i}`), v = vens.get(venKey(x.vendor));
      if (!v) return;
      x.vendor = el.value = v.name;
      (kind === 'by' ? ['phone'] : VEN_HAS).forEach(f => {
        if (String(x[f] || '').trim() || !v[f]) return;
        x[f] = v[f]; const box = document.querySelector(`[data-${kind}="${i}:${f}"]`); if (box) box.value = v[f];
      });
      toast(`${v.name} is already on the list, so its details are filled in.`);
    }
  });

  /* the Purchases tab */
  let buyOpen = new Set(), buySeg = 'all';
  const BUY_SEGS = [['all', 'All'], ['todo', 'To order'], ['way', 'On the way'], ['got', 'Received']];
  async function loadBuys() {
    const p = cur;
    if (p.buyLoad === 'loading') return;
    p.buyLoad = 'loading';
    try { const f = await DB.studioFile(buyFile(p.id)); p.purchases = (f.data && f.data.items) || []; p.buyVer = f.ver; p.buyLoad = 'ready'; }
    catch (x) { console.warn(x); p.buyLoad = 'error'; }
    if (cur === p) { if (tab === 'purchases') renderEditor(); else showTabs(); }
  }
  const buyChange = fn => restructure(() => { fn(); cur.buyDirty = true; });
  const buyIn = k => cur.purchases.filter(x => k === 'all' || buyState(x).seg === k);
  const buySegs = () => BUY_SEGS.map(([k, t]) => `<button type="button" role="tab" data-buyseg="${k}" aria-selected="${k === buySeg}">${t} (${buyIn(k).length})</button>`).join('');
  const buySums = () => {
    const S = k => rupees(buyIn(k).reduce((s, x) => s + priceOf(x), 0));
    return `<div class="ad-sum"><span>Still to order</span><b>${S('todo')}</b></div><div class="ad-sum"><span>On the way</span><b>${S('way')}</b></div><div class="ad-sum"><span>Received</span><b>${S('got')}</b></div><div class="ad-sum ad-grand"><span>All purchases including GST</span><b>${S('all')}</b></div>`;
  };
  const buySub = x => esc([x.room, x.vendor, x.woNo && `From ${x.woNo}`].map(s => String(s || '').trim()).filter(Boolean).join(' · '));
  const buyAct = (x, i) => ({ todo: `<button class="ad-btn ghost small" data-bydo="${i}:ordered" type="button">Mark ordered</button>`, way: `<button class="ad-btn ghost small" data-bydo="${i}:got" type="button">Mark received</button>`, got: '' }[buyState(x).seg]);
  const buyBoqNote = x => { // the BOQ changed after this was brought in
    const it = x.bid && byId(cur.boqDraft, x.bid);
    return !x.bid ? '' : !it ? 'This item is no longer in the BOQ.' : (+it[1] || 0) !== +x.bq ? `The BOQ quantity is now ${num(+it[1] || 0)} ${it[2]} (it was ${num(+x.bq)}).` : '';
  };
  const buyField = (i, f, label, v, attrs = '') => `<label class="ad-buy-f"><span>${label}</span><input class="ad-in" data-by="${i}:${f}" value="${esc(v ?? '')}" ${attrs}></label>`;
  const numAt = 'type="number" inputmode="decimal" min="0" step="any"';
  // the quantity in the other unit: pieces when it is bought by area, area when it is bought by the piece
  const altLabel = x => (byPack(x) ? `${puOf(x)} in all` : `${plural(packOf(x))} in all`);
  const altVal = x => (+x.per > 0 && +x.qty ? round2(byPack(x) ? x.qty * x.per : x.qty / x.per) : '');
  function buyRow(x, i) {
    const open = buyOpen.has(x.id), name = esc(x.name || 'this purchase'), note = buyBoqNote(x);
    return `
      <div class="ad-group ad-buy ad-by-card">
        <div class="ad-buy-head">
          ${selecting('buys') ? selTick('buys', i, x, x.name || 'this purchase') : `<button class="ad-icon" data-bytoggle="${i}" type="button" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${name}"><i class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></i></button>`}
          <div class="ad-buy-name"><b data-byname="${i}">${esc(x.name || 'Untitled item')}</b><small data-bysub="${i}">${buySub(x)}</small></div>
          <span class="ad-buy-qty" data-byqty="${i}">${esc(qtyText(x))}</span>
          <span class="ad-buy-amt" data-byamt="${i}">${rupees(priceOf(x))}</span>
          <span data-bychip="${i}">${chipOf(buyState(x))}</span>
          <span class="ad-buy-act" data-byact="${i}">${buyAct(x, i)}</span>
          <button class="ad-icon del" data-bydel="${i}" type="button" aria-label="Delete ${name}"><i class="fa-solid fa-trash"></i></button>
        </div>
        ${note ? `<p class="ad-warn"><i class="fa-solid fa-triangle-exclamation"></i><span>${esc(note)} ${byId(cur.boqDraft, x.bid) ? `<button class="ad-link" data-byboq="${i}" type="button">Use the BOQ quantity</button>` : ''}</span></p>` : ''}
        ${!open ? '' : `
        <div class="ad-buy-form">
          ${buyField(i, 'name', 'Item', x.name, 'placeholder="e.g. Vitrified tile"')}
          ${buyField(i, 'room', 'For', x.room, 'placeholder="e.g. Master bedroom"')}
          ${venCell('by', i, x)}
          ${buyField(i, 'phone', 'Vendor phone', x.phone, 'type="tel"')}
          ${buyField(i, 'qty', 'Quantity', x.qty || '', numAt)}
          <label class="ad-buy-f"><span>Unit</span>${unitSelect(`data-by="${i}:unit"`, x.unit, 'ad-in')}</label>
          ${buyField(i, 'rate', 'Buying price (₹)', x.rate || '', numAt)}
          ${buyField(i, 'ru', 'Price is per', x.ru || '', `list="matUnits" placeholder="${esc(x.unit || 'same as quantity')}"`)}
          ${buyField(i, 'pack', 'Sold as', x.pack || '', 'list="matPacks" placeholder="e.g. sheet, box"')}
          ${buyField(i, 'per', 'Each one is', x.per || '', `${numAt} placeholder="e.g. 32"`)}
          ${buyField(i, 'pu', 'Measured in', x.pu || '', `list="matUnits" placeholder="${esc(puOf(x))}"`)}
          <label class="ad-buy-f"><span data-byaltl="${i}">${altLabel(x)}</span><input class="ad-in" data-byalt="${i}" ${numAt} value="${altVal(x)}"${+x.per > 0 ? '' : ' disabled placeholder="Enter the area of one first"'}></label>
          ${buyField(i, 'gst', 'GST %', x.gst || '', `${numAt} max="100" placeholder="0"`)}
          ${buyField(i, 'need', 'Needed on site', x.need, 'type="date"')}
          ${buyField(i, 'lead', 'Delivery time (days)', x.lead || '', 'type="number" inputmode="numeric" min="0" step="1"')}
          ${buyField(i, 'ordered', 'Ordered on', x.ordered, 'type="date"')}
          ${buyField(i, 'due', 'Promised delivery', x.due, 'type="date"')}
          ${buyField(i, 'gotQty', 'Quantity received', x.gotQty || '', numAt)}
          ${buyField(i, 'got', 'Fully received on', x.got, 'type="date"')}
          <label class="ad-buy-f wide"><span>Note</span><input class="ad-in" data-by="${i}:note" value="${esc(x.note || '')}"></label>
        </div>`}
      </div>`;
  }
  function tabPurchases() {
    const head = `
      <h2>Purchases</h2>
      <p class="ad-hint">What the studio buys for this project, from order to delivery. Only the studio can see this: buying prices and vendors are never sent to the client. Enter when an item is needed on site and how long it takes to arrive, and the order date is worked out for you.</p>`;
    if (cur.buyLoad !== 'ready') {
      const bad = cur.buyLoad === 'error';
      $('edPanel').innerHTML = head + (bad
        ? '<p class="pt-empty">The purchases could not be loaded. Check the internet connection.</p><div class="ad-btn-row"><button class="ad-btn ghost small" id="buyRetry" type="button">Try again</button></div>'
        : '<p class="pt-empty">Loading the purchases…</p>');
      if (!bad) loadBuys();
      return;
    }
    venReady();
    const rows = cur.purchases.map((x, i) => ({ x, i })).filter(({ x }) => buySeg === 'all' || buyState(x).seg === buySeg);
    $('edPanel').innerHTML = `${head}
      ${cur.purchases.length ? `<div class="ad-seg" id="buySegs" role="tablist" aria-label="Show purchases">${buySegs()}</div>` : ''}
      ${selecting('buys') ? '' : selBar('buys')}
      ${rows.map(({ x, i }) => buyRow(x, i)).join('') || `<p class="pt-empty">${cur.purchases.length ? 'Nothing here.' : 'No purchases yet.'}</p>`}
      ${selecting('buys') ? selBar('buys') : ''}
      <div class="ad-btn-row">
        <button class="ad-btn small" data-buyfrom="lib" type="button"><i class="fa-solid fa-swatchbook"></i> Add from the library</button>
        <button class="ad-btn ghost small" data-buyfrom="boq" type="button"><i class="fa-solid fa-list"></i> Add from the BOQ</button>
        <button class="ad-btn ghost small" id="buyBlank" type="button"><i class="fa-solid fa-plus"></i> Add another item</button>
      </div>
      ${cur.purchases.length ? `<div id="buySums">${buySums()}</div>` : ''}`;
  }
  const newBuy = v => ({ id: newId(), name: '', room: '', vendor: '', phone: '', qty: 0, unit: 'nos', rate: 0, pack: '', per: 0, gst: 0, need: null, lead: 0, ordered: null, due: null, gotQty: 0, got: null, note: '', ...v });
  // refresh the worked-out figures in place, so the box being typed in keeps its focus
  function buySync(i) {
    const x = cur.purchases[i], set = (k, html) => { const e = document.querySelector(`[data-${k}="${i}"]`); if (e) e.innerHTML = html; };
    set('byname', esc(x.name || 'Untitled item')); set('bysub', buySub(x)); set('byqty', esc(qtyText(x)));
    const alt = document.querySelector(`[data-byalt="${i}"]`);
    if (alt) {
      alt.disabled = !(+x.per > 0); alt.placeholder = alt.disabled ? 'Enter the area of one first' : '';
      if (document.activeElement !== alt) alt.value = altVal(x);
      set('byaltl', altLabel(x));
    }
    set('byamt', rupees(priceOf(x)));
    const ru = document.querySelector(`[data-by="${i}:ru"]`); if (ru) ru.placeholder = x.unit || 'same as quantity'; set('bychip', chipOf(buyState(x))); set('byact', buyAct(x, i));
    $('buySegs').innerHTML = buySegs(); $('buySums').innerHTML = buySums(); drawSel();
  }
  $('edPanel').addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.byalt) { // pieces or area typed: the quantity follows (whole pieces when it is bought by the piece)
      const i = +el.dataset.byalt, x = cur.purchases[i], v = Math.max(0, +el.value || 0);
      if (!(+x.per > 0)) return;
      x.qty = byPack(x) ? Math.ceil(round2(v / x.per)) : round2(v * x.per);
      const q = document.querySelector(`[data-by="${i}:qty"]`); if (q) q.value = x.qty || '';
      cur.buyDirty = true; setDirty(true); buySync(i);
      return;
    }
    if (!el.dataset.by) return;
    const [i, f] = el.dataset.by.split(':'), x = cur.purchases[+i];
    if (el.value === '__other' && !otherUnit(el, x.unit)) return;
    x[f] = el.type === 'number' ? Math.max(0, +el.value || 0) : el.type === 'date' ? el.value || null : el.value;
    cur.buyDirty = true; setDirty(true); buySync(+i);
  });
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || tab !== 'purchases') return;
    const d = b.dataset, P = cur.purchases;
    if (b.id === 'buyRetry') { cur.buyLoad = ''; renderEditor(); }
    else if (d.buyseg) { buySeg = d.buyseg; renderEditor(); document.querySelector(`[data-buyseg="${buySeg}"]`)?.focus(); }
    else if (d.bytoggle) { const id = P[+d.bytoggle].id; if (!buyOpen.delete(id)) buyOpen.add(id); renderEditor(); document.querySelector(`[data-bytoggle="${d.bytoggle}"]`)?.focus(); }
    else if (d.bydo) {
      const [i, f] = d.bydo.split(':'), x = P[+i];
      buyChange(() => {
        x[f] = todayISO;
        if (f === 'got') x.gotQty = +x.qty || 0;
        else if (!x.due && +x.lead) x.due = addDays(todayISO, Math.min(3650, Math.round(+x.lead))); // the usual delivery time, until the vendor gives a date
      });
      toast(f === 'got' ? 'Marked as received today.' : `Marked as ordered today${x.due ? `, expected ${fmtDate(x.due)}` : ''}.`);
    }
    else if (d.byboq) buyChange(() => { const x = P[+d.byboq], it = byId(cur.boqDraft, x.bid); x.bq = +it[1] || 0; x.qty = byPack(x) ? Math.ceil(round2(x.bq / x.per)) : x.bq; });
    else if (d.bydel) { if (confirm(`Delete “${P[+d.bydel].name || 'this purchase'}” from the purchases?`)) buyChange(() => P.splice(+d.bydel, 1)); }
    else if (b.id === 'buyBlank') {
      const x = newBuy(); buySeg = 'all'; buyOpen = new Set([x.id]);
      buyChange(() => P.push(x));
      document.querySelector(`[data-by="${P.length - 1}:name"]`)?.focus();
    }
    else if (d.buyfrom) busy(async () => { if (d.buyfrom === 'lib') await loadMats(); openBuyPick(d.buyfrom); });
  });

  /* choosing purchases: from the library, or from the BOQ */
  const buyBox = $('buyDialog');
  let buyPick = null; // { list: [{ name, sub, right, group, text, row, used }], on: Set of places in the list }
  // from the library, a material sold as sheets (with what each one is) is counted in sheets; its rate stays per its price unit
  function openBuyPick(from, order) { // order: the items go on this work order, not into the purchases
    let list;
    if (from === 'lib') list = mats.map(m => ({ name: m.name, sub: [matSub(m), order && m.vendor].filter(Boolean).join(' · '), right: `${rupees(m.price)} / ${m.unit}`, group: m.cat, text: matText(m),
      row: { name: [m.name, m.size].filter(Boolean).join(', '), vendor: m.vendor, phone: m.phone, unit: +m.per > 0 && String(m.pack || '').trim() ? m.pack.trim() : m.unit, rate: m.price, ru: m.unit || '', pack: m.pack || '', per: +m.per || 0, pu: m.pu || '', gst: m.gst, lead: m.lead, note: [m.brand, m.code].filter(Boolean).join(' '), mid: m.id } }));
    else {
      const walk = (n, trade, path) => [...(n.items || []).filter(it => it[0]).map(it => ({ name: it[0], sub: [trade, ...path].join(' › '), right: `${num(+it[1] || 0)} ${it[2] || ''}`, group: trade, text: [it[0], trade, ...path].join(' ').toLowerCase(),
        used: !order && cur.purchases.some(x => x.bid === it[5]), on: order ? cur.works.orders.filter(o => o.state !== 'cancelled' && o.items.some(x => x.bid === it[5])).map(orderNo).join(', ') : '', row: { name: it[0], room: path.join(', '), qty: +it[1] || 0, unit: it[2] || 'nos', bid: it[5], bq: +it[1] || 0 } })),
        ...subsOf(n).flatMap(s => walk(s, trade, [...path, s.name].filter(Boolean)))];
      list = cur.boqDraft.flatMap(g => walk(g, g.group || 'Items', []));
    }
    if (!list.length) return toast(from === 'lib' ? 'The material library is empty. Add materials from the project list, under “Materials”.' : 'The BOQ has no items yet.');
    buyPick = { list, on: new Set(), order };
    $('buyTitle').textContent = from === 'lib' ? 'Add from the material library' : 'Add from the BOQ';
    $('buyNote').textContent = from === 'lib' ? (order ? 'Tick the materials for this order. The library’s buying price is copied as the vendor’s rate; enter the quantities next.' : 'Tick the materials to buy. You enter the quantities next.') : order ? 'Tick the items this vendor is to do. The quantity is copied. The client’s rate is not, so enter the vendor’s rate yourself.' : 'Tick the items the studio has to buy. The quantity is copied. The client’s rate is not, so enter the buying price yourself.';
    $('buySearch').value = '';
    $('buyGroup').innerHTML = `<option value="">All</option>${[...new Set(list.map(x => x.group).filter(Boolean))].map(g => `<option>${esc(g)}</option>`).join('')}`;
    drawBuyPick(); buyBox.showModal(); $('buySearch').focus();
  }
  // a work order's items into the purchases: { wo, wid } links each purchase to its item, so pressing it again updates them
  async function openWoBuys(o) {
    if (cur.buyLoad !== 'ready') { cur.buyLoad = ''; await loadBuys(); }
    if (cur.buyLoad !== 'ready') return toast('The purchases could not be loaded. Check the internet connection.');
    const items = o.items.filter(x => x.name.trim());
    if (!items.length) return toast('This order has no items yet.');
    const list = items.map(x => ({ name: x.name, sub: x.spec || '', right: `${num(+x.qty || 0)} ${x.unit || ''}`, text: `${x.name} ${x.spec || ''}`.toLowerCase(), row: x }));
    buyPick = { list, on: new Set(list.map((x, n) => (cur.purchases.some(b => b.wo === o.id && b.wid === x.row.id) ? n : -1)).filter(n => n >= 0)), sync: o };
    if (!buyPick.on.size) list.forEach((x, n) => buyPick.on.add(n)); // the first time: all of them
    $('buyTitle').textContent = `${orderNo(o)} into the purchases`;
    $('buyNote').textContent = 'Tick the items the studio buys for this order. Their quantity, unit, rate and GST go into the purchases, with the order’s vendor; press this again after changing the order and they are updated. Order dates and quantities received stay as they are. Untick an item to take it out of the purchases, unless it has already been ordered.';
    $('buySearch').value = ''; $('buyGroup').innerHTML = '<option value="">All</option>';
    drawBuyPick(); buyBox.showModal(); $('buySearch').focus();
  }
  function syncWoBuys() {
    const o = buyPick.sync, P = cur.purchases, on = new Set([...buyPick.on].map(n => buyPick.list[n].row.id));
    let added = 0, updated = 0, kept = 0;
    buyChange(() => {
      o.items.filter(x => on.has(x.id)).forEach(x => {
        const v = { name: x.name.trim(), room: x.spec || '', vendor: o.vendor, phone: o.phone, qty: +x.qty || 0, unit: x.unit || 'nos', rate: +x.rate || 0, ru: x.ru || '', gst: orderSums(o).pct, pack: x.pack || '', per: +x.per || 0, pu: x.pu || '', woNo: orderNo(o) };
        const b = P.find(y => y.wo === o.id && y.wid === x.id);
        if (b) { Object.assign(b, v); updated++; } else { P.push(newBuy({ ...v, wo: o.id, wid: x.id, need: isDate(o.start) ? o.start : null })); added++; }
      });
      for (let k = P.length - 1; k >= 0; k--) { // unticked, or no longer on the order
        const b = P[k];
        if (b.wo !== o.id || on.has(b.wid)) continue;
        if (b.ordered || b.got || +b.gotQty) kept++; else P.splice(k, 1);
      }
    });
    buyBox.close();
    toast([added && `${added} added`, updated && `${updated} updated`].filter(Boolean).join(', ') + ' in the purchases.' + (kept ? ` ${kept} already ordered stayed; delete ${kept === 1 ? 'it' : 'them'} on the Purchases tab if not needed.` : '') + ' Save to keep it.');
  }
  const buyPickCount = () => { const n = buyPick.on.size; if (buyPick.sync) { $('buyAdd').disabled = false; $('buyAdd').textContent = `Update purchases (${n} item${n === 1 ? '' : 's'})`; return; } $('buyAdd').disabled = !n; $('buyAdd').textContent = n ? `Add ${n} item${n === 1 ? '' : 's'}` : 'Tick an item'; };
  function drawBuyPick() {
    const words = $('buySearch').value.toLowerCase().split(/\s+/).filter(Boolean), g = $('buyGroup').value;
    const hits = buyPick.list.map((x, n) => ({ x, n })).filter(({ x }) => (!g || x.group === g) && words.every(w => x.text.includes(w)));
    $('buyList').innerHTML = hits.map(({ x, n }) => `
      <label class="ad-cad-row"><input type="checkbox" data-buyn="${n}"${buyPick.on.has(n) ? ' checked' : ''}${x.used ? ' disabled' : ''}>
        <span>${esc(x.name)}<small>${esc([x.used ? 'Already in purchases' : '', x.on ? `On ${x.on}` : '', x.sub].filter(Boolean).join(' · '))}</small></span><b>${esc(x.right)}</b></label>`).join('') || '<p class="ad-hint">Nothing matches.</p>';
    buyPickCount();
  }
  $('buySearch').addEventListener('input', drawBuyPick);
  $('buyGroup').addEventListener('change', drawBuyPick);
  $('buyList').addEventListener('change', e => {
    const n = +e.target.dataset.buyn;
    if (e.target.checked) buyPick.on.add(n); else buyPick.on.delete(n);
    buyPickCount();
  });
  $('buyClose').addEventListener('click', () => buyBox.close());
  $('buyAdd').addEventListener('click', () => {
    if (buyPick.sync) return syncWoBuys();
    const o = buyPick.order;
    if (o) {
      const items = [...buyPick.on].sort((a, b) => a - b).map(n => { const r = buyPick.list[n].row; return r.mid // from the library: its buying price, brand and code, and what each one is
        ? { id: newId(), name: r.name, spec: r.note || '', qty: 0, unit: r.unit || 'nos', rate: +r.rate || 0, ru: r.ru || '', pack: r.pack, per: r.per, pu: r.pu }
        : { id: newId(), name: r.name, spec: r.room, qty: r.qty, unit: r.unit, rate: 0, bid: r.bid, bq: r.bq }; });
      buyBox.close(); workChange(() => o.items.push(...items));
      toast(`${items.length} item${items.length === 1 ? '' : 's'} added. ${items[0].bid ? 'Enter the vendor’s rates.' : 'Enter the quantities and check the rates.'}`);
      return;
    }
    const rows = [...buyPick.on].sort((a, b) => a - b).map(n => newBuy(buyPick.list[n].row));
    buyBox.close(); buySeg = 'all'; buyOpen = new Set(rows.slice(0, 1).map(x => x.id));
    buyChange(() => cur.purchases.push(...rows));
    toast(`${rows.length} item${rows.length === 1 ? '' : 's'} added. Check the quantity, price and date needed, then Save.`);
  });

  /* ---------- Change log and vendor work orders (studio only, except the changes marked "Client sees") ---------- */
  // Both are in studio-library/works/<project id>.json, which only staff can read: { changes, orders }.
  // change: { id, no, date, title, room, by, detail, cost, days, show, drop, note, boq }
  //   cost = before GST; null: not worked out yet, 0: no extra cost. boq says how it got into the BOQ: { bid } = a line of
  //   its own, whose amount is then the cost; { own, sentAfter } = the studio changed the BOQ by hand, and sentAfter is
  //   the client's last approved version when that was sent. The client approves the cost with the BOQ (portalBoq.changeState).
  // order: { id, no, rev, state, date, issued, vendor, phone, address, gstin, work, site, start, finish, gst, noGst, items, transport, labour, stages, terms, note, paysAdded }
  //   transport and labour = optional lump sums before GST, on top of the items. noGst = GST is switched off for the whole order.
  //   state = draft, issued, done or cancelled; only a draft can be edited. items: { id, name, spec, qty, unit, rate, ru, pack, per, pu, bid, bq }
  const workFile = id => `works/${id}.json`;
  const CHANGE_BY = ['Client', 'Studio', 'Site condition', 'Vendor'];
  const money = n => (n < 0 ? '−' : '') + rupees(Math.abs(n));
  let workOpen = new Set();
  async function readWorks(p) {
    const f = await DB.studioFile(workFile(p.id)), d = f.data || {};
    p.works = { changes: d.changes || [], orders: d.orders || [] }; p.worksVer = f.ver; p.worksLoad = 'ready';
  }
  async function loadWorks() {
    const p = cur;
    if (p.worksLoad === 'loading') return;
    p.worksLoad = 'loading';
    try { await readWorks(p); } catch (x) { console.warn(x); p.worksLoad = 'error'; }
    if (cur === p) { if (tab === 'changes' || tab === 'orders') renderEditor(); else showTabs(); }
  }
  const worksWait = head => { // true while there is nothing to show yet
    if (cur.worksLoad === 'ready') return false;
    const bad = cur.worksLoad === 'error';
    $('edPanel').innerHTML = head + (bad
      ? '<p class="pt-empty">This could not be loaded. Check the internet connection.</p><div class="ad-btn-row"><button class="ad-btn ghost small" id="workRetry" type="button">Try again</button></div>'
      : '<p class="pt-empty">Loading…</p>');
    if (!bad) loadWorks();
    return true;
  };
  const workChange = fn => restructure(() => { fn(); cur.worksDirty = true; });
  const nextNo = list => list.reduce((m, x) => Math.max(m, +x.no || 0), 0) + 1;
  const workToggle = (kind, x, i, name) => `<button class="ad-icon" data-wktoggle="${kind}:${i}" type="button" aria-expanded="${workOpen.has(x.id)}" aria-label="${workOpen.has(x.id) ? 'Close' : 'Open'} ${esc(name)}"><i class="fa-solid fa-chevron-${workOpen.has(x.id) ? 'down' : 'right'}"></i></button>`;

  /* the Changes tab */
  const changeLine = c => c.boq && c.boq.bid && byId(cur.boqDraft, c.boq.bid);
  const costOf = c => { const it = changeLine(c); return it ? amt(it) : c.cost; };
  function changeNow(c) { // where a change stands, for the studio
    if (!c.drop && c.boq && c.boq.bid && !changeLine(c)) return { k: 'todo', gone: true };
    return window.portalBoq.changeState(cur, { ...c, cost: costOf(c) }, { off: data.approvalsOff, draft: cur.boqDraft });
  }
  const changeChip = c => {
    const s = changeNow(c), [k, i, t] = {
      drop: ['idle', 'fa-ban', 'Not going ahead'], open: ['idle', 'fa-pen', 'Cost to be worked out'], free: ['good', 'fa-circle-check', 'No extra cost'],
      todo: ['warn', 'fa-triangle-exclamation', 'Cost not in the BOQ'], unsent: ['warn', 'fa-paper-plane', 'In the BOQ, not sent'],
      waiting: ['warn', 'fa-clock', 'Waiting for the client'], sent: ['good', 'fa-circle-check', 'In the client’s BOQ'], approved: ['good', 'fa-circle-check', `Approved, BOQ v${s.version}`]
    }[s.k];
    return `<span class="chip ${k}"><i class="fa-solid ${i}"></i>${esc(t)}</span>`;
  };
  const changeSub = c => esc([fmtDate(c.date), c.by, c.room, c.show ? 'Client sees' : ''].filter(Boolean).join(' · '));
  const daysText = n => (+n ? `${+n > 0 ? '+' : '−'}${Math.abs(+n)} day${Math.abs(+n) === 1 ? '' : 's'}` : '');
  const costText = c => { const v = costOf(c); return v == null ? '–' : money(v); };
  const changeAct = (c, i) => (changeNow(c).k === 'todo' ? `<button class="ad-btn ghost small" data-chboq="${i}" type="button">Add to the BOQ</button>` : '');
  const changeSums = () => {
    const on = cur.works.changes.filter(c => !c.drop), S = (...ks) => money(on.filter(c => ks.includes(changeNow(c).k)).reduce((s, c) => s + (+costOf(c) || 0), 0));
    const days = on.reduce((s, c) => s + (+c.days || 0), 0);
    return `<div class="ad-sum"><span>Not in the BOQ yet</span><b>${S('todo')}</b></div><div class="ad-sum"><span>In the BOQ, ${data.approvalsOff ? 'not sent' : 'not approved yet'}</span><b>${S('unsent', 'waiting')}</b></div><div class="ad-sum"><span>${data.approvalsOff ? 'In the client’s BOQ' : 'Approved by the client'}</span><b>${S('approved', 'sent')}</b></div><div class="ad-sum ad-grand"><span>All changes before GST${days ? ` · ${daysText(days)}` : ''}</span><b>${S('todo', 'unsent', 'waiting', 'approved', 'sent')}</b></div>`;
  };
  const wkField = (kind, i, f, label, v, attrs = '', cls = '') => `<label class="ad-buy-f${cls}"><span>${label}</span><input class="ad-in" data-${kind}="${i}:${f}" value="${esc(v ?? '')}" ${attrs}></label>`;
  function changeRow(c, i) {
    const s = changeNow(c), name = `change ${c.no}`, own = c.boq && c.boq.own, line = changeLine(c);
    const note = s.gone ? 'Its line is no longer in the BOQ. Add it again, or tick “Not going ahead”.'
      : line ? 'The cost comes from its line in the BOQ. To change it, change that line on the BOQ tab.'
      : own ? (c.boq.sentAfter == null ? 'You changed the BOQ yourself for this. It counts as sent when you next use “Send revision to client” on the BOQ tab.' : 'The client gets this cost with the BOQ you changed yourself.') : '';
    return `
      <div class="ad-group ad-buy">
        <div class="ad-buy-head">
          ${workToggle('changes', c, i, name)}
          <div class="ad-buy-name"><b data-chname="${i}">${c.no}. ${esc(c.title || 'Untitled change')}</b><small data-chsub="${i}">${changeSub(c)}</small></div>
          <span class="ad-buy-qty" data-chdays="${i}">${daysText(c.days)}</span>
          <span class="ad-buy-amt" data-chamt="${i}">${costText(c)}</span>
          <span data-bychip data-chchip="${i}">${changeChip(c)}</span>
          <span class="ad-buy-act" data-chact="${i}">${changeAct(c, i)}</span>
          <button class="ad-icon del" data-chdel="${i}" type="button" aria-label="Delete ${name}"><i class="fa-solid fa-trash"></i></button>
        </div>
        ${!workOpen.has(c.id) ? '' : `
        <div class="ad-buy-form">
          ${wkField('ch', i, 'title', 'What changed', c.title, 'placeholder="e.g. Marble instead of tiles"', ' two')}
          ${wkField('ch', i, 'room', 'Where', c.room, 'placeholder="e.g. Living room"')}
          ${wkField('ch', i, 'date', 'Date', c.date, 'type="date"')}
          <label class="ad-buy-f"><span>Asked by</span><select class="ad-in" data-ch="${i}:by">${CHANGE_BY.map(b => `<option${b === c.by ? ' selected' : ''}>${b}</option>`).join('')}</select></label>
          ${wkField('ch', i, 'cost', 'Extra cost before GST (₹)', costOf(c), `type="number" step="any" placeholder="Not worked out yet"${line || (own && c.boq.sentAfter != null) ? ' readonly' : ''}`)}
          ${wkField('ch', i, 'days', 'Extra days', c.days || '', 'type="number" step="1" placeholder="0"')}
          <label class="ad-buy-f wide"><span>Details (the client can read this if “Client sees” is ticked)</span><textarea class="ad-in" data-ch="${i}:detail" rows="2">${esc(c.detail || '')}</textarea></label>
          ${wkField('ch', i, 'note', 'Private note (never shown to the client)', c.note, '', ' wide')}
        </div>
        ${note ? `<p class="ad-hint">${note}</p>` : ''}
        <div class="ad-btn-row ad-wk-ticks">
          <label><input type="checkbox" data-ch="${i}:show"${c.show ? ' checked' : ''}> Client sees</label>
          <label><input type="checkbox" data-ch="${i}:drop"${c.drop ? ' checked' : ''}> Not going ahead</label>
          ${s.k === 'todo' && !s.gone ? `<button class="ad-link" data-chown="${i}" type="button">I have already changed the BOQ for this</button>` : ''}
          ${own ? `<button class="ad-link" data-chundo="${i}" type="button">This cost is not in the BOQ</button>` : ''}
        </div>`}
      </div>`;
  }
  function tabChanges() {
    const head = `
      <h2>Changes</h2>
      <p class="ad-hint">Everything that changes after the work is agreed: what, when, who asked, and the extra cost and days. Only the studio can see a change until you tick “Client sees”. The client approves the cost through the BOQ: add it to the BOQ here, then send the revision from the BOQ tab. For a saving, type a minus amount.</p>`;
    if (worksWait(head)) return;
    const L = cur.works.changes;
    $('edPanel').innerHTML = `${head}
      ${L.map((c, i) => changeRow(c, i)).reverse().join('') || '<p class="pt-empty">No changes yet.</p>'}
      <div class="ad-btn-row"><button class="ad-btn small" id="addChange" type="button"><i class="fa-solid fa-plus"></i> Add a change</button></div>
      ${L.length ? `<div id="chSums">${changeSums()}</div>` : ''}`;
  }
  // what the client gets to read; never the private note
  const sharedChanges = list => list.filter(c => c.show).map(c => ({ id: c.id, no: c.no, date: c.date, title: c.title, room: c.room, by: c.by, detail: c.detail, cost: costOf(c) ?? null, days: +c.days || 0, drop: !!c.drop, boq: c.boq || null }));
  // the same text for the same list, whatever order the database returns the fields in
  const steady = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

  /* the Work orders tab */
  const PAY_STAGES = [['Advance', 30], ['Half of the work done', 40], ['Work finished and checked', 30]];
  const ORDER_TERMS = ['Work is done as per the latest drawings and specifications given by the studio. Ask before starting if anything is not clear.',
    'Quantities are estimates. Payment is for the quantity measured on site, at the rates in this order.',
    'Extra or changed work is paid for only if the studio agrees to it in writing before it starts.',
    'Materials must match the specification or the approved sample.',
    'Work that does not match the drawings, or is poorly finished, is corrected at the vendor’s cost.',
    'The vendor is responsible for the safety of their workers, and clears their waste from the site.'].map((t, i) => `${i + 1}. ${t}`).join('\n');
  const orderNo = o => `WO-${String(o.no).padStart(2, '0')}${o.rev ? ` R${o.rev}` : ''}`;
  const ORDER_STATE = { draft: ['idle', 'fa-pen', 'Draft'], issued: ['warn', 'fa-person-digging', 'Issued'], done: ['good', 'fa-circle-check', 'Work finished'], cancelled: ['idle', 'fa-ban', 'Cancelled'] };
  const orderSums = o => window.UASReport.orderSums(o);
  const orderChip = o => {
    const late = o.state === 'issued' && isDate(o.finish) && o.finish < todayISO, [k, i, t] = late ? ['bad', 'fa-triangle-exclamation', `Late, due ${fmtDate(o.finish)}`] : ORDER_STATE[o.state];
    return `<span class="chip ${k}"><i class="fa-solid ${i}"></i>${t}</span>`;
  };
  const orderSub = o => esc([o.work, o.issued && o.state !== 'draft' && `Issued ${fmtDate(o.issued)}`].filter(Boolean).join(' · '));
  const itemNote = x => { // against the BOQ, for the studio only
    const it = x.bid && byId(cur.boqDraft, x.bid);
    if (!x.bid) return '';
    if (!it) return 'No longer in the BOQ';
    return [(+it[1] || 0) !== +x.bq ? `The BOQ quantity is now ${num(+it[1] || 0)} ${it[2] || ''}` : '', +x.rate > (+it[3] || 0) && String(x.unit).trim() === String(it[2] || '').trim() ? `Above the client’s rate of ${rupees(it[3])}` : ''].filter(Boolean).join('. ');
  };
  // a drop-down of the usual units; a unit typed before that isn't on it stays as its own option, and "Other…" asks for one
  const UNITS = ['sq ft', 'rft', 'nos', 'sheet', 'box', 'sets', 'piece', 'length', 'roll', 'bag', 'kg', 'litre', 'sqm', 'rmt', 'cum', 'lump sum'];
  const unitSelect = (attr, v, cls = 'w-unit') => {
    const cur = String(v || '').trim(), hit = UNITS.find(u => sameU(u, cur));
    const opts = [...(cur && !hit ? [cur] : []), ...UNITS];
    return `<select class="${cls}" ${attr} aria-label="Unit">${opts.map(u => `<option${u === (hit || cur) ? ' selected' : ''}>${esc(u)}</option>`).join('')}<option value="__other">Other…</option></select>`;
  };
  // "Other…" chosen: ask for the unit and put it in the drop-down; false if none was typed (the drop-down goes back to was)
  function otherUnit(el, was) {
    const u = (prompt('Unit', '') || '').trim();
    if (u && !UNITS.some(x => sameU(x, u))) el.insertAdjacentHTML('afterbegin', `<option>${esc(u)}</option>`);
    el.value = u ? (UNITS.find(x => sameU(x, u)) || u) : (UNITS.find(x => sameU(x, was)) || was);
    return !!u;
  }
  // under the pieces-or-area box: what it counts
  const woAltText = x => (!(+x.per > 0) ? 'Enter what each one is' : byPack(x) ? `${puOf(x)} in all` : `${plural(packOf(x))} in all`);
  const stageSum = o => o.stages.reduce((s, p) => s + (+p.pct || 0), 0);
  const orderFoot = o => { const t = orderSums(o); return `${t.extras.length ? [['Items', t.items], ...t.extras].map(([k, v]) => `<div class="ad-sum"><span>${k}</span><b>${rupees(v)}</b></div>`).join('') : ''}${t.gst ? `<div class="ad-sum"><span>Total before GST</span><b>${rupees(t.base)}</b></div><div class="ad-sum"><span>GST ${t.pct}%</span><b>${rupees(t.gst)}</b></div>` : ''}<div class="ad-sum ad-grand"><span>Order total</span><b>${rupees(t.total)}</b></div>`; };
  const stageNote = o => (!o.stages.length || Math.abs(stageSum(o) - 100) < 0.01 ? '' : `The stages add up to ${round2(stageSum(o))}%. They should add up to 100%.`);
  function orderRow(o, i) {
    const t = orderSums(o), name = orderNo(o), off = o.state !== 'draft', wa = waNum(o.phone);
    const btn = (attr, icon, text, cls = 'ghost ') => `<button class="ad-btn ${cls}small" ${attr}="${i}" type="button"><i class="fa-solid ${icon}"></i> ${text}</button>`;
    return `
      <div class="ad-group ad-buy ad-wo-card">
        <div class="ad-buy-head">
          ${workToggle('orders', o, i, name)}
          <div class="ad-buy-name"><b data-woname="${i}">${name} · ${esc(o.vendor || 'No vendor yet')}</b><small data-wosub="${i}">${orderSub(o)}</small></div>
          <span class="ad-buy-qty">${o.items.length} item${o.items.length === 1 ? '' : 's'}</span>
          <span class="ad-buy-amt" data-woamt="${i}">${rupees(t.total)}</span>
          <span data-bychip data-wochip="${i}">${orderChip(o)}</span>
          <span class="ad-buy-act"><button class="ad-btn ghost small" data-wopdf="${i}" type="button"><i class="fa-regular fa-file-pdf"></i> PDF</button></span>
          ${o.state === 'draft' && !o.rev ? `<button class="ad-icon del" data-wodel="${i}" type="button" aria-label="Delete ${name}"><i class="fa-solid fa-trash"></i></button>` : ''}
        </div>
        ${!workOpen.has(o.id) ? '' : `
        <fieldset class="ad-wk"${off ? ' disabled' : ''}>
          <div class="ad-buy-form">
            ${venCell('wo', i, o)}
            ${wkField('wo', i, 'phone', 'Vendor phone', o.phone, 'type="tel"')}
            ${wkField('wo', i, 'gstin', 'Vendor GSTIN', o.gstin)}
            ${wkField('wo', i, 'date', 'Order date', o.date, 'type="date"')}
            ${wkField('wo', i, 'address', 'Vendor address', o.address, '', ' two')}
            ${wkField('wo', i, 'site', 'Site, as the vendor sees it', o.site, '', ' two')}
            ${wkField('wo', i, 'work', 'Work', o.work, 'placeholder="e.g. Modular kitchen"')}
            ${wkField('wo', i, 'start', 'Start', o.start, 'type="date"')}
            ${wkField('wo', i, 'finish', 'Finish by', o.finish, 'type="date"')}
            <div>${wkField('wo', i, 'gst', 'GST %', t.pct || '', `${numAt} max="100" placeholder="${t.pct ? 0 : 'No GST'}"${t.pct ? '' : ' disabled'}`)}
              <label class="ad-wo-gst"><input type="checkbox" data-wo="${i}:gstOn"${t.pct ? ' checked' : ''}> Charge GST on this order</label></div>
          </div>
          <h3>Items</h3>
          ${o.items.length ? `<div class="ad-table-wrap"><table class="ad-table ad-pay ad-wo-table">
            <thead><tr><th>Item</th><th>Where / spec</th><th class="n">Qty</th><th>Unit</th><th>Sold as</th><th class="n">Each one is</th><th class="n">Total in other unit</th><th class="n">Rate (₹) / per</th><th class="n">Amount</th><th></th></tr></thead>
            <tbody>${o.items.map((x, k) => `<tr>
              <td class="wide" data-l="Item ${k + 1}"><input class="w-name" data-wi="${i}:${k}:name" value="${esc(x.name)}" aria-label="Item"><small class="ad-wk-note" data-winote="${i}:${k}">${esc(itemNote(x))}</small></td>
              <td class="wide" data-l="Where / spec"><input class="w-cat" data-wi="${i}:${k}:spec" value="${esc(x.spec || '')}" aria-label="Where or specification"></td>
              <td class="n" data-l="Qty"><input class="w-num" type="number" inputmode="decimal" min="0" step="any" data-wi="${i}:${k}:qty" value="${x.qty || ''}" aria-label="Quantity"></td>
              <td data-l="Unit">${unitSelect(`data-wi="${i}:${k}:unit"`, x.unit)}</td>
              <td data-l="Sold as"><input class="w-unit" data-wi="${i}:${k}:pack" value="${esc(x.pack || '')}" list="matPacks" placeholder="sheet" aria-label="Sold as"></td>
              <td class="n duo" data-l="Each one is"><input class="w-num" type="number" inputmode="decimal" min="0" step="any" data-wi="${i}:${k}:per" value="${x.per || ''}" aria-label="Each one is"><input class="w-unit" data-wi="${i}:${k}:pu" value="${esc(x.pu || '')}" list="matUnits" placeholder="sq ft" aria-label="Measured in"></td>
              <td class="n" data-l="Total in other unit"><input class="w-num" type="number" inputmode="decimal" min="0" step="any" data-wialt="${i}:${k}" value="${altVal(x)}" aria-label="${esc(altLabel(x))}"${+x.per > 0 ? '' : ' disabled'}><small class="ad-wk-note muted" data-wialtl="${i}:${k}">${esc(woAltText(x))}</small></td>
              <td class="n duo" data-l="Rate (₹) / per"><input class="w-num" type="number" inputmode="decimal" min="0" step="any" data-wi="${i}:${k}:rate" value="${x.rate || ''}" aria-label="Vendor rate"><input class="w-unit" data-wi="${i}:${k}:ru" value="${esc(x.ru || '')}" list="matUnits" placeholder="${esc(x.unit || 'unit')}" aria-label="Rate is per"></td>
              <td class="calc" data-l="Amount" data-wiamt="${i}:${k}">${rupees(lineAmt(x))}</td>
              <td class="btns"><button class="ad-icon del" data-widel="${i}:${k}" type="button" aria-label="Delete ${esc(x.name || 'item')}"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('')}</tbody></table></div>` : '<p class="pt-empty">No items yet.</p>'}
          <div class="ad-btn-row">${btn('data-wolib', 'fa-swatchbook', 'Add from the library')}${btn('data-wofrom', 'fa-list', 'Add from the BOQ')}${btn('data-woitem', 'fa-plus', 'Add another item')}</div>
          <div class="ad-buy-form ad-wo-extra">
            ${wkField('wo', i, 'transport', 'Transport cost (₹), if any', o.transport || '', `${numAt} placeholder="0"`)}
            ${wkField('wo', i, 'labour', 'Labour cost (₹), if any', o.labour || '', `${numAt} placeholder="0"`)}
          </div>
          <div data-wofoot="${i}">${orderFoot(o)}</div>
          <h3>Payment stages</h3>
          ${o.stages.length ? `<div class="ad-table-wrap"><table class="ad-table ad-pay ad-wo-stages">
            <thead><tr><th>Stage</th><th class="n">Share %</th><th class="n">Amount</th><th></th></tr></thead>
            <tbody>${o.stages.map((p, k) => `<tr>
              <td class="wide" data-l="Stage ${k + 1}"><input class="w-name" data-ws="${i}:${k}:name" value="${esc(p.name)}" aria-label="Payment stage"></td>
              <td class="n" data-l="Share %"><input class="w-num" type="number" inputmode="decimal" min="0" max="100" step="any" data-ws="${i}:${k}:pct" value="${p.pct || ''}" aria-label="Share in percent"></td>
              <td class="calc" data-l="Amount" data-wsamt="${i}:${k}">${rupees(t.total * (+p.pct || 0) / 100)}</td>
              <td class="btns"><button class="ad-icon del" data-wsdel="${i}:${k}" type="button" aria-label="Delete ${esc(p.name || 'stage')}"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('')}</tbody></table></div>` : ''}
          <p class="ad-wk-note" data-wsnote="${i}">${stageNote(o)}</p>
          <div class="ad-btn-row">${btn('data-wostage', 'fa-plus', 'Add a stage')}</div>
          <label class="ad-buy-f"><span>Terms, printed on the order. A new order starts with the terms of the last one in this project.</span><textarea class="ad-in" data-wo="${i}:terms" rows="8">${esc(o.terms || '')}</textarea></label>
          ${wkField('wo', i, 'note', 'Private note (not printed)', o.note)}
        </fieldset>
        <div class="ad-btn-row">
          ${o.state === 'draft' ? btn('data-woissue', 'fa-check', 'Mark as issued', '') : ''}
          ${o.state === 'issued' ? btn('data-wodone', 'fa-circle-check', 'Work finished', '') : ''}
          ${o.state !== 'cancelled' && o.items.length ? btn('data-wopays', 'fa-indian-rupee-sign', o.paysAdded ? 'Update vendor payments' : 'Add to vendor payments') : ''}
          ${o.state === 'issued' && wa ? `<a class="ad-btn ghost small" href="https://wa.me/${wa}?text=${encodeURIComponent(`Work order ${name}${o.work ? ` for ${o.work}` : ''}${o.site ? `, ${o.site}` : ''}. The PDF is attached. Please check it and confirm.\n\nUrban Arch Studio`)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> WhatsApp the vendor</a>` : ''}
          ${off ? btn('data-worev', 'fa-pen', 'Revise') : ''}
          ${o.state !== 'cancelled' && o.items.length ? btn('data-wobuy', 'fa-cart-shopping', 'Update purchases') : ''}
          ${o.state === 'issued' ? btn('data-wocancel', 'fa-ban', 'Cancel order') : ''}
        </div>
        ${off ? `<p class="ad-hint">This order is locked so that it matches what the vendor has. To change it, press Revise: it becomes ${orderNo({ ...o, rev: (+o.rev || 0) + 1 })}.${o.paysAdded ? ' Its payments are on the Payments tab, under “Payments to vendors”.' : ''}</p>` : ''}`}
      </div>`;
  }
  function tabOrders() {
    const head = `
      <h2>Work orders</h2>
      <p class="ad-hint">What each vendor is to do, at the rate agreed with them, as a PDF to send. Only the studio can see these. Items can come from the BOQ, but the client’s rate is never copied.</p>`;
    if (worksWait(head)) return;
    const L = cur.works.orders;
    venReady();
    $('edPanel').innerHTML = `${head}
      ${L.map((o, i) => orderRow(o, i)).reverse().join('') || '<p class="pt-empty">No work orders yet.</p>'}
      <div class="ad-btn-row"><button class="ad-btn small" id="addOrder" type="button"><i class="fa-solid fa-plus"></i> New work order</button></div>
      ${L.length ? `<div class="ad-sum ad-grand"><span>All issued orders, including GST</span><b>${rupees(L.filter(o => o.state === 'issued' || o.state === 'done').reduce((s, o) => s + orderSums(o).total, 0))}</b></div>` : ''}`;
  }

  // typing: refresh the worked-out figures in place, so the box being typed in keeps its focus
  $('edPanel').addEventListener('input', e => {
    const el = e.target, d = el.dataset;
    if (d.wialt !== undefined) { // pieces or area typed: the quantity follows (whole pieces when it is bought by the piece)
      const [oi, k] = d.wialt.split(':'), x = cur.works.orders[+oi].items[+k], q = document.querySelector(`[data-wi="${oi}:${k}:qty"]`);
      if (!(+x.per > 0) || !q) return;
      const v = Math.max(0, +el.value || 0);
      q.value = (byPack(x) ? Math.ceil(round2(v / x.per)) : round2(v * x.per)) || '';
      q.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const key = ['ch', 'wo', 'wi', 'ws'].find(k => d[k] !== undefined);
    if (!key) return;
    if (el.value === '__other') { const [oi, k] = d.wi.split(':'); if (!otherUnit(el, cur.works.orders[+oi].items[+k].unit)) return; }
    const [i, a, b] = d[key].split(':'), set = (k, html, at = i) => { const n = document.querySelector(`[data-${k}="${at}"]`); if (n) n.innerHTML = html; };
    const v = el.type === 'number' ? Math.max(0, +el.value || 0) : el.type === 'date' ? el.value || null : el.value;
    cur.worksDirty = true; setDirty(true);
    if (key === 'ch') {
      const c = cur.works.changes[+i];
      if (el.type === 'checkbox') { c[a] = el.checked; renderEditor(); document.querySelector(`[data-ch="${i}:${a}"]`).focus(); return; }
      c[a] = a === 'cost' ? (el.value === '' ? null : +el.value || 0) : a === 'days' ? Math.round(+el.value || 0) : v;
      set('chname', `${c.no}. ${esc(c.title || 'Untitled change')}`); set('chsub', changeSub(c)); set('chdays', daysText(c.days)); set('chamt', costText(c));
      set('chchip', changeChip(c)); set('chact', changeAct(c, i)); $('chSums').innerHTML = changeSums();
      return;
    }
    const o = cur.works.orders[+i];
    if (a === 'gstOn') { // GST for the whole order: off keeps the rate for when it is ticked again
      o.noGst = !el.checked;
      if (el.checked && !(+o.gst > 0)) o.gst = 18;
      renderEditor(); document.querySelector(`[data-wo="${i}:gstOn"]`).focus(); return;
    }
    if (key === 'wo') o[a] = v; else (key === 'wi' ? o.items : o.stages)[+a][b] = v;
    const t = orderSums(o);
    set('woname', `${orderNo(o)} · ${esc(o.vendor || 'No vendor yet')}`); set('wosub', orderSub(o)); set('woamt', rupees(t.total)); set('wofoot', orderFoot(o)); set('wsnote', stageNote(o));
    if (key === 'wi') { const x = o.items[+a]; set('wiamt', rupees(lineAmt(x)), `${i}:${a}`);
      const ru = document.querySelector(`[data-wi="${i}:${a}:ru"]`); if (ru) ru.placeholder = x.unit || 'unit'; set('winote', esc(itemNote(x)), `${i}:${a}`);
      const alt = document.querySelector(`[data-wialt="${i}:${a}"]`);
      if (alt) {
        alt.disabled = !(+x.per > 0); alt.setAttribute('aria-label', altLabel(x));
        if (document.activeElement !== alt) alt.value = altVal(x);
        set('wialtl', esc(woAltText(x)), `${i}:${a}`);
      }
    }
    o.stages.forEach((p, k) => set('wsamt', rupees(t.total * (+p.pct || 0) / 100), `${i}:${k}`));
  });
  /* Puts the order's payment stages on the Payments tab, under Payments to vendors, linked by wo (order id) and ws (stage).
     Run again after a revision, it redoes the linked payments that are not paid yet (no paid date, no invoice),
     keeping their due date and client setting; paid ones stay as they are. */
  function woPays(o) {
    const L = cur.vendorPays, { base, pct } = orderSums(o), st = o.stages.length ? o.stages : [{ name: '', pct: 100 }];
    const pre = `WO-${String(o.no).padStart(2, '0')}`, wkNo = v => (/^WO-\d+/.exec(v.work || '') || [])[0];
    const mine = v => v.wo ? v.wo === o.id : !!o.paysAdded && v.vendor === o.vendor && wkNo(v) === pre;
    const locked = v => !!(v.paid || (v.inv && v.inv.file));
    const kept = L.filter(v => mine(v) && locked(v));
    const paidStage = (p, k) => kept.some(v => v.ws != null ? +v.ws === k : !!p.name && String(v.work || '').endsWith(`, ${p.name}`));
    const old = {}; let at = -1;
    for (let i = L.length - 1; i >= 0; i--) if (mine(L[i]) && !locked(L[i])) { const [v] = L.splice(i, 1); if (v.ws != null) old[v.ws] = v; at = i; }
    const add = st.map((p, k) => paidStage(p, k) ? null : { vendor: o.vendor, work: [orderNo(o), o.work, p.name].filter(Boolean).join(', '),
      amount: round2(base * (+p.pct || 0) / 100), gst: pct, due: (old[k] || {}).due || null, paid: null, mode: (old[k] || {}).mode || '', note: (old[k] || {}).note || '', show: !!(old[k] || {}).show, wo: o.id, ws: k }).filter(Boolean);
    L.splice(at < 0 ? L.length : at, 0, ...add);
    const again = !!o.paysAdded; o.paysAdded = true; o.paysRev = +o.rev || 0;
    return `${add.length} payment${add.length === 1 ? '' : 's'} ${again ? 'updated' : 'added'} on the Payments tab, under Payments to vendors${again ? '' : ', hidden from the client'}.${kept.length ? ` ${kept.length} already paid ${kept.length === 1 ? 'stays' : 'stay'} as ${kept.length === 1 ? 'it was' : 'they were'}.` : ''} Enter the due dates there, then Save.`;
  }
  function issueOrder(o) {
    const no = !o.vendor.trim() ? 'Enter the vendor first.' : !o.items.length ? 'Add at least one item first.'
      : o.items.some(x => !x.name.trim() || !(+x.qty) || !(+x.rate)) ? 'Every item needs a name, a quantity and the vendor’s rate.' : stageNote(o);
    if (no) return toast(no);
    const pays = confirm(`${orderNo(o)} is final. ${o.paysAdded ? 'Update its vendor payments on the Payments tab to match it too?' : 'Add its payment stages to the vendor payments on the Payments tab too?'}\n\nOK = yes, Cancel = not now (you can do it later with the button on the order).`);
    let msg = '';
    workChange(() => { o.state = 'issued'; o.issued = todayISO; if (pays) msg = woPays(o); });
    toast(`${orderNo(o)} is marked as issued. ${msg ? msg : 'Save, then make the PDF and send it to the vendor.'}`);
  }
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || (tab !== 'changes' && tab !== 'orders')) return;
    const d = b.dataset, W = cur.works, focus = q => document.querySelector(q)?.focus();
    if (b.id === 'workRetry') { cur.worksLoad = ''; renderEditor(); return; }
    if (d.wktoggle) { const [k, i] = d.wktoggle.split(':'), id = W[k][+i].id; if (!workOpen.delete(id)) workOpen.add(id); renderEditor(); focus(`[data-wktoggle="${d.wktoggle}"]`); return; }
    if (tab === 'changes') {
      const L = W.changes;
      if (b.id === 'addChange') {
        const c = { id: newId(), no: nextNo(L), date: todayISO, title: '', room: '', by: CHANGE_BY[0], detail: '', cost: null, days: 0, show: false, drop: false, note: '', boq: null };
        workOpen = new Set([c.id]); workChange(() => L.push(c)); focus(`[data-ch="${L.length - 1}:title"]`);
      }
      else if (d.chboq) {
        const c = L[+d.chboq], id = newId();
        workChange(() => {
          let g = cur.boqDraft.find(x => x.group === 'Changes');
          if (!g) cur.boqDraft.push(g = { group: 'Changes', items: [] });
          (g.items = g.items || []).push([`Change ${c.no}: ${c.title || 'Untitled'}${c.room ? `, ${c.room}` : ''}`, 1, 'lump sum', +c.cost, 0, id]);
          c.boq = { bid: id };
        });
        toast('Added to the BOQ under “Changes”. When you are ready, send the revision from the BOQ tab.');
      }
      else if (d.chown) workChange(() => { L[+d.chown].boq = { own: true, sentAfter: null }; });
      else if (d.chundo) workChange(() => { L[+d.chundo].boq = null; });
      else if (d.chdel) { const c = L[+d.chdel]; if (confirm(`Delete change ${c.no}${c.title ? `, “${c.title}”` : ''}?${changeLine(c) ? ' Its line stays in the BOQ; delete that on the BOQ tab if it isn’t needed.' : ''}`)) workChange(() => L.splice(+d.chdel, 1)); }
      return;
    }
    const L = W.orders, at = k => L[+d[k].split(':')[0]], sub = k => +d[k].split(':')[1];
    if (b.id === 'addOrder') {
      const last = L[L.length - 1], P = cur.project;
      const o = { id: newId(), no: nextNo(L), rev: 0, state: 'draft', date: todayISO, issued: null, vendor: '', phone: '', address: '', gstin: '', work: '', site: [P.title, P.location].filter(Boolean).join(', '), start: null, finish: null, gst: 0, items: [], stages: PAY_STAGES.map(([name, pct]) => ({ name, pct })), terms: last ? last.terms : ORDER_TERMS, note: '' };
      workOpen = new Set([o.id]); workChange(() => L.push(o)); focus(`[data-venpick="wo:${L.length - 1}"]`);
    }
    else if (d.wofrom) openBuyPick('boq', at('wofrom'));
    else if (d.wobuy) { const o = at('wobuy'); busy(() => openWoBuys(o)); }
    else if (d.wolib) { const o = at('wolib'); busy(async () => { await loadMats(); openBuyPick('lib', o); }); }
    else if (d.woitem) { const o = at('woitem'); workChange(() => o.items.push({ id: newId(), name: '', spec: '', qty: 0, unit: 'nos', rate: 0 })); focus(`[data-wi="${d.woitem}:${o.items.length - 1}:name"]`); }
    else if (d.widel) workChange(() => at('widel').items.splice(sub('widel'), 1));
    else if (d.wostage) { const o = at('wostage'); workChange(() => o.stages.push({ name: '', pct: Math.max(0, round2(100 - stageSum(o))) })); focus(`[data-ws="${d.wostage}:${o.stages.length - 1}:name"]`); }
    else if (d.wsdel) workChange(() => at('wsdel').stages.splice(sub('wsdel'), 1));
    else if (d.woissue) issueOrder(at('woissue'));
    else if (d.wodone) workChange(() => { at('wodone').state = 'done'; });
    else if (d.wocancel) { const o = at('wocancel'); if (confirm(`Cancel ${orderNo(o)}? Tell the vendor yourself; nothing is sent.${o.paysAdded ? ' Its vendor payments stay on the Payments tab; delete them there if they aren’t needed.' : ''}`)) workChange(() => { o.state = 'cancelled'; }); }
    else if (d.worev) { const o = at('worev'); workChange(() => { o.rev = (+o.rev || 0) + 1; o.state = 'draft'; o.date = todayISO; }); toast(`Now ${orderNo(o)}, a draft you can change.${o.paysAdded ? ' Once it is issued again, press Update vendor payments to bring its payments in line.' : ''}`); }
    else if (d.wodel) { const o = at('wodel'); if (confirm(`Delete ${orderNo(o)}?`)) workChange(() => L.splice(L.indexOf(o), 1)); }
    else if (d.wopays) {
      const o = at('wopays'); let msg = '';
      workChange(() => { msg = woPays(o); });
      toast(msg);
    }
    else if (d.wopdf) { if (!window.UASReport.workOrder(at('wopdf'), orderNo(at('wopdf')))) toast('The PDF tab was blocked. Allow pop-ups for this site and try again.'); }
  });

  /* the Materials screen */
  const MAT_TYPES = ['Tiles and stone', 'Laminate and veneer', 'Plywood and board', 'Hardware', 'Lights', 'Electrical', 'Sanitary and CP', 'Paint', 'Glass', 'Fabric', 'Furniture', 'Appliances'];
  const matSub = m => [m.brand, m.code, m.size].filter(Boolean).join(' · ');
  const matText = m => [m.name, m.cat, m.brand, m.code, m.size, m.vendor, m.note].join(' ').toLowerCase();
  const matBox = $('matDialog'), matForm = $('matForm');
  // the price per piece and per measure (sq ft, rft, kg…), when what each one is is known
  const matPerText = m => {
    const per = +m.per || 0, price = +m.price || 0, pack = packOf(m), pu = puOf(m);
    if (!per) return '';
    if (!price) return `One ${pack} is ${num(per)} ${pu}.`;
    return sameU(m.unit, pack) ? `One ${pack} is ${num(per)} ${pu}, so ${rupees2(price / per)} per ${pu}.` : `${rupees2(price * per)} per ${pack} of ${num(per)} ${pu}.`;
  };
  const matPerNote = () => {
    const f = matForm.elements, t = matPerText({ per: f.per.value, price: f.price.value, unit: f.unit.value, pack: f.pack.value, pu: f.pu.value });
    $('matPerNote').textContent = t; $('matPerNote').hidden = !t;
  };
  matForm.addEventListener('input', matPerNote);
  // the size typed: work out the area of one in sq ft, unless "each one is" is filled in already
  matForm.elements.size.addEventListener('change', () => {
    const E = matForm.elements, a = sizeArea(E.size.value);
    if (a && !+E.per.value) { E.per.value = a; E.pu.value = 'sq ft'; matPerNote(); }
  });
  const matFields = () => [...matForm.elements].filter(el => el.name);
  let matCur = null, matPhoto = ''; // the material being edited (null: a new one), and the photo on the form
  function drawMats() {
    const words = $('matSearch').value.toLowerCase().split(/\s+/).filter(Boolean), cats = [...new Set(mats.map(m => m.cat).filter(Boolean))].sort(), was = $('matCat').value;
    $('matCat').innerHTML = `<option value="">All types</option>${cats.map(c => `<option${c === was ? ' selected' : ''}>${esc(c)}</option>`).join('')}`;
    const cat = $('matCat').value, hits = mats.filter(m => (!cat || m.cat === cat) && words.every(w => matText(m).includes(w))).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    $('matList').innerHTML = hits.map(m => `
      <article class="ad-card ad-mat">
        <div class="ad-mat-pic">${m.photo && PH(m.photo) ? `<img src="${esc(PH(m.photo))}" alt="" loading="lazy">` : '<i class="fa-solid fa-swatchbook"></i>'}</div>
        <div><h3>${esc(m.name)}</h3><p>${esc([m.cat, matSub(m)].filter(Boolean).join(' · '))}</p>${m.note ? `<p>${esc(m.note)}</p>` : ''}</div>
        <div class="ad-num"><span>${esc(m.vendor || 'No vendor yet')}</span>${m.phone ? `<a href="tel:${esc(m.phone.replace(/[^\d+]/g, ''))}">${esc(m.phone)}</a>` : ''}${+m.lead ? `<span>${+m.lead} days to deliver</span>` : ''}</div>
        <div class="ad-num">Buying price<b>${rupees(m.price)} / ${esc(m.unit)}</b>${+m.gst ? `<span>plus ${+m.gst}% GST</span>` : ''}${matPerText(m) ? `<span>${esc(matPerText(m))}</span>` : ''}</div>
        <div class="ad-actions">${safeLink(m.link) ? `<a class="ad-btn ghost small" href="${esc(safeLink(m.link))}" target="_blank" rel="noopener">Website</a>` : ''}<button class="ad-btn ghost small" data-matcopy="${esc(m.id)}" type="button" aria-label="Copy ${esc(m.name)}"><i class="fa-solid fa-copy"></i> Copy</button><button class="ad-btn small" data-matedit="${esc(m.id)}" type="button"><i class="fa-solid fa-pen"></i> Edit</button></div>
      </article>`).join('') || `<p class="pt-empty">${mats.length ? 'No material matches.' : 'No materials yet. Add the ones the studio uses often, such as tiles, laminates, hardware and lights.'}</p>`;
  }
  $('openMats').addEventListener('click', () => busy(async () => { await loadMats(); $('matSearch').value = ''; $('matCat').innerHTML = ''; drawMats(); showView('matView'); loadVens(); }));
  $('matSearch').addEventListener('input', drawMats);
  $('matCat').addEventListener('change', drawMats);
  const matSay = msg => { $('matError').textContent = msg; $('matError').hidden = !msg; }; // the page's own messages sit behind an open dialog
  const showMatPhoto = () => {
    const src = matPhoto && PH(matPhoto);
    $('matPic').innerHTML = src ? `<img src="${esc(src)}" alt="Photo of the material">` : '<i class="fa-solid fa-swatchbook"></i>';
    $('matNoPic').hidden = !matPhoto;
  };
  function venList() {
    const sel = $('matVendor'), was = sel.value;
    venBuild(); sel.innerHTML = venOpts(); sel.value = was;
  }
  const venNewBox = () => { const on = $('matVendor').value === VEN_NEW; $('matVenNewBox').hidden = !on; if (!on) $('matVenNew').value = ''; };
  $('matVendor').addEventListener('change', () => {
    matSay('');
    venNewBox();
    matForm.elements.phone.value = (vens.get($('matVendor').value) || {}).phone || '';
    if ($('matVendor').value === VEN_NEW) $('matVenNew').focus();
  });
  // a "new" vendor who is already on the list: use that entry
  $('matVenNew').addEventListener('change', () => {
    const k = venKey($('matVenNew').value), v = vens.get(k), tel = matForm.elements.phone;
    if (!v) return;
    $('matVendor').value = k; venNewBox(); tel.value = tel.value.trim() || v.phone;
    matSay(`${v.name} is already on the list, so it is selected.`);
  });
  function editMat(m) {
    matCur = m; matPhoto = (m && m.photo) || '';
    matForm.reset(); matSay(''); venList();
    $('matTitle').textContent = m ? 'Edit material' : 'Add a material';
    $('matDel').hidden = $('matCopy').hidden = !m;
    if (m) matFields().forEach(el => { el.value = el.type === 'number' ? +m[el.name] || '' : el.name === 'vendor' ? venKey(m.vendor) : m[el.name] ?? ''; });
    venNewBox(); matPerNote();
    $('matCats').innerHTML = [...new Set([...mats.map(x => x.cat).filter(Boolean), ...MAT_TYPES])].map(c => `<option value="${esc(c)}">`).join('');
    showMatPhoto(); matBox.showModal(); matForm.elements.name.focus();
  }
  $('matAdd').addEventListener('click', () => editMat(null));
  // a copy: the form keeps what is in it (with any changes not yet saved) and saves as a new material
  function copyMat() {
    const f = matForm.elements.name;
    matCur = null; matSay('');
    $('matTitle').textContent = 'Copy of a material'; $('matDel').hidden = $('matCopy').hidden = true;
    f.value = `${f.value.trim()} (copy)`.trim(); f.focus(); f.select();
  }
  $('matList').addEventListener('click', e => {
    const b = e.target.closest('[data-matedit], [data-matcopy]');
    if (!b) return;
    editMat(mats.find(m => m.id === (b.dataset.matedit || b.dataset.matcopy)));
    if (b.dataset.matcopy) copyMat();
  });
  $('matCopy').addEventListener('click', copyMat);
  $('matClose').addEventListener('click', () => matBox.close());
  $('matFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { matPhoto = await shrink(f); matSay(''); showMatPhoto(); } catch (x) { matSay(`${f.name} isn't a photo the browser can read.`); }
  });
  $('matNoPic').addEventListener('click', () => { matPhoto = ''; showMatPhoto(); });
  // save the changed library; if that fails, the screen keeps what is on the server
  const writeMats = (next, dropPhoto, done) => busy(async () => {
    matSay('');
    try {
      const list = await next();
      matsVer = await DB.saveStudioFile(MATS, { items: list }, matsVer);
      mats = list; drawMats(); matBox.close(); toast(done);
    } catch (x) { matSay(x.message || 'Something went wrong. Please try again.'); return; }
    const gone = dropPhoto();
    if (gone && !mats.some(m => m.photo === gone)) await DB.removeFiles({ photos: [gone] }); // a copy can share the photo
  });
  matForm.addEventListener('submit', e => {
    e.preventDefault();
    const old = matCur, v = { id: old ? old.id : newId() };
    matFields().forEach(el => { v[el.name] = el.type === 'number' ? Math.max(0, +el.value || 0) : el.value.trim(); });
    if (!v.name) { matSay('Give the material a name.'); matForm.elements.name.focus(); return; }
    v.unit = v.unit || 'nos';
    if (v.vendor === VEN_NEW) {
      v.vendor = $('matVenNew').value.trim().replace(/\s+/g, ' ');
      if (!v.vendor) { matSay('Enter the new vendor’s name.'); $('matVenNew').focus(); return; }
    } else v.vendor = v.vendor ? vens.get(v.vendor).name : '';
    // a corrected number: the vendor's other materials can take it too, so the list fills in the right one
    const same = v.vendor && v.phone ? mats.filter(m => m.id !== v.id && venKey(m.vendor) === venKey(v.vendor) && String(m.phone || '').trim() !== v.phone) : [];
    const all = same.length && confirm(`Use ${v.phone} for ${v.vendor} in ${same.length === 1 ? 'the other material' : `the ${same.length} other materials`} from them too?`);
    writeMats(async () => {
      if (matPhoto.startsWith('data:')) matPhoto = await DB.uploadPhoto('studio-library', matPhoto);
      v.photo = matPhoto;
      const list = all ? mats.map(m => (same.includes(m) ? { ...m, phone: v.phone } : m)) : mats;
      return old ? list.map(m => (m.id === v.id ? v : m)) : [...list, v];
    }, () => (old && old.photo !== v.photo ? old.photo : ''), 'Material saved.');
  });
  $('matDel').addEventListener('click', () => {
    const m = matCur;
    if (confirm(`Delete “${m.name}” from the library? Purchases already made from it stay as they are.`)) writeMats(async () => mats.filter(x => x !== m), () => m.photo, 'Material deleted.');
  });

  /* ---------- Selections: the client chooses between 2 to 4 options (supabase/selections.sql) ---------- */
  // cur.selections: { id, round, room, item, note, by, on, show, opts: [{ id, name, note, diff, photo }] }. Only those marked
  // "Client sees" go into the project's row; the rest stay in its private file (portal-db.js). A choice is a row of its own
  // in the database (cur.choices) and locks the selection; "Ask again" starts the next round
  let slOpen = new Set(), slMats = null; // slMats: null = the material library isn't read yet
  const SL_MAX = 4;
  const slPick = (pr, s) => window.portalPick(pr, s);
  const slBad = s => (!String(s.item || '').trim() ? 'Type what is being chosen.' : s.opts.length < 2 ? 'Add at least 2 options.' : s.opts.some(o => !String(o.name || '').trim()) ? 'Give every option a name.' : '');
  const slSub = s => esc([s.room, `${s.opts.length} option${s.opts.length === 1 ? '' : 's'}`, s.by && `decide by ${fmtDate(s.by)}`].filter(Boolean).join(' · '));
  const slChip = s => {
    const p = slPick(cur, s);
    return chipOf(p ? { k: 'good', i: 'fa-circle-check', t: `Chosen: ${p.name}` } : !s.show ? { k: 'idle', i: 'fa-eye-slash', t: 'Only the studio sees it' }
      : s.by && s.by < todayISO ? { k: 'bad', i: 'fa-triangle-exclamation', t: `Was due ${fmtDate(s.by)}` } : { k: 'warn', i: 'fa-clock', t: 'Waiting for the client' });
  };
  function slRow(s, i) {
    const p = slPick(cur, s), open = slOpen.has(s.id), name = esc(s.item || 'selection'), off = p ? ' disabled' : '';
    const old = (cur.choices || []).filter(c => c.selection_id === s.id && c.round < (s.round || 1));
    const f = (k, label, v, attrs = '', cls = '') => `<label class="ad-buy-f${cls}"><span>${label}</span><input class="ad-in" data-sl="${i}:${k}" value="${esc(v ?? '')}" ${attrs}${off}></label>`;
    return `
      <div class="ad-group ad-buy ad-sl">
        <div class="ad-buy-head">
          <button class="ad-icon" data-slopen="${i}" type="button" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${name}"><i class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></i></button>
          <div class="ad-buy-name"><b data-slname="${i}">${esc(s.item || 'New selection')}</b><small data-slsub="${i}">${slSub(s)}</small></div>
          <span data-bychip data-slchip="${i}">${slChip(s)}</span>
          <button class="ad-icon del" data-sldel="${i}" type="button" aria-label="Delete ${name}"><i class="fa-solid fa-trash"></i></button>
        </div>
        ${!open ? '' : `
        ${p ? `<div class="ad-sl-done"><p><b>${esc(p.name)}</b>, chosen by ${esc(p.by)} on ${esc(apWhen(p.at))}.</p>${p.note ? `<p>Comment: ${esc(p.note)}</p>` : ''}
          <p class="ad-hint">The options are locked, so they stay as the client saw them. “Ask again” unlocks them for a new choice; this one stays on record.</p>
          <button class="ad-btn ghost small" data-slagain="${i}" type="button"><i class="fa-solid fa-rotate-left"></i> Ask again</button></div>` : ''}
        ${old.length ? `<p class="ad-hint">Earlier: ${old.map(c => `${esc(window.portalPickOf(c).name)}, ${esc(apWhen(c.chosen_at))}`).join('; ')}.</p>` : ''}
        <div class="ad-buy-form">
          ${f('item', 'What is being chosen', s.item, 'placeholder="e.g. Flooring marble" maxlength="100"', ' two')}
          ${f('room', 'Room', s.room, 'placeholder="e.g. Living room" list="slRooms" maxlength="60" autocomplete="off"')}
          ${f('by', 'Decide by', s.by, 'type="date"')}
          ${f('note', 'Note for the client (optional)', s.note, 'maxlength="300"', ' wide')}
        </div>
        <div class="ad-sl-opts">${s.opts.map((o, k) => `
          <fieldset class="ad-sl-opt"><legend>Option ${k + 1}</legend>
            <div class="ad-sl-pic">${o.photo && PH(o.photo) ? `<img src="${esc(PH(o.photo))}" alt="Photo of option ${k + 1}">` : '<i class="fa-regular fa-image" aria-hidden="true"></i>'}</div>
            ${p ? '' : `<label class="ad-btn ghost small ad-file"><i class="fa-solid fa-camera"></i> ${o.photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" data-slphoto="${i}:${k}" aria-label="Photo of option ${k + 1}"></label>`}
            <label class="ad-buy-f"><span>Name</span><input class="ad-in" data-slo="${i}:${k}:name" value="${esc(o.name)}" maxlength="80" placeholder="e.g. Beige travertine"${off}></label>
            <label class="ad-buy-f"><span>Description</span><input class="ad-in" data-slo="${i}:${k}:note" value="${esc(o.note)}" maxlength="200"${off}></label>
            <label class="ad-buy-f"><span>Price difference before GST (₹)</span><input class="ad-in" type="number" step="any" data-slo="${i}:${k}:diff" value="${esc(o.diff ?? '')}" placeholder="Not shown"${off}></label>
            ${p || s.opts.length <= 2 ? '' : `<button class="ad-link" data-slodel="${i}:${k}" type="button">Remove option ${k + 1}</button>`}
          </fieldset>`).join('')}</div>
        ${p ? '' : `<div class="ad-btn-row">
          ${s.opts.length < SL_MAX ? `<button class="ad-btn ghost small" data-sloadd="${i}" type="button"><i class="fa-solid fa-plus"></i> Add an option</button>` : ''}
          ${(slMats || []).length ? `<select class="ad-in ad-sl-lib" data-sllib="${i}" aria-label="Fill an option from the material library"><option value="">Fill an option from Materials…</option>${slMats.map(m => `<option value="${esc(m.id)}">${esc([m.name, m.brand, m.code].filter(Boolean).join(', '))}</option>`).join('')}</select>` : ''}
        </div>
        <div class="ad-btn-row ad-wk-ticks"><label><input type="checkbox" data-slshow="${i}"${s.show ? ' checked' : ''}> Client sees</label><span class="ad-hint">The client can choose once you tick this and press Save.</span></div>`}`}
      </div>`;
  }
  function tabSelections() {
    const L = cur.selections = cur.selections || [];
    if (!slMats) { slMats = []; loadMats().then(() => { slMats = mats; if (tab === 'selections' && cur && !$('edPanel').contains(document.activeElement)) renderEditor(); }).catch(() => { slMats = null; }); }
    $('edPanel').innerHTML = `
      <h2>Selections</h2>
      <p class="ad-hint">Give the client 2 to 4 options for a material, light or fitting. They compare the photos, choose one and sign with their name. A price difference is shown only if you type it: 0 shows as “No extra cost”, and a minus amount is a saving.</p>
      ${data.choicesOff ? '<p class="ad-warn"><i class="fa-solid fa-circle-exclamation"></i><span>Clients can’t see selections yet. In Supabase → SQL Editor, run the file <code>supabase/selections.sql</code> once, then refresh this page. You can prepare selections meanwhile.</span></p>' : ''}
      ${L.map(slRow).join('') || '<p class="pt-empty">No selections yet.</p>'}
      <datalist id="slRooms">${[...new Set([...cur.rooms.map(r => r.name), ...L.map(s => s.room)].filter(Boolean))].map(r => `<option value="${esc(r)}">`).join('')}</datalist>
      <div class="ad-btn-row"><button class="ad-btn small" id="slAdd" type="button"><i class="fa-solid fa-plus"></i> Add a selection</button></div>`;
  }
  const slOpt = () => ({ id: newId(), name: '', note: '', diff: null, photo: '' });
  const slAt = v => { const [i, k, f] = v.split(':'), s = cur.selections[+i]; return { i: +i, s, k, f, o: s.opts[+k] }; };
  const slDrop = o => { if (o.photo) cur.removed.photos.push(o.photo); };
  $('edPanel').addEventListener('input', e => {
    const d = e.target.dataset, v = e.target.value;
    if (d.sl) {
      const { i, s, k } = slAt(d.sl); s[k] = v; setDirty(true);
      document.querySelector(`[data-slname="${i}"]`).textContent = s.item || 'New selection';
      document.querySelector(`[data-slsub="${i}"]`).innerHTML = slSub(s); document.querySelector(`[data-slchip="${i}"]`).innerHTML = slChip(s);
    } else if (d.slo) { const { o, f } = slAt(d.slo); o[f] = f === 'diff' ? (v === '' ? null : +v) : v; setDirty(true); }
  });
  $('edPanel').addEventListener('change', async e => {
    const el = e.target, d = el.dataset;
    if (d.slshow) {
      const { s } = slAt(d.slshow), bad = el.checked && slBad(s);
      if (bad) { el.checked = false; toast(bad); return; }
      restructure(() => { s.show = el.checked; if (s.show) s.on = todayISO; });
    } else if (d.slphoto && el.files[0]) {
      const { o } = slAt(d.slphoto), f = el.files[0];
      let src; try { src = await shrink(f); } catch (x) { toast(`${f.name} isn't a photo the browser can read`); return; }
      await busy(async () => { const path = await DB.uploadPhoto(cur.id, src); restructure(() => { slDrop(o); o.photo = path; }); });
    } else if (d.sllib && el.value) {
      const { s } = slAt(d.sllib), m = slMats.find(x => x.id === el.value);
      let o = s.opts.find(x => !x.name.trim() && !x.photo);
      if (!o && s.opts.length >= SL_MAX) { el.value = ''; toast(`A selection can have up to ${SL_MAX} options.`); return; }
      await busy(async () => {
        const photo = m.photo ? await DB.copyPhoto(m.photo, cur.id) : '';
        restructure(() => { if (!o) s.opts.push(o = slOpt()); Object.assign(o, { name: m.name || '', note: [m.brand, m.code].filter(Boolean).join(', '), photo }); });
      });
    }
  });
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, focus = q => { const el = document.querySelector(q); if (el) el.focus(); };
    if (b.id === 'slAdd') { restructure(() => { const s = { id: newId(), round: 1, room: '', item: '', note: '', by: '', show: false, opts: [slOpt(), slOpt()] }; cur.selections.push(s); slOpen.add(s.id); }); focus(`[data-sl="${cur.selections.length - 1}:item"]`); }
    else if (d.slopen) { const { s } = slAt(d.slopen); if (!slOpen.delete(s.id)) slOpen.add(s.id); renderEditor(); focus(`[data-slopen="${d.slopen}"]`); }
    else if (d.sloadd) { const { s, i } = slAt(d.sloadd); restructure(() => s.opts.push(slOpt())); focus(`[data-slo="${i}:${s.opts.length - 1}:name"]`); }
    else if (d.slodel) { const { s, k, o } = slAt(d.slodel); restructure(() => { slDrop(o); s.opts.splice(+k, 1); }); }
    else if (d.slagain) { const { s } = slAt(d.slagain); if (confirm(`Ask the client to choose “${s.item}” again? Their earlier choice stays on record.`)) restructure(() => { s.round = (s.round || 1) + 1; s.on = todayISO; }); }
    else if (d.sldel) { const { s, i } = slAt(d.sldel); if (confirm(`Delete the selection “${s.item || 'New selection'}”?${s.show ? ' The client won’t see it any more once you Save.' : ''}`)) restructure(() => { s.opts.forEach(slDrop); cur.selections.splice(i, 1); }); }
  });

  /* ---------- Site updates ---------- */
  let draftPhotos = [];
  const GP = window.UASGooglePhotos;
  function tabUpdates() {
    const stages = cur.stages.map(s => s.name).filter(Boolean);
    const list = [...cur.updates].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    $('edPanel').innerHTML = `
      <h2>Site updates</h2>
      <p class="ad-hint">Post what happened on site, with photos. The client sees the newest first.</p>
      <form class="ad-upd-form" id="updForm">
        <div class="ad-form">
          <label class="pt-field"><span>Date</span><input type="date" name="date" value="${todayISO}" required></label>
          <label class="pt-field"><span>Stage</span><select name="stage">${stages.map(s => `<option>${esc(s)}</option>`).join('')}<option value="">General</option></select></label>
          <label class="pt-field full"><span>What happened</span><textarea name="note" required placeholder="e.g. Living room tiles laid; kitchen platform fixed tomorrow."></textarea></label>
          <div class="full">
            <label class="ad-btn ghost small ad-file"><i class="fa-solid fa-camera"></i> Add photos<input type="file" id="updPhotos" accept="image/*" multiple></label>
            ${GP && GP.on ? '<button class="ad-btn ghost small" id="updGoogle" type="button"><i class="fa-solid fa-images"></i> Choose from Google Photos</button>' : ''}
            <div class="ad-thumbs" id="draftThumbs" style="margin-top:10px"></div>
          </div>
          <div class="full"><button class="ad-btn" type="submit"><i class="fa-solid fa-paper-plane"></i> Post update</button></div>
        </div>
      </form>
      ${list.length ? list.map(u => `
        <article class="ad-upd">
          <div class="up-date">${fmtDate(u.date)}</div>
          <div>
            <p class="up-stage">${esc(u.stage || 'General')}</p>
            <p class="up-note">${esc(u.note)}</p>
            ${(u.photos || []).length ? `<div class="up-photos">${u.photos.map(src => `<a href="${esc(PH(src))}" target="_blank" rel="noopener"><img src="${esc(PH(src))}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
          </div>
          <div><button class="ad-icon del" data-delupd="${esc(DB.updateKey(u))}" type="button" aria-label="Delete update"><i class="fa-solid fa-trash"></i></button></div>
        </article>`).join('') : '<p class="pt-empty">No updates yet.</p>'}`;
    drawDraft();
  }
  const drawDraft = () => {
    const box = $('draftThumbs');
    if (box) box.innerHTML = draftPhotos.map((src, k) => `<figure><img src="${src}" alt=""><button type="button" data-undraft="${k}" aria-label="Remove photo">✕</button></figure>`).join('');
  };
  // Shrink photos before uploading them (quicker uploads, and the free storage lasts longer)
  const shrink = file => new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not an image')); };
    img.src = url;
  });

  /* ---------- Drawings ---------- */
  const DW_CATS = ['Architectural', 'Structural', 'Electrical', 'Plumbing & drainage', 'Interior', 'Landscape', 'Approvals', 'Other'];
  const DW_MAX = 50 * 1024 * 1024; // the free plan's limit per file
  // the tab shows drawings or 3D views. Both are in cur.drawings; a 3D view has is3d, and thumb: a small picture stored beside its file
  const VIEW_CATS = ['Exterior', 'Living room', 'Dining', 'Kitchen', 'Master bedroom', 'Bedroom', 'Bathroom', 'Balcony', 'Terrace', 'Office', 'Landscape'];
  let dwSeg = 'drawings';
  const dwDrafts = { drawings: { cat: '', rev: 'R0', date: todayISO }, views: { cat: '', rev: 'R0', date: todayISO } }; // the upload settings, kept between uploads
  const in3d = () => dwSeg === 'views', dwIn = seg => cur.drawings.filter(d => !!d.is3d === (seg === 'views'));
  const dwWord = n => `${n} ${in3d() ? '3D view' : 'drawing'}${n === 1 ? '' : 's'}`;
  const dwFiles = d => [d.file, d.thumb].filter(Boolean);
  const getDrawing = dw => busy(async () => { const a = document.createElement('a'); a.href = await DB.drawingUrl('staff', dw, true); document.body.appendChild(a); a.click(); a.remove(); });
  // DWG and DXF drawings open on the page (cad-viewer/open.js)
  const openCad = d => window.UASCad.open(d, { blob: () => DB.drawingBlob('staff', d), get: () => getDrawing(d), help: 'Download it and check that it opens in AutoCAD.' });
  const dwThumbs = new Map(); // path of a small picture -> the link to show it
  async function showThumbs() {
    const boxes = [...document.querySelectorAll('[data-thumb]')], need = [...new Set(boxes.map(b => b.dataset.thumb))].filter(p => !dwThumbs.has(p));
    try { if (need.length) Object.entries(await DB.drawingLinks('staff', need)).forEach(([p, u]) => dwThumbs.set(p, u)); } catch (x) { console.warn(x); }
    boxes.forEach(b => { const u = dwThumbs.get(b.dataset.thumb); if (u) { b.src = u; b.hidden = false; } });
  }
  // a 3D view as it is stored: a picture over 4 MB is saved again as a JPG of the same size in pixels, and every picture gets a small copy for the gallery
  async function viewFiles(f) {
    if (!/^image\//.test(f.type)) return { file: f };
    const url = URL.createObjectURL(f), img = new Image();
    try {
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error(`${f.name} could not be read as a picture`)); img.src = url; });
      const jpg = async (max, q, name) => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
        return b && new File([b], name, { type: 'image/jpeg' });
      };
      const base = f.name.replace(/\.[^.]+$/, ''), small = f.size > 4 * 1024 * 1024 && f.type !== 'image/gif' ? await jpg(Infinity, .9, `${base}.jpg`) : null;
      return { file: small && small.size < f.size * .8 ? small : f, thumb: await jpg(900, .8, `thumb-${base}.jpg`) };
    } finally { URL.revokeObjectURL(url); }
  }
  const fileSize = n => (window.UASReport ? window.UASReport.size(n) : '');
  // the type is typed freely; the datalist only suggests, including types already used in this project
  const catList = () => [...new Set([...(in3d() ? [...cur.rooms.map(r => String(r.name || '').trim()).filter(Boolean), ...VIEW_CATS] : DW_CATS), ...dwIn(dwSeg).map(d => (d.cat || '').trim()).filter(Boolean)])].map(c => `<option value="${esc(c)}">`).join('');
  function tabDrawings() {
    const v3 = in3d(), dwDraft = dwDrafts[dwSeg], one = v3 ? '3D view' : 'drawing', catName = v3 ? 'Room or view' : 'Type';
    const list = cur.drawings.map((d, i) => ({ d, i })).filter(({ d }) => !!d.is3d === v3).sort((a, b) => (a.d.cat || '').localeCompare(b.d.cat || '') || (b.d.date || '').localeCompare(a.d.date || '')), sel = selecting('drawings');
    $('edPanel').innerHTML = `
      <h2>Drawings and 3D views</h2>
      <div class="ad-seg" role="tablist" aria-label="Drawings or 3D views">${[['drawings', 'Drawings'], ['views', '3D views']].map(([k, l]) => `<button type="button" role="tab" data-dwseg="${k}" aria-selected="${k === dwSeg}">${l}${dwIn(k).length ? ` (${dwIn(k).length})` : ''}</button>`).join('')}</div>
      ${v3 ? `<p class="ad-hint">Upload renders and 3D views as pictures (JPG, PNG, WebP) or PDFs, up to 50 MB each. The client sees them as a picture gallery once you click Save. Pictures over 4 MB are saved as JPG, at the same size in pixels, so the free storage (about 1 GB in all) lasts longer.</p>` : `<p class="ad-hint">Upload the drawings the client should have: PDFs, CAD files (DWG, DXF) or images, up to 50 MB each. The eye button opens a DWG or DXF here. The client can view and download them, one by one or all together. New drawings reach the client when you click Save. The free storage holds about 1 GB in all, so PDFs are best for large sets.</p>`}
      <div class="ad-form ad-dw-up">
        <label class="pt-field"><span>${v3 ? 'Room or view' : 'Type of drawing'}</span><input data-dwd="cat" value="${esc(dwDraft.cat)}" list="dwCats" placeholder="${v3 ? 'e.g. Living room' : 'Type, e.g. Structural'}" autocomplete="off"></label>
        <datalist id="dwCats">${catList()}</datalist>
        <label class="pt-field"><span>Revision</span><input data-dwd="rev" value="${esc(dwDraft.rev)}" placeholder="e.g. R1"></label>
        <label class="pt-field"><span>Date</span><input type="date" data-dwd="date" value="${esc(dwDraft.date)}"></label>
        <div class="pt-field"><span>Files</span>
          <label class="ad-btn small ad-file"><i class="fa-solid fa-upload"></i> ${v3 ? 'Choose 3D views to upload' : 'Choose files to upload'}<input type="file" id="dwFiles" multiple${v3 ? ' accept=".jpg,.jpeg,.png,.webp,.gif,.pdf"' : ''}></label>
        </div>
      </div>
      ${sel ? '' : selBar('drawings')}
      ${list.length ? `<div class="ad-table-wrap"><table class="ad-table ad-pay ad-dw-list">
        <thead><tr><th>${v3 ? 'Name' : 'Drawing name'}</th><th>${catName}</th><th>Rev</th><th>Date</th><th>File</th><th></th></tr></thead>
        <tbody>${list.map(({ d, i }) => `
          <tr>
            <td class="wide" data-l="${v3 ? 'Name' : 'Drawing name'}">${sel ? `<div class="ad-selcell">${selTick('drawings', i, d, d.name || `this ${one}`)}` : ''}<input class="w-name" data-dw="${i}:name" value="${esc(d.name)}" aria-label="Name of the ${one}">${sel ? '</div>' : ''}</td>
            <td class="wide" data-l="${catName}"><input class="w-cat" data-dw="${i}:cat" value="${esc(d.cat || '')}" list="dwCats" aria-label="${v3 ? catName : 'Type of drawing'}" autocomplete="off"></td>
            <td data-l="Revision"><input class="w-unit" data-dw="${i}:rev" value="${esc(d.rev)}" aria-label="Revision"></td>
            <td data-l="Date"><input type="date" data-dw="${i}:date" value="${esc(d.date || '')}" aria-label="Date"></td>
            <td class="ad-dw-file" data-l="File">${d.thumb ? `<img class="ad-dw-thumb" data-thumb="${esc(d.thumb)}" alt="" hidden>` : ''}${esc(d.fname || '')}<small>${esc(fileSize(d.size))}${d.file ? '' : ' · sample, no file'}</small></td>
            <td class="btns"><div class="ad-row-btns">
              ${d.file && window.UASCad.is(d) ? `<button class="ad-icon" data-dwcad="${i}" type="button" aria-label="Open ${esc(d.name)}" title="Open the drawing here"><i class="fa-regular fa-eye"></i></button>` : ''}
              ${d.file ? `<button class="ad-icon" data-dwopen="${i}" type="button" aria-label="Download ${esc(d.name)}" title="Download"><i class="fa-solid fa-download"></i></button>` : ''}
              <button class="ad-icon del" data-deldw="${i}" type="button" aria-label="Delete ${one}"><i class="fa-solid fa-trash"></i></button>
            </div></td>
          </tr>`).join('')}
        </tbody></table></div>` : `<p class="pt-empty">No ${one}s yet.</p>`}
      ${sel ? selBar('drawings') : ''}`;
    if (v3) showThumbs();
  }

  /* ---------- Editing: typed changes update the working copy ---------- */
  $('edPanel').addEventListener('input', e => {
    const el = e.target, v = el.value;
    if (el.dataset.d !== undefined) {
      cur.project[el.dataset.d] = v;
      if (el.dataset.d === 'title') $('edTitle').textContent = v || 'Untitled project';
      if (el.dataset.d === 'type' && isUsualSchedule(cur.payments) && !sameAsUsual(cur.payments, v)) {
        cur.payments = payTemplate(v);
        toast(`Payment schedule set to the usual ${TYPES[v].label.toLowerCase()} instalments. Change it in Payments.`);
      }
    }
    else if (el.dataset.cgst !== undefined) {
      const g = upper(v);
      cur.project.billing = { ...cur.project.billing, gstin: g };
      if (gstinOk(g)) cur.project.billing.state = g.slice(0, 2); // a GST number starts with its state's code
      $('cgstBad').hidden = !cgstBad();
    }
    else if (el.dataset.lmode) {
      cur.loginMode = el.dataset.lmode;
      if (cur.loginMode === 'existing') {
        // the client whose name is already typed, if there is just one; otherwise it is chosen from the list
        const q = venKey(cur.project.client), hits = q ? cliOthers().filter(c => venKey(cliName(c)) === q) : [];
        if (hits.length === 1) { cliPick(hits[0]); document.querySelector('[data-lsel]').focus(); return; }
        cur.login = { username: '', password: '' };
      } else {
        const own = clientOf(cur.loginOwn);
        cliFill(null);
        cur.login = own ? { username: own.username, password: '' }
          : { username: slug(cur.project.title || '').slice(0, 20) || `client${Math.floor(100 + Math.random() * 900)}`, password: randomPass() };
      }
      setDirty(true); renderEditor(); return;
    }
    else if (el.dataset.lsel !== undefined) {
      if (v) { cliPick(clientOf(v)); document.querySelector('[data-lsel]').focus(); }
      return;
    }
    else if (el.dataset.l !== undefined) cur.login[el.dataset.l] = v.trim();
    else if (el.dataset.st) {
      const [i, f] = el.dataset.st.split(':'), s = cur.stages[+i];
      s.actual = s.actual || [null, null];
      if (f === 'name') s.name = v;
      else if (f === 'progress') s.progress = Math.max(0, Math.min(100, +v || 0));
      else if (f === 'ps') s.planned[0] = v || null; else if (f === 'pe') s.planned[1] = v || null;
      else if (f === 'as') s.actual[0] = v || null; else if (f === 'ae') s.actual[1] = v || null;
    }
    else if (el.dataset.dwd) { dwDrafts[dwSeg][el.dataset.dwd] = v; return; } // upload settings, not the project
    else if (el.dataset.dw) { const [i, f] = el.dataset.dw.split(':'); cur.drawings[+i][f] = f === 'date' ? v || null : v; }
    else if (el.dataset.bg !== undefined) cur.boqDraft[+el.dataset.bg].group = v;
    else if (el.dataset.bsn) nodeAt(el.dataset.bsn).name = v;
    else if (el.dataset.bi) {
      const [path, i, c] = el.dataset.bi.split(':'), list = nodeAt(path).items, ci = +c;
      list[+i][ci] = ci === 0 || ci === 2 ? v : (ci === 4 ? Math.max(0, Math.min(100, +v || 0)) : (v === '' ? 0 : +v));
      // "% done" needs no approval: it goes to the BOQ the client sees straight away (on Save)
      if (ci === 4) { const live = byId(cur.boq, list[+i][5]); if (live) live[4] = list[+i][4]; }
      const put = (k, n) => { const e = document.querySelector(`[data-calc="${k}"]`); if (e) e.textContent = rupees(n); };
      put(`i${path}:${i}`, amt(list[+i]));
      // the totals of the sub-group the item is in, and of every sub-group and group around it
      path.split('.').forEach((_, d, a) => { const p = a.slice(0, d + 1).join('.'); put(`n${p}`, sumOf(nodeAt(p))); });
      showBoqTotals(); drawSel();
    }
    else if (el.dataset.gst !== undefined) {
      cur.project.gst = v === '' ? null : Math.max(0, +v || 0); showBoqTotals();
      if (tab === 'payments' && paySeg === 'contract') {
        balancePays('payments');
        const h = document.querySelector('.ad-sch th:nth-child(4)'), gp = totals(cur).gstPct; if (h) h.textContent = gp ? `GST ${gp}%` : 'GST';
      }
    }
    else if (el.dataset.py) {
      const [key, i, f] = el.dataset.py.split(':'), p = cur[key][+i];
      if (f === 'amt' && byAmount(key)) p.amt = Math.max(0, +v || 0);
      else if (f === 'amt') { const c = SCHED[key].base(); p.pct = c ? Math.max(0, +v || 0) / c * 100 : 0; if (key === 'payments') p.amt = Math.max(0, +v || 0); }
      else if (f === 'gst') { if (el.checked) delete p.noGst; else p.noGst = true; }
      else if (f === 'billTo') { if (v) p.billTo = v; else delete p.billTo; } // GST follows the name when the invoice is raised
      else p[f] = f === 'pct' ? (v === '' ? 0 : +v) : (v || (f === 'milestone' ? '' : null));
      if (f === 'pct' && key === 'payments') p.amt = SCHED.payments.base() * (+p.pct || 0) / 100; // a typed share fixes the amount it is today
      if (f === 'pct' || f === 'amt' || f === 'gst') balancePays(key, el);
      if (f === 'paid') showReceipts(key);
    }
    else if (el.dataset.rc) {
      const [key, i, j, f] = el.dataset.rc.split(':');
      cur[key][+i].recs[+j][f] = f === 'amt' ? Math.max(0, +v || 0) : v || null;
      showReceipts(key);
    }
    else if (el.dataset.df) {
      cur.project[el.dataset.df] = v === '' ? null : Math.max(0, +v || 0);
      const feeBox = document.querySelector('[data-df="designFee"]'), auto = feeByArea();
      if (auto) { cur.project.designFee = Math.round(cur.project.designArea * cur.project.designRate); if (feeBox !== el) feeBox.value = cur.project.designFee; }
      feeBox.readOnly = auto; feeBox.title = auto ? 'Area × agreed rate' : '';
      const fee = SCHED.designPays.base(); put('df-total', rupees(fee * (1 + SCHED.designPays.gstPct() / 100)));
      balancePays('designPays');
      document.querySelectorAll('[data-py^="designPays:"][data-py$=":amt"]').forEach((x, k) => { if (k < cur.designPays.length - 1) x.disabled = !fee; });
      if (el.dataset.df === 'designGst') { const g = SCHED.designPays.gstPct(); $('dgOdd').hidden = !g || g === 18; const h = document.querySelector('.ad-sch th:nth-child(4)'); if (h) h.textContent = SCHED.designPays.gstPct() ? `GST ${SCHED.designPays.gstPct()}%` : 'GST'; }
    }
    else if (el.dataset.vp) {
      const [i, f] = el.dataset.vp.split(':'), x = cur.vendorPays[+i];
      if (f === 'show') x.show = el.checked;
      else if (f === 'amount' || f === 'gst') x[f] = v === '' ? 0 : Math.max(0, +v || 0);
      else x[f] = f === 'due' || f === 'paid' ? v || null : v;
      if (f === 'note') { vpNotes.set(x, true); const b = document.querySelector(`[data-vnote="${i}"]`), has = !!v.trim(); b.classList.toggle('has', has); b.firstElementChild.className = `fa-${has ? 'solid' : 'regular'} fa-comment`; }
      showVendorSums(); drawSel();
    }
    else return;
    setDirty(true);
  });
  // date fields: re-check the "finishes before it starts" warning when they change
  // mark a stage that finishes before it starts, in place: redrawing the table would throw away a date box
  // while its year is still being typed (browsers report each typed digit of the year as a date: 0002, 0020…)
  $('edPanel').addEventListener('input', e => {
    const st = e.target.dataset && e.target.dataset.st;
    if (!st || !/:p[se]$/.test(st)) return;
    const isBad = x => x.planned[0] && x.planned[1] && x.planned[1] < x.planned[0];
    setTimeout(() => { // after the main input handler below has stored the date
      const row = e.target.closest('tr'), s = cur.stages[+st.split(':')[0]];
      if (row && s) row.classList.toggle('bad', !!isBad(s));
      const w = $('tlWarn'); if (w) w.hidden = !cur.stages.some(isBad);
    }, 0);
  });

  /* ---------- Editing: buttons ---------- */
  const restructure = fn => { fn(); setDirty(true); renderEditor(); };
  $('edPanel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.help !== undefined) { b.setAttribute('aria-expanded', b.nextElementSibling.classList.toggle('open')); return; }
    const box = b.closest('[data-boqg]'), grp = box && cur.boqDraft[+box.dataset.boqg];
    if (d.boqfold !== undefined) {
      const shut = box.classList.toggle('shut');
      if (shut) boqOpen.delete(grp); else boqOpen.add(grp);
      b.setAttribute('aria-expanded', !shut); return;
    }
    if (grp && !d.gmove && !d.delgroup) boqOpen.add(grp); // adding or deleting inside it: still open afterwards
    if (d.boqsend !== undefined) { sendRevision(); return; }
    if (d.boqdiscard !== undefined) {
      if (confirm('Discard the BOQ changes not sent to the client? The BOQ goes back to what the client sees.')) restructure(() => { cur.boqDraft = JSON.parse(JSON.stringify(cur.boq)); roomsResync(); });
      return;
    }
    if (d.appdf) {
      const a = cur.approvals.find(x => String(x.version) === d.appdf);
      if (a) download('pdf', { ...cur, boq: a.boq, project: { ...cur.project, gst: a.gst } }, { parts: ['boq'], label: `Approved BOQ v${a.version}`, approval: a });
      return;
    }
    if (b.id === 'genPass') { cur.login.password = randomPass(); setDirty(true); renderEditor(); }
    else if (b.id === 'deleteProject') {
      const login = cur.savedLogin; // null: never saved, so there is nothing on the server to remove
      const left = login ? projectsOn(login, cur.id).length : 0;
      if (!confirm(`Delete “${cur.project.title || 'this project'}”? ${!login ? '' : left ? `The client keeps their login for their other project${left === 1 ? '' : 's'}.` : 'The client will no longer be able to log in.'}`)) return;
      busy(async () => {
        if (login) {
          await DB.deleteProject(cur.id);
          await DB.removeSite(cur.id);
          await saveTold(d => { delete d[cur.id]; }).catch(x => console.warn(x));
          await DB.removeFiles({
            drawings: [...cur.drawings.flatMap(dwFiles), ...cur.removed.drawings, ...invFiles(cur), ...(cur.savedInv || []), `studio-library/${buyFile(cur.id)}`, `studio-library/${workFile(cur.id)}`, `studio-library/private/${cur.id}.json`, `studio-library/private-backup/${cur.id}.json`],
            photos: [...cur.updates.flatMap(u => u.photos || []), ...(cur.selections || []).flatMap(s => s.opts.map(o => o.photo)).filter(Boolean), ...cur.removed.photos]
          });
          if (!left) await DB.manage('delete', { username: login });
          await reload();
        }
        setDirty(false); cur = null; toast('Project deleted'); renderList(); showView('listView');
      });
    }
    else if (b.id === 'addStage') restructure(() => cur.stages.push({ name: '', planned: [null, null], actual: [null, null], progress: 0 }));
    else if (b.id === 'stageTemplate') {
      if (cur.stages.length && !confirm(`Replace the ${cur.stages.length} stages with the usual ${TYPES[cur.project.type].label.toLowerCase()} stages? Dates and % done already entered will be lost.`)) return;
      restructure(() => { cur.stages = (STAGE_TEMPLATES[cur.project.type] || STAGE_TEMPLATES.interior).map(name => ({ name, planned: [null, null], actual: [null, null], progress: 0 })); }); }
    else if (d.move) restructure(() => { const [i, s] = d.move.split(':').map(Number); const a = cur.stages; [a[i], a[i + s]] = [a[i + s], a[i]]; });
    else if (d.delstage) { if (confirm('Delete this stage?')) restructure(() => cur.stages.splice(+d.delstage, 1)); }
    else if (b.id === 'addGroup' || d.addgroupafter !== undefined) {
      const at = b.id === 'addGroup' ? cur.boqDraft.length : +d.addgroupafter + 1;
      restructure(() => cur.boqDraft.splice(at, 0, { group: '', items: [], subs: [] }));
      document.querySelector(`[data-bg="${at}"]`)?.focus();
    }
    else if (d.additem) {
      const n = nodeAt(d.additem);
      if (!n.items) n.items = [];
      restructure(() => n.items.push(['', 1, 'nos', 0, 0, newId()]));
      document.querySelector(`[data-bi="${d.additem}:${n.items.length - 1}:0"]`)?.focus();
    }
    else if (d.delitem) restructure(() => { const [path, i] = d.delitem.split(':'); nodeAt(path).items.splice(+i, 1); });
    else if (d.addsub) {
      const [path, at] = d.addsub.split(':'), n = nodeAt(path);
      restructure(() => { n.subs = subsOf(n); n.subs.splice(+at, 0, { name: '', items: [] }); });
      document.querySelector(`[data-bsn="${path}.${at}"]`)?.focus();
    }
    else if (d.gmove) restructure(() => { const [i, s] = d.gmove.split(':').map(Number); swap(cur.boqDraft, i, i + s); });
    else if (d.smove) restructure(() => { const [path, s] = d.smove.split(':'), [p, i] = parentOf(path); swap(nodeAt(p).subs, i, i + +s); });
    else if (d.delsub) {
      const [p, i] = parentOf(d.delsub), sg = nodeAt(p).subs[i];
      if (confirm(`Delete this sub-group and all its items${subsOf(sg).length ? ' and sub-groups' : ''}?`)) restructure(() => nodeAt(p).subs.splice(i, 1));
    }
    else if (d.delgroup) { if (confirm('Delete this group and all its items?')) restructure(() => cur.boqDraft.splice(+d.delgroup, 1)); }
    else if (b.id === 'payTemplate') {
      if (cur.payments.some(p => p.bill)) { toast('Some of these instalments have invoices raised. Cancel those invoices first.'); return; }
      if (cur.payments.length && !confirm(`Replace the ${cur.payments.length} instalments with the usual ${TYPES[cur.project.type].label.toLowerCase()} schedule? Dates already entered will be lost.`)) return;
      restructure(() => { cur.payments = payTemplate(cur.project.type); });
    }
    else if (d.dwseg) { dwSeg = d.dwseg; paySel = null; renderEditor(); document.querySelector(`[data-dwseg="${dwSeg}"]`).focus({ preventScroll: true }); }
    else if (d.payseg) { paySeg = d.payseg; paySel = null; renderEditor(); }
    else if (d.selstart) { paySel = { key: d.selstart, on: new Set(), act: '', date: todayISO, arg: '' }; renderEditor(); document.querySelector('[data-selall]').focus({ preventScroll: true }); }
    else if (d.seloff !== undefined) { paySel = null; renderEditor(); document.querySelector('[data-selstart]')?.focus({ preventScroll: true }); }
    else if (d.selall) { const key = d.selall, all = selRows(key); paySel.on = new Set(selOn(key).length === all.length ? [] : all); renderEditor(); document.querySelector('[data-selall]').focus({ preventScroll: true }); }
    else if (d.selgo) applySel(d.selgo);
    else if (d.addpay) restructure(() => cur[d.addpay].push({ milestone: '', pct: 0, due: null, paid: null })); // the new last row takes what is left
    else if (b.id === 'designTemplate') restructure(() => { cur.designPays = DESIGN_TEMPLATE.map(([milestone, pct]) => ({ milestone, pct, due: null, paid: null })); });
    else if (d.paidtoday) { const [key, i] = d.paidtoday.split(':'); restructure(() => markReceived(key, cur[key][+i], todayISO)); }
    else if (d.addrec) {
      const [key, i] = d.addrec.split(':'), p = cur[key][+i];
      restructure(() => { p.recs = [...(p.recs || []), { date: todayISO, amt: 0 }]; p.paid = null; });
      const L = document.querySelectorAll(`[data-rc^="${key}:${i}:"][data-rc$=":amt"]`); ([...L].find(x => !x.value) || L[L.length - 1])?.focus();
    }
    else if (d.delrec) {
      const [key, i, j] = d.delrec.split(':'), p = cur[key][+i];
      if (!(+p.recs[+j].amt > 0) || confirm('Delete this receipt?')) restructure(() => { p.recs.splice(+j, 1); if (!p.recs.length) delete p.recs; });
    }
    else if (d.delpay) { const [key, i] = d.delpay.split(':'); if (cur[key][+i].bill) toast(`Invoice no. ${cur[key][+i].bill.no} is raised for this ${SCHED[key].word}. Cancel the invoice first.`); else if (confirm(`Delete this ${SCHED[key].word}?`)) restructure(() => cur[key].splice(+i, 1)); }
    // move an instalment; the last one (what is left of the total) stays last unless the amounts are all typed
    else if (d.pmove) restructure(() => { const [key, i, s] = d.pmove.split(':'); swap(cur[key], +i, +i + +s); });
    else if (d.addvendor != null) {
      restructure(() => cur.vendorPays.push({ vendor: '', work: '', amount: 0, gst: 0, due: null, paid: null, show: true }));
      const box = document.querySelector(`[data-vp="${cur.vendorPays.length - 1}:vendor"]`); // no date yet, so it is the first row
      box?.focus({ preventScroll: true }); box?.scrollIntoView({ block: 'center' });
    }
    else if (d.vnote) { // only shows or hides the box, so nothing to save
      const v = cur.vendorPays[+d.vnote], open = !vpNoteOpen(v);
      vpNotes.set(v, open); renderEditor();
      document.querySelector(open ? `[data-vp="${d.vnote}:note"]` : `[data-vnote="${d.vnote}"]`)?.focus();
    }
    else if (d.delvendor) { if (confirm('Delete this vendor payment?')) restructure(() => cur.vendorPays.splice(+d.delvendor, 1)); }
    else if (d.delupd) { if (confirm('Delete this site update?')) restructure(() => { const i = cur.updates.findIndex(u => DB.updateKey(u) === d.delupd); if (i >= 0) cur.removed.photos.push(...(cur.updates.splice(i, 1)[0].photos || [])); }); }
    else if (d.deldw) {
      const dw = cur.drawings[+d.deldw];
      if (confirm(`Delete the ${dw.is3d ? '3D view' : 'drawing'} “${dw.name || dw.fname}”? The client won't see it any more once you Save.`)) restructure(() => { cur.removed.drawings.push(...dwFiles(dw)); cur.drawings.splice(+d.deldw, 1); });
    }
    else if (d.dwcad) openCad(cur.drawings[+d.dwcad]);
    else if (d.dwopen) getDrawing(cur.drawings[+d.dwopen]);
    else if (d.invopen) {
      const [key, i] = d.invopen.split(':'), inv = cur[key][+i].inv;
      busy(async () => { const a = document.createElement('a'); a.href = await DB.drawingUrl('staff', inv, true); document.body.appendChild(a); a.click(); a.remove(); });
    }
    else if (d.bill) { const [key, i] = d.bill.split(':'); openBill(key, +i); }
    else if (d.billopen) { const [key, i] = d.billopen.split(':'); if (!window.UASReport.invoice(cur[key][+i].bill)) toast('The PDF tab was blocked. Allow pop-ups for this site and try again.'); }
    else if (d.billoff) { const [key, i] = d.billoff.split(':'); cancelBill(key, +i); }
    else if (d.invdel) {
      const [key, i] = d.invdel.split(':'), p = cur[key][+i];
      if (confirm(`Remove the invoice “${p.inv.fname || ''}”? The client won't see it any more once you Save.`)) restructure(() => { if (p.inv.file) cur.removed.drawings.push(p.inv.file); delete p.inv; });
    }
    else if (d.undraft) { draftPhotos.splice(+d.undraft, 1); drawDraft(); }
  });
  // an invoice uploads straight away; it reaches the client on Save
  $('edPanel').addEventListener('change', async e => {
    const up = e.target.dataset && e.target.dataset.invup;
    if (!up) return;
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !f.size) return;
    if (f.size > DW_MAX) { toast(`${f.name} is over 50 MB. Save it as a smaller PDF.`); return; }
    const [key, i] = up.split(':'), p = cur[key][+i];
    if (!p) return;
    await busy(async () => {
      toast(`Uploading ${f.name}…`);
      const meta = await DB.uploadDrawing(key === 'vendorPays' && !p.show ? `studio-library/invoices/${cur.id}` : cur.id, f);
      if (p.inv && p.inv.file) cur.removed.drawings.push(p.inv.file);
      p.inv = meta;
      setDirty(true); renderEditor();
      toast(key === 'vendorPays' && !p.show ? 'Invoice attached. Only the studio can see it. Click Save to keep it.' : 'Invoice attached. Click Save to share it with the client.');
    });
  });
  // drawings upload straight away (they can be large); the list reaches the client on Save
  $('edPanel').addEventListener('change', async e => {
    if (e.target.id !== 'dwFiles') return;
    const files = [...e.target.files];
    e.target.value = '';
    const v3 = in3d(), dwDraft = dwDrafts[dwSeg];
    if (!v3 && !dwDraft.cat.trim()) { toast('Type the type of drawing first, then choose the files.'); document.querySelector('[data-dwd="cat"]')?.focus(); return; }
    const big = files.filter(f => f.size > DW_MAX);
    if (big.length) toast(`Too big to upload (over 50 MB): ${big.map(f => f.name).join(', ')}. Save it as a smaller PDF or split it.`);
    const odd = v3 ? files.filter(f => !/\.(jpe?g|png|webp|gif|pdf)$/i.test(f.name)) : [];
    if (odd.length) toast(`3D views must be pictures (JPG, PNG, WebP) or PDFs. Not uploaded: ${odd.map(f => f.name).join(', ')}.`);
    const ok = files.filter(f => f.size <= DW_MAX && f.size > 0 && !odd.includes(f));
    if (!ok.length) return;
    let n = 0;
    await busy(async () => {
      for (const f of ok) {
        toast(`Uploading ${f.name} (${n + 1} of ${ok.length})…`);
        const made = v3 ? await viewFiles(f) : { file: f }, meta = await DB.uploadDrawing(cur.id, made.file);
        if (v3) meta.is3d = true;
        if (made.thumb) { try { meta.thumb = (await DB.uploadDrawing(cur.id, made.thumb)).file; } catch (x) { console.warn(x); } } // without it the gallery shows the full picture
        cur.drawings.push({ name: f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || f.name, cat: dwDraft.cat.trim(), rev: dwDraft.rev, date: dwDraft.date || todayISO, ...meta });
        n++;
      }
    });
    if (n) { setDirty(true); renderEditor(); toast(`${dwWord(n)} uploaded.${odd.length ? ` ${odd.length} not uploaded: 3D views must be pictures or PDFs.` : ''}${big.length ? ` ${big.length} over 50 MB not uploaded.` : ''} Check the names, then click Save to share ${n === 1 ? 'it' : 'them'} with the client.`); }
  });
  /* ---------- BOQ: add items from an Excel file (the studio's BOQ master, or a BOQ downloaded from here) ---------- */
  // Reads the sheet named BOQ (or the first sheet), finds the heading row (Item, Qty, Rate…) and takes each row with
  // a quantity above 0. Groups and sub-groups are matched by name, or made; "A › B" in Sub-group nests, as in the
  // downloads. An item with the same name in the same place is updated and keeps its id, so approvals show it as changed.
  const cellNum = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[₹,\s]/g, '')); return isFinite(n) ? n : 0; };
  async function readBoqRows(f) {
    const X = await window.UASReport.xlsx();
    let wb;
    try { wb = X.read(await f.arrayBuffer()); } catch (x) { throw new Error(`${f.name} isn't an Excel file the browser can read.`); }
    const sheet = wb.SheetNames.find(n => n.trim().toLowerCase() === 'boq') || wb.SheetNames[0];
    const rows = X.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '' });
    const norm = s => String(s).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z%]/g, '');
    const hi = rows.findIndex(r => r.some(c => norm(c) === 'item') && r.some(c => ['qty', 'quantity'].includes(norm(c))));
    if (hi < 0) throw new Error('No heading row with Item and Qty was found. Use the BOQ master, or a BOQ downloaded from here.');
    const h = rows[hi].map(norm), col = (...k) => h.findIndex(x => k.includes(x));
    const c = { group: col('group', 'trade'), sub: col('subgroup'), item: col('item'), qty: col('qty', 'quantity'), unit: col('unit'), rate: col('rate'), done: col('%done') };
    if (c.rate < 0) throw new Error('No Rate column was found in this file.');
    const text = (r, i) => (i < 0 ? '' : String(r[i] ?? '').trim());
    return rows.slice(hi + 1).map(r => ({ group: text(r, c.group), sub: text(r, c.sub), name: text(r, c.item), qty: cellNum(r[c.qty]),
      unit: text(r, c.unit), rate: cellNum(r[c.rate]), done: c.done < 0 ? 0 : Math.min(100, Math.max(0, cellNum(r[c.done]))) }))
      .filter(x => x.name);
  }
  const readBoqFile = async f => (await readBoqRows(f)).filter(x => x.qty > 0);
  function mergeBoq(list) {
    const key = s => String(s || '').trim().toLowerCase();
    const taken = new Set(); // BOQ items this file has already filled: a name repeated in the file is another item, not an update
    let added = 0, updated = 0;
    list.forEach(x => {
      let g = cur.boqDraft.find(y => key(y.group) === key(x.group || 'Items'));
      if (!g) { g = { group: x.group || 'Items', items: [], subs: [] }; cur.boqDraft.push(g); }
      let n = g;
      x.sub.split('›').map(s => s.trim()).filter(Boolean).forEach(s => {
        n.subs = subsOf(n);
        let next = n.subs.find(y => key(y.name) === key(s));
        if (!next) { next = { name: s, items: [] }; n.subs.push(next); }
        n = next;
      });
      if (!n.items) n.items = [];
      const same = n.items.find(it => key(it[0]) === key(x.name) && !taken.has(it));
      if (same) { taken.add(same); same[1] = x.qty; same[2] = x.unit || same[2]; same[3] = x.rate; updated++; }
      else { const it = [x.name, x.qty, x.unit, x.rate, x.done, newId()]; taken.add(it); n.items.push(it); added++; }
    });
    return { added, updated };
  }
  $('edPanel').addEventListener('change', async e => {
    if (e.target.id !== 'boqFile') return;
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    await busy(async () => {
      const list = await readBoqFile(f);
      if (!list.length) { toast('No rows with a quantity were found. Type quantities in the Qty column, save the file, and upload it again.'); return; }
      const sum = list.reduce((s, x) => s + x.qty * x.rate, 0);
      if (!confirm(`Add ${list.length} item${list.length === 1 ? '' : 's'} from ${f.name} (${rupees(sum)} before GST) to this BOQ?\n\nItems already in the BOQ stay. An item with the same name in the same group and sub-group takes the file's quantity, unit and rate. ${draftShown(cur) ? 'Once you Save, the client can see these items under Payments, marked “Tentative”. They can approve them only after you send the revision.' : 'The client sees nothing until you send the revision.'}`)) return;
      let r;
      restructure(() => { r = mergeBoq(list); });
      toast(`${r.added} item${r.added === 1 ? '' : 's'} added${r.updated ? `, ${r.updated} updated` : ''}. Check them, then send the revision to the client.`);
    });
  });
  $('edPanel').addEventListener('change', async e => {
    if (e.target.id !== 'updPhotos') return;
    for (const f of e.target.files) {
      try { draftPhotos.push(await shrink(f)); } catch (err) { toast(`${f.name} isn't a photo the browser can read`); }
    }
    e.target.value = '';
    drawDraft();
  });
  $('edPanel').addEventListener('click', async e => {
    if (!e.target.closest('#updGoogle')) return;
    const { files, note } = await GP.pick();
    let bad = 0;
    for (const f of files) { try { draftPhotos.push(await shrink(f)); } catch (err) { bad++; } }
    drawDraft();
    if (bad || note) toast([bad ? `${bad} of the photos could not be read.` : '', note].filter(Boolean).join(' '));
  });
  $('edPanel').addEventListener('submit', async e => {
    if (e.target.id !== 'updForm') return;
    e.preventDefault();
    const f = e.target;
    if (!f.note.value.trim()) { f.note.focus(); return; }
    const upd = { id: newId(), date: f.date.value || todayISO, stage: f.stage.value, note: f.note.value.trim(), photos: [] };
    const n = draftPhotos.length;
    if (n) toast(`Uploading ${n} photo${n === 1 ? '' : 's'}…`);
    if (!(await busy(async () => { for (const src of draftPhotos) upd.photos.push(await DB.uploadPhoto(cur.id, src)); }))) return;
    cur.updates.unshift(upd); // the newest of a day first
    draftPhotos = [];
    setDirty(true);
    renderEditor();
    toast('Update added. Click Save to publish it to the client.');
  });

  /* ---------- Save (to the server) ---------- */
  async function save() {
    const u = cur.login.username.trim().toLowerCase(), pass = cur.login.password;
    const brandNew = cur.loginMode === 'new' && !cur.loginOwn; // a login that doesn't exist yet
    const stop = msg => { tab = 'details'; renderEditor(); toast(msg); return false; };
    if (!u) return stop(cur.loginMode === 'existing' ? 'Choose the client under “Client login” first, or pick “New login”.' : 'The client needs a username.');
    if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(u)) return stop('A username needs 2 to 40 small letters or numbers (dots, dashes and underscores are fine), with no spaces.');
    if (u === 'demo' || u === 'studio') return stop(`“${u}” is kept for the studio. Choose a different username.`);
    if (brandNew && !pass) return stop('The new login needs a password. Click “New” to make one.');
    if (pass && pass.length < 6) return stop('A password needs at least 6 characters.');
    if (!TYPES[cur.project.type]) return stop('Choose the project type: Architecture, Interior Design, Landscape Design or Project Management.');
    const slWrong = (cur.selections || []).find(s => s.show && !slPick(cur, s) && slBad(s));
    if (slWrong) { tab = 'selections'; slOpen.add(slWrong.id); renderEditor(); toast(`Selection “${slWrong.item || 'New selection'}”: ${slBad(slWrong)}`); return false; }
    // a new login can't take a username another client already has (their own login may keep its name)
    if (cur.loginMode === 'new' && clientOf(u) && !same(u, cur.loginOwn)) {
      return stop(`“${u}” is already another client's login. Choose a different username, or pick “Existing client” to add this project to their login.`);
    }
    return busy(async () => {
      const name = cur.project.client || '';
      if (cur.loginMode === 'new') {
        if (brandNew) await DB.manage('create', { username: u, password: pass, name });
        else {
          if (!same(u, cur.loginOwn)) {
            await DB.manage('rename', { username: cur.loginOwn, to: u }); // its projects move with it
            if (same(cur.savedLogin, cur.loginOwn)) cur.savedLogin = u;
          }
          if (pass) await DB.manage('password', { username: u, password: pass });
          await DB.setClientName(u, name);
        }
        cur.loginOwn = u;
      } else if (pass) await DB.manage('password', { username: u, password: pass });
      cur.login.username = u;
      cur.project.updated = todayISO;
      fixLast('payments');
      if (!data.approvalsOff) cur.approvals = await DB.approvals(cur.id); // the client may have approved since this page was opened
      // the change log and work orders, before the project's row: what the client sees of them is only as saved here
      let worksBad = null;
      if (sending) {
        if (cur.worksLoad !== 'ready') await readWorks(cur);
        const after = cur.approvals.length ? cur.approvals.at(-1).version : 0;
        cur.works.changes.filter(c => c.boq && c.boq.own && c.boq.sentAfter == null).forEach(c => { c.boq.sentAfter = after; stamped.push(c); cur.worksDirty = true; });
      }
      if (cur.worksLoad === 'ready' && steady(sharedChanges(cur.works.changes)) !== steady(cur.changes || [])) cur.worksDirty = true; // a cost follows its line in the BOQ
      if (cur.worksDirty) {
        try { cur.worksVer = await DB.saveStudioFile(workFile(cur.id), cur.works, cur.worksVer); cur.changes = sharedChanges(cur.works.changes); }
        catch (x) { if (sending) throw x; worksBad = x; }
      }
      cur.removed.drawings.push(...await DB.placeInvoices(cur));
      const rec = { ...cur, boqDraft: boqSame(cur.boqDraft, cur.boq) ? null : cur.boqDraft }; // keep unsent BOQ changes for next time
      try { await DB.saveProject(rec, draftShown(rec), cur.worksDirty && !worksBad); } finally { cur.privVer = rec.privVer; }
      const shown = cur.updates.map(DB.updateKey).join();
      cur.updates = rec.updates; cur.updatesWere = cur.updates.map(DB.updateKey);
      const posted = cur.updatesWere.join() !== shown; // the site page changed them since this project was opened here
      const inUse = new Set(cur.updates.flatMap(u => u.photos || []));
      cur.removed.photos = cur.removed.photos.filter(s => !inUse.has(s));
      if (worksBad) throw new Error(`The project is saved, but its changes and work orders are not. ${worksBad.message}`);
      cur.worksDirty = false;
      if (cur.buyDirty) {
        try { cur.buyVer = await DB.saveStudioFile(buyFile(cur.id), { items: cur.purchases }, cur.buyVer); cur.buyDirty = false; if (allBuys) allBuys[cur.id] = JSON.parse(JSON.stringify(cur.purchases)); }
        catch (x) { throw new Error(`The project is saved, but its purchases are not. ${x.message}`); }
      }
      // invoices dropped since the last Save (removed, or their payment row deleted or replaced)
      const invNow = invFiles(cur);
      cur.removed.drawings = [...new Set([...cur.removed.drawings, ...(cur.savedInv || []).filter(f => !invNow.includes(f))])].filter(f => !invNow.includes(f));
      cur.savedInv = invNow;
      if (cur.removed && (cur.removed.drawings.length || cur.removed.photos.length)) {
        await DB.removeFiles(cur.removed);
        cur.removed = { drawings: [], photos: [] };
      }
      // moved off a login of its own: remove that login once nothing else uses it
      const prev = cur.savedLogin;
      cur.savedLogin = u;
      await reload();
      if (prev && !same(prev, u) && !projectsOn(prev).length) { await DB.manage('delete', { username: prev }); await reload(); }
      setDirty(false);
      if (posted && tab === 'updates' && !draftPhotos.length && !$('updForm').note.value.trim()) renderEditor();
      toast(pass ? `Saved. Client login: ${u} · password: ${pass}. Note it down; it can't be shown again later.`
        : sending ? 'Sent. The client sees the revised BOQ and is asked to approve the changes.'
        : !boqSame(cur.boqDraft, cur.boq) ? 'Saved. The BOQ changes are kept but not sent to the client yet: use “Send revision to client” on the BOQ tab.'
        : 'Saved. The client portal shows the changes.');
    });
  }
  $('saveBtn').addEventListener('click', () => save());
  // the BOQ tab's changes become the BOQ the client sees (and approves); the whole project is saved with them
  let sending = false, stamped = []; // stamped: the changes made in the BOQ by hand that this revision sends
  async function sendRevision() {
    const S = data.approvalsOff ? null : window.portalBoq.status({ ...cur, boq: cur.boqDraft });
    const ask = S && S.last ? `The client will see the revised BOQ, with ${S.count} change${S.count === 1 ? '' : 's'} since their approved version ${S.last.version}, and be asked to approve them.` : 'The client will see this BOQ and be asked to approve it.';
    if (!confirm(`Send this BOQ revision to the client?\n\n${ask} The payments are worked out from it, and any other unsaved changes to the project are saved too.`)) return;
    const was = { boq: cur.boq, sent: cur.project.boqSent };
    cur.boq = JSON.parse(JSON.stringify(cur.boqDraft));
    cur.project.boqSent = new Date().toISOString();
    sending = true; stamped = [];
    const ok = await save();
    sending = false;
    if (!ok) { cur.boq = was.boq; cur.project.boqSent = was.sent; stamped.forEach(c => { c.boq.sentAfter = null; cur.worksDirty = true; }); }
    renderEditor();
  }
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's' && !$('editView').hidden) { e.preventDefault(); save(); } });

  // open the client's view in a new tab (the portal reads all projects with this staff login)
  const viewAsClient = id => {
    const pr = data.projects.find(p => p.id === id);
    try { sessionStorage.setItem('uas-portal-client', JSON.stringify({ user: pr ? pr.login.username : null, project: id, mode: 'staff' })); } catch (e) { /* ignore */ }
    window.open('portal.html', '_blank');
  };
  $('viewClient').addEventListener('click', async () => {
    if (dirty && !confirm('Save your changes first, so the client view shows them?')) return;
    if (dirty && !(await save())) return;
    if (!cur.savedLogin) { toast('Save the project first.'); return; }
    viewAsClient(cur.id);
  });
  /* ---------- Notify client: an email or WhatsApp message saying what is new ---------- */
  // studio-library/notify.json (staff only): { project id: { seen, log: [{ at, how }] } }
  //   seen = what the client could see when they were last notified; the next message lists what came after it
  const TOLD = 'notify.json', PORTAL_URL = 'https://urbanarchstudio.in/portal.html';
  let told = {};
  const toldAt = id => { const l = told[id] && told[id].log.at(-1); return l ? `${window.portalBoq.when(l.at)} (${l.how === 'mail' ? 'email' : 'opened in WhatsApp'})` : ''; };
  async function loadTold() {
    told = (await DB.studioFile(TOLD)).data || {};
    if (!$('listView').hidden) renderList();
  }
  async function saveTold(fn) {
    for (let tries = 0; ; tries++) {
      const f = await DB.studioFile(TOLD), d = f.data || {}; // always on top of what is there now: it holds every project
      fn(d);
      try { await DB.saveStudioFile(TOLD, d, f.ver); told = d; return; } catch (x) { if (!x.conflict || tries > 3) throw x; }
    }
  }
  const shownInv = pr => [...(pr.payments || []), ...(pr.designPays || []), ...(pr.vendorPays || []).filter(v => v.show)].flatMap(p => [p.inv && p.inv.file, p.bill && p.bill.id]).filter(Boolean);
  const updKey = u => `${u.date}|${u.stage || ''}|${String(u.note || '').slice(0, 60)}`;
  const stageKey = pr => JSON.stringify((pr.stages || []).map(s => [s.name, s.planned, s.actual, +s.progress || 0]));
  const selAsked = pr => (data.choicesOff ? [] : (pr.selections || []).filter(s => s.show && !window.portalPick(pr, s))), selKey = s => `${s.id}:${s.round || 1}`; // waiting for the client to choose
  const seenOf = pr => ({
    updates: (pr.updates || []).map(updKey), drawings: (pr.drawings || []).map(d => d.file).filter(Boolean), inv: shownInv(pr), stages: stageKey(pr),
    sels: selAsked(pr).map(selKey), changes: (pr.changes || []).map(c => c.id), snags: (pr.snags || []).map(s => s.id), fixed: (pr.snags || []).filter(s => s.fixed).map(s => s.id)
  });
  // the lines of the message. Nothing said yet: what is dated in the last 7 days. Never amounts: the client logs in for those
  function whatsNew(pr, seen) {
    const week = addDays(todayISO, -7), n = (k, one, many) => `${k} ${k === 1 ? one : many || `${one}s`}`, out = [];
    const fresh = (list, key, was, date) => list.filter(x => (seen ? !was.includes(key(x)) : (date(x) || '') >= week));
    const ups = fresh(pr.updates || [], updKey, seen && seen.updates, u => u.date), pics = ups.reduce((s, u) => s + (u.photos || []).length, 0);
    if (ups.length) out.push(`${n(ups.length, 'new site update')}${pics ? ` with ${n(pics, 'photo')}` : ''}`);
    const files = fresh((pr.drawings || []).filter(d => d.file), d => d.file, seen && seen.drawings, d => d.date), dws = files.filter(d => !d.is3d), v3s = files.filter(d => d.is3d);
    if (v3s.length) out.push(`${n(v3s.length, 'new 3D view')}${v3s.length <= 3 ? `: ${v3s.map(d => d.name || d.fname).join(', ')}` : ''}`);
    if (dws.length) out.push(`${n(dws.length, 'new drawing')}${dws.length <= 3 ? `: ${dws.map(d => [d.name || d.fname, d.rev].filter(Boolean).join(' ')).join(', ')}` : ''}`);
    const S = data.approvalsOff ? {} : window.portalBoq.status(pr);
    if (S.state === 'unapproved') out.push('The BOQ is ready for your approval');
    if (S.state === 'pending') out.push(`A revised BOQ is waiting for your approval (${n(S.count, 'change')})`);
    const sl = fresh(selAsked(pr), selKey, (seen && seen.sels) || [], s => s.on);
    if (sl.length) out.push(`${n(sl.length, 'selection')} for you to make${sl.length <= 3 ? `: ${sl.map(s => [s.room, s.item].filter(Boolean).join(', ')).join('; ')}` : ''}`);
    const ch = fresh(pr.changes || [], c => c.id, (seen && seen.changes) || [], c => c.date).length;
    if (ch) out.push(`${n(ch, 'change')} added to the change log`);
    if (seen && seen.stages !== stageKey(pr)) out.push('The timeline has been updated');
    const inv = seen ? shownInv(pr).filter(f => !seen.inv.includes(f)).length : 0;
    if (inv) out.push(n(inv, 'new invoice'));
    const sn = fresh(pr.snags || [], s => s.id, seen && seen.snags, s => s.raised).filter(s => !s.fixed).length, fx = fresh((pr.snags || []).filter(s => s.fixed), s => s.id, seen && seen.fixed, s => s.fixed).length;
    if (sn) out.push(`${n(sn, 'item')} added to the snag list`);
    if (fx) out.push(`${n(fx, 'snag')} fixed`);
    return out;
  }
  const tellBox = $('tellDialog');
  let tellPr = null; // the project as the client sees it now
  const tellSay = (msg, bad) => { const s = $('tellStatus'); s.textContent = msg; s.hidden = !msg; s.classList.toggle('bad', !!bad); };
  const tellLink = () => { const num = waNum(tellPr.project.phone), a = $('tellWa'); if (num) a.href = `https://wa.me/${num}?text=${encodeURIComponent($('tellText').value.trim())}`; a.hidden = !num; };
  function openTell(pr) {
    tellPr = pr;
    const P = pr.project, news = whatsNew(pr, told[pr.id] && told[pr.id].seen), to = [P.email && `Email: ${P.email}`, waNum(P.phone) && `WhatsApp: ${P.phone}`].filter(Boolean);
    const missing = [!P.email && 'email', !waNum(P.phone) && 'WhatsApp number'].filter(Boolean);
    $('tellLast').textContent = toldAt(pr.id) ? `Last notified: ${toldAt(pr.id)}. The message lists what is new since then.` : 'Not notified yet. The message lists what is new in the last 7 days.';
    $('tellText').value = [`Hello${P.client ? ` ${P.client}` : ''},`, '', `There is an update on your project${P.title ? ` “${P.title}”` : ''}${news.length ? ':' : '.'}`, ...(news.length ? ['', ...news.map(x => `• ${x}`)] : []), '', 'Log in to see it:', PORTAL_URL, '', 'Urban Arch Studio'].join('\n');
    $('tellTo').textContent = [to.join(' · '), missing.length ? `To use ${missing.length > 1 ? 'this' : missing[0] === 'email' ? 'email' : 'WhatsApp'}, add the client’s ${missing.join(' and ')} on the Details tab and save.` : ''].filter(Boolean).join('. ');
    $('tellMail').hidden = !P.email; $('tellMail').disabled = false; $('tellMail').querySelector('span').textContent = 'Send email';
    tellSay(news.length ? '' : 'Nothing new was found, so write what the client should look at.');
    tellLink(); tellBox.showModal();
  }
  const noteTold = how => { const seen = seenOf(tellPr), id = tellPr.id, at = new Date().toISOString(); return saveTold(d => { d[id] = { seen, log: [...((d[id] && d[id].log) || []), { at, how }].slice(-20) }; }); };
  $('notifyClient').addEventListener('click', async () => {
    if (!cur.savedLogin && !dirty) return;
    if (dirty && (!confirm('Save your changes first, so the client can see them?') || !(await save()))) return;
    const id = cur.id;
    if (await busy(async () => { await Promise.all([reload(), loadTold()]); })) { const pr = data.projects.find(p => p.id === id); if (pr) openTell(pr); }
  });
  $('tellText').addEventListener('input', tellLink);
  $('tellClose').addEventListener('click', () => tellBox.close());
  $('tellMail').addEventListener('click', () => busy(async () => {
    const b = $('tellMail'), msg = $('tellText').value.trim();
    if (!msg) return tellSay('Write a message first.', true);
    b.disabled = true; tellSay('Sending…');
    try { await DB.notifyClient(tellPr.id, msg); } catch (x) { b.disabled = false; return tellSay(x.message, true); }
    b.querySelector('span').textContent = 'Email sent'; // stays off, so it can't go out twice
    try { await noteTold('mail'); tellSay(`Email sent to ${tellPr.project.email}.`); }
    catch (x) { tellSay(`The email was sent to ${tellPr.project.email}, but this could not be noted. The next message may list the same things again.`, true); }
  }));
  $('tellWa').addEventListener('click', () => { // the link itself opens WhatsApp; whether it is then sent can't be known
    tellSay('WhatsApp opens with the message. Press send there.');
    noteTold('wa').catch(x => { console.warn(x); tellSay('WhatsApp opens with the message. Press send there. This could not be noted, so the next message may list the same things again.', true); });
  });

  $('edTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.tab; paySel = null; renderEditor(); } });
  $('backToList').addEventListener('click', () => {
    if (mayLeave()) toList();
  });

  /* ---------- Project list actions ---------- */
  $('projectList').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fold) return setShut([b.dataset.fold], b.getAttribute('aria-expanded') === 'true');
    if (b.dataset.edit) openProject(b.dataset.edit);
    if (b.dataset.view) viewAsClient(b.dataset.view);
    const one = data.projects.find(p => p.id === (b.dataset.pdf || b.dataset.xls));
    if (one) download(b.dataset.pdf ? 'pdf' : 'excel', one);
  });
  // download menus: a choice, a click elsewhere or Esc closes them
  const closeMenus = keep => document.querySelectorAll('.ad-menu[open]').forEach(m => { if (m !== keep) m.open = false; });
  document.addEventListener('click', e => closeMenus(e.target.closest('.ad-menu-list button') ? null : e.target.closest('.ad-menu')));
  document.addEventListener('keydown', e => {
    const m = e.key === 'Escape' && document.querySelector('.ad-menu[open]');
    if (m) { m.open = false; m.querySelector('summary').focus(); }
  });
  $('dlPdf').addEventListener('click', () => {
    if (!data.projects.length) return toast('No projects to download yet.');
    if (!window.UASReport || !window.UASReport.pdf(data.projects, { photoUrl: PH, client: 'All client projects' })) toast('The report tab was blocked. Allow pop-ups for this site and try again.');
  });
  $('dlExcel').addEventListener('click', () => {
    if (!data.projects.length) return toast('No projects to download yet.');
    busy(async () => { await window.UASReport.excel(data.projects); toast('Excel file downloaded.'); });
  });
  $('newProject').addEventListener('click', () => {
    const id = `p-${Date.now().toString(36)}`;
    cur = {
      id, login: { username: `client${Math.floor(100 + Math.random() * 900)}`, password: randomPass() }, loginMode: 'new', loginOwn: null, savedLogin: null,
      project: { title: '', type: '', location: '', client: '', architect: '', handover: null, updated: null },
      stages: [], boq: [], boqDraft: [], approvals: [], updates: [], drawings: [], removed: { drawings: [], photos: [] }, savedInv: [],
      payments: [], // filled with the usual schedule once a type is chosen
      designPays: [], vendorPays: [], rooms: [], selections: [], choices: []
    };
    slOpen = new Set();
    tab = 'details';
    setDirty(true);
    $('openSite').hidden = true; // until it is saved and opened again
    showView('editView');
    renderEditor();
    document.querySelector('[data-d="title"]').focus();
  });
  // a vendor payment moves to its place by date once its row is left: not while a date is being typed, and a moment
  // later so that a click on another button still lands. Only the row moves; its fields keep their numbers
  $('edPanel').addEventListener('focusout', e => {
    const row = e.target.closest('tr[data-vprow]');
    if (!row || !/:(due|paid)$/.test(e.target.dataset.vp || '') && !row.dataset.moved) return;
    row.dataset.moved = 1;
    setTimeout(() => {
      if (!row.isConnected || row.contains(document.activeElement)) return;
      delete row.dataset.moved;
      const order = vpOrder(), next = order[order.indexOf(+row.dataset.vprow) + 1], body = row.parentNode;
      const note = row.nextElementSibling, before = next == null ? null : body.querySelector(`[data-vprow="${next}"]`);
      const own = note && note.classList.contains('ad-vp-note') ? note : null;
      if ((own || row).nextElementSibling === before || (own && own.contains(document.activeElement))) return;
      body.insertBefore(row, before); if (own) body.insertBefore(own, before);
    }, 300);
  });
  // keep the username tidy when a title is typed for a new project
  $('edPanel').addEventListener('focusout', e => {
    if (e.target.dataset.d === 'title' && cur.loginMode === 'new' && /^client\d{3}$/.test(cur.login.username) && cur.project.title) {
      cur.login.username = slug(cur.project.title).slice(0, 20) || cur.login.username;
      if (tab === 'details') { const u = document.querySelector('[data-l="username"]'); if (u) u.value = cur.login.username; }
    }
  });


  /* ---------- Website enquiries (contact page forms; supabase/enquiries.sql) ---------- */
  let enq = { off: false, list: [] }, enqShow = 'new';
  const ENQ_STATES = [['new', 'New'], ['replied', 'Replied'], ['closed', 'Closed'], ['all', 'All']];
  const enqWhen = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const safeLink = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
  const waNum = ph => { let d = String(ph || '').replace(/\D/g, ''); if (d.length === 10) d = '91' + d; return d.length >= 11 ? d : ''; };
  const loadEnq = async () => { enq = DB ? await DB.enquiries() : { off: true, list: [] }; showEnqCount(); };
  function showEnqCount() {
    const n = enq.list.filter(e => e.status === 'new').length, c = $('enqCount');
    c.hidden = !n; c.textContent = n;
    $('openEnq').setAttribute('aria-label', n ? `Enquiries, ${n} new` : 'Enquiries');
  }
  function renderEnq() {
    const count = k => k === 'all' ? enq.list.length : enq.list.filter(e => e.status === k).length;
    $('enqFilters').innerHTML = ENQ_STATES.map(([k, l]) => `<button type="button" role="tab" class="filter${k === enqShow ? ' active' : ''}" aria-selected="${k === enqShow}" data-enqshow="${k}">${l} <span>${count(k)}</span></button>`).join('');
    if (enq.off) {
      $('enqList').innerHTML = '<p class="pt-empty">Enquiries aren\'t switched on yet. In Supabase → SQL Editor, run the file <code>supabase/enquiries.sql</code> once, then click Refresh.</p>';
      return;
    }
    const list = enqShow === 'all' ? enq.list : enq.list.filter(e => e.status === enqShow);
    $('enqList').innerHTML = list.length ? list.map(e => {
      const d = e.details || {}, wa = waNum(e.phone), link = safeLink(d.portfolio);
      const facts = e.kind === 'job'
        ? [d.jobType, d.role && `Role: ${d.role}`, d.experience && `Experience: ${d.experience}`]
        : [(d.interest || []).length && `Interested in: ${d.interest.join(', ')}`, d.location && `Location: ${d.location}`];
      const st = { new: ['warn', 'fa-circle', 'New'], replied: ['good', 'fa-reply', 'Replied'], closed: ['idle', 'fa-check', 'Closed'] }[e.status] || ['idle', 'fa-circle', e.status];
      const subject = e.kind === 'job' ? 'Your application to Urban Arch Studio' : 'Your enquiry to Urban Arch Studio';
      return `
      <article class="ad-card ad-enq${e.status === 'new' ? ' is-new' : ''}">
        <div>
          <div class="ad-chips">
            <span class="chip ${e.kind === 'job' ? 'idle' : 'good'}"><i class="fa-solid ${e.kind === 'job' ? 'fa-user-tie' : 'fa-house'}"></i>${e.kind === 'job' ? 'Job application' : 'Project enquiry'}</span>
            <span class="chip ${st[0]}"><i class="fa-solid ${st[1]}"></i>${esc(st[2])}</span>
          </div>
          <h3>${esc(e.name)}</h3>
          <p>${esc(enqWhen(e.created_at))}${facts.filter(Boolean).length ? ' · ' + facts.filter(Boolean).map(esc).join(' · ') : ''}</p>
          <p class="ad-enq-contact"><a href="mailto:${esc(e.email)}?subject=${encodeURIComponent(subject)}">${esc(e.email)}</a>${e.phone ? ` · <a href="tel:${esc(String(e.phone).replace(/[^\d+]/g, ''))}">${esc(e.phone)}</a>` : ''}${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">CV / portfolio <i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : (d.portfolio ? ` · CV / portfolio: ${esc(d.portfolio)}` : '')}</p>
          ${e.message ? `<p class="ad-enq-msg">${esc(e.message)}</p>` : ''}
        </div>
        <div class="ad-actions">
          ${wa ? `<a class="ad-btn ghost small" href="https://wa.me/${wa}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}
          ${e.status !== 'replied' ? `<button class="ad-btn ghost small" type="button" data-enqset="${esc(e.id)}:replied"><i class="fa-solid fa-reply"></i> Mark replied</button>` : ''}
          ${e.status !== 'closed' ? `<button class="ad-btn ghost small" type="button" data-enqset="${esc(e.id)}:closed"><i class="fa-solid fa-check"></i> Close</button>` : `<button class="ad-btn ghost small" type="button" data-enqset="${esc(e.id)}:new"><i class="fa-solid fa-rotate-left"></i> Reopen</button>`}
          <button class="ad-btn danger small" type="button" data-enqdel="${esc(e.id)}" aria-label="Delete enquiry from ${esc(e.name)}"><i class="fa-solid fa-trash"></i></button>
        </div>
      </article>`;
    }).join('') : `<p class="pt-empty">${enqShow === 'new' ? 'No new enquiries.' : 'Nothing here.'}</p>`;
  }
  $('openEnq').addEventListener('click', () => busy(async () => { await loadEnq(); renderEnq(); showView('enqView'); }));
  $('enqRefresh').addEventListener('click', () => busy(async () => { await loadEnq(); renderEnq(); toast('Enquiries refreshed.'); }));
  $('enqFilters').addEventListener('click', e => { const b = e.target.closest('[data-enqshow]'); if (b) { enqShow = b.dataset.enqshow; renderEnq(); } });
  $('enqList').addEventListener('click', e => {
    const set = e.target.closest('[data-enqset]'), del = e.target.closest('[data-enqdel]');
    if (set) {
      const [id, status] = set.dataset.enqset.split(':');
      busy(async () => { await DB.setEnquiry(id, status); const x = enq.list.find(q => q.id === id); if (x) x.status = status; showEnqCount(); renderEnq(); });
    }
    if (del) {
      const x = enq.list.find(q => q.id === del.dataset.enqdel);
      if (!x || !confirm(`Delete the enquiry from ${x.name}? This can't be undone.`)) return;
      busy(async () => { await DB.deleteEnquiry(x.id); enq.list = enq.list.filter(q => q !== x); showEnqCount(); renderEnq(); toast('Enquiry deleted.'); });
    }
  });

  /* ---------- Website reach: visitor numbers from Google Analytics (supabase/website-reach.ts) ---------- */
  let reach = {}, reachDays = 28;
  const REACH_PAGES = { '/': 'Home page', '/projects.html': 'Projects', '/about.html': 'About', '/contact.html': 'Contact', '/urban-voices/': 'Urban Voices' };
  const REACH_FROM = {
    'Direct': 'Typed the address, or opened a saved link', 'Organic Search': 'Search (Google, Bing)', 'Organic Social': 'Social media (Instagram, LinkedIn)',
    'Referral': 'A link on another website', 'Organic Maps': 'Maps', 'Email': 'A link in an email', 'Organic Video': 'Video sites', 'AI Assistant': 'AI assistants', 'Unassigned': 'Not known'
  };
  const REACH_ACTS = [['generate_lead', 'Project enquiries sent'], ['job_application', 'Job applications sent'], ['whatsapp_click', 'Clicks on WhatsApp'], ['phone_click', 'Clicks on a phone number'], ['email_click', 'Clicks on the email address']];
  const count = n => (+n || 0).toLocaleString('en-IN');
  const many = (n, one) => `${count(n)} ${one}${+n === 1 ? '' : 's'}`;
  const shortDay = s => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  function reachTable(title, head, unit, rows) { // rows: [name, number, link]
    return `<section class="ad-reach-part"><h2>${title}</h2>${rows.length ? `
      <table class="ad-table"><thead><tr><th>${head}</th><th class="n">${unit}</th></tr></thead><tbody>${rows.map(([name, n, link]) =>
        `<tr><td>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name)}</td><td class="calc">${count(n)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="ad-hint">Nothing in this period yet.</p>'}</section>`;
  }
  function renderReach() {
    $('reachDays').innerHTML = [7, 28, 90].map(d => `<button type="button" class="filter${d === reachDays ? ' active' : ''}" aria-pressed="${d === reachDays}" data-reach="${d}">Last ${d} days</button>`).join('');
    const r = reach;
    if (r.off || r.problem) {
      $('reachBody').innerHTML = `<p class="pt-empty">${r.off ? 'Website reach isn\'t switched on yet, or the internet connection dropped. To switch it on, follow the steps at the top of <code>supabase/website-reach.ts</code>, then click Refresh.' : esc(r.problem)}</p>`;
      return;
    }
    const tile = (label, k) => {
      const n = r.now[k], was = r.before && r.before[k];
      const pct = was ? Math.round((n - was) / was * 100) : null;
      return `<div><dt>${label}</dt><dd>${count(n)}</dd>${pct === null ? '' : `<dd class="ad-reach-was">${pct ? `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} than` : 'Same as'} the ${r.days} days before</dd>`}</div>`;
    };
    const max = Math.max(1, ...r.daily.map(d => d.visitors)), last = r.daily[r.daily.length - 1];
    $('reachBody').innerHTML = `
      <p class="ad-hint">${esc(fmtDate(r.from))} to ${esc(fmtDate(r.to))}${r.from === r.began ? '. Counting began on ' + esc(fmtDate(r.began)) : ''}. Google can take a day or two to finish counting the latest visits. Your own visits to the website are counted too.</p>
      <dl class="ad-reach-sums">${tile('Visitors', 'visitors')}${tile('Visits', 'visits')}${tile('Pages viewed', 'views')}</dl>
      <section class="ad-reach-part">
        <h2>Visitors each day</h2>
        <p class="ad-reach-tip" id="reachTip" aria-live="polite"></p>
        <div class="ad-reach-chart" id="reachChart" tabindex="0" role="group" aria-label="Visitors each day, highest ${count(max)}. Use the left and right arrow keys to read each day.">
          <span class="ad-reach-max" aria-hidden="true">${count(max)}</span>
          ${r.daily.map((d, i) => `<span class="ad-reach-day" data-day="${i}"><i style="height:${(d.visitors / max * 100).toFixed(2)}%"></i></span>`).join('')}
        </div>
        <div class="ad-reach-ends"><span>${esc(shortDay(r.from))}</span><span>${r.from === last.date ? '' : esc(shortDay(last.date))}</span></div>
        <details class="ad-vdue-more"><summary>Show as a table</summary><table class="ad-table"><thead><tr><th>Day</th><th class="n">Visitors</th><th class="n">Pages viewed</th></tr></thead><tbody>${[...r.daily].reverse().map(d => `<tr><td>${esc(fmtDate(d.date))}</td><td class="calc">${count(d.visitors)}</td><td class="calc">${count(d.views)}</td></tr>`).join('')}</tbody></table></details>
      </section>
      <div class="ad-reach-grid">
        ${reachTable('Most viewed pages', 'Page', 'Views', r.pages.map(p => [REACH_PAGES[p.path] || p.title.split(' | ')[0] || p.path, p.views, /^\/(?!\/)/.test(p.path) ? 'https://urbanarchstudio.in' + p.path : '']))}
        ${reachTable('How people found the website', 'Came from', 'Visits', r.sources.map(s => [REACH_FROM[s.name] || s.name, s.visits]))}
        ${reachTable('Where visitors are', 'City', 'Visitors', r.cities.map(c => {
          const known = x => x && x !== '(not set)';
          return [[c.city, c.country].filter(known).join(', ') || 'Not known', c.visitors];
        }))}
        ${reachTable('Getting in touch', 'What they did', 'Times', REACH_ACTS.map(([k, l]) => [l, r.actions[k]]))}
      </div>`;
    reachDay(r.daily.length - 1);
  }
  let reachAt = 0;
  function reachDay(i) { // the day whose numbers are written above the chart
    const d = reach.daily[i];
    if (!d) return;
    reachAt = i;
    $('reachTip').innerHTML = `<b>${esc(fmtDate(d.date))}</b> ${many(d.visitors, 'visitor')}, ${many(d.views, 'page')} viewed`;
    $('reachChart').querySelectorAll('.ad-reach-day').forEach((el, n) => el.classList.toggle('on', n === i));
  }
  const loadReach = days => busy(async () => {
    const next = DB ? await DB.reach(days) : { off: true };
    reach = next; reachDays = days; renderReach();
    if ($('reachView').hidden) showView('reachView');
  });
  $('openReach').addEventListener('click', () => loadReach(reachDays));
  $('reachRefresh').addEventListener('click', () => loadReach(reachDays));
  $('reachDays').addEventListener('click', e => { const b = e.target.closest('[data-reach]'); if (b) loadReach(+b.dataset.reach); });
  ['pointerover', 'click'].forEach(t => $('reachBody').addEventListener(t, e => { const d = e.target.closest('[data-day]'); if (d) reachDay(+d.dataset.day); }));
  $('reachBody').addEventListener('keydown', e => {
    if (e.target.id !== 'reachChart' || !/^Arrow(Left|Right)$/.test(e.key)) return;
    e.preventDefault(); reachDay(reachAt + (e.key === 'ArrowLeft' ? -1 : 1));
  });

  /* ---------- Notifications: client logins (supabase/client-logins.sql) ---------- */
  let chosen = []; // what clients chose (Selections), newest first
  const unseen = () => [...logins.list, ...chosen].filter(v => !v.seen_at);
  function showNoteCount() {
    const n = unseen().length, c = $('noteCount');
    c.hidden = !n; c.textContent = n > 99 ? '99+' : n;
    $('openNotes').setAttribute('aria-label', n ? `Notifications, ${n} new` : 'Notifications');
  }
  function renderNotes() {
    if (logins.off && !chosen.length) {
      $('noteList').innerHTML = '<p class="pt-empty">Login notifications aren\'t switched on yet. In Supabase → SQL Editor, run the file <code>supabase/client-logins.sql</code> once, then click Refresh.</p>';
      return;
    }
    $('noteList').innerHTML = [...logins.list, ...chosen].sort((x, y) => new Date(y.visited_at || y.chosen_at) - new Date(x.visited_at || x.chosen_at)).map(v => {
      if (v.chosen_at) {
        const p = window.portalPickOf(v), pr = data.projects.find(x => x.id === v.project_id), s = v.selection || {};
        return `
      <article class="ad-card ad-enq${v.seen_at ? '' : ' is-new'}">
        <div>
          <h3>${esc(p.by)} chose ${esc(p.name)}</h3>
          <p>${esc([[s.room, s.item].filter(Boolean).join(', '), pr && (pr.project.title || 'Untitled project'), enqWhen(v.chosen_at)].filter(Boolean).join(' · '))}</p>
          ${p.note ? `<p>Comment: ${esc(p.note)}</p>` : ''}
        </div>
        ${v.seen_at ? '' : '<div class="ad-actions"><span class="chip warn"><i class="fa-solid fa-circle"></i>New</span></div>'}
      </article>`;
      }
      const c = clientOf(v.client_username), on = projectsOn(v.client_username).map(p => p.project.title || 'Untitled project');
      return `
      <article class="ad-card ad-enq${v.seen_at ? '' : ' is-new'}">
        <div>
          <h3>${esc((c && c.name) || v.client_username)} logged in</h3>
          <p>${esc(enqWhen(v.visited_at))}${on.length ? ` · ${esc(on.join(', '))}` : ''} · Username: <code>${esc(v.client_username)}</code></p>
        </div>
        ${v.seen_at ? '' : '<div class="ad-actions"><span class="chip warn"><i class="fa-solid fa-circle"></i>New</span></div>'}
      </article>`;
    }).join('') || '<p class="pt-empty">Nothing yet. Client logins and selections will show here.</p>';
  }
  // opening the screen counts as seeing them: they stay marked New on it until it is opened or refreshed again
  async function openNotes() {
    await loadLogins(); renderNotes(); showView('noteView');
    const news = unseen();
    if (!news.length) return;
    const top = news.find(v => v.visited_at), ids = news.filter(v => v.chosen_at).map(v => v.id);
    if (top) await DB.loginsSeen(top.id);
    if (ids.length) await DB.choicesSeen(ids);
    news.forEach(v => { v.seen_at = new Date().toISOString(); });
    showNoteCount();
  }
  async function loadLogins() { [logins, chosen] = DB ? await Promise.all([DB.logins(), DB.choices()]) : [{ off: true, list: [] }, []]; showNoteCount(); }
  const firstLogins = () => loadLogins().then(() => { if (!$('listView').hidden) renderList(); }).catch(() => {});
  $('openNotes').addEventListener('click', () => busy(openNotes));
  $('noteRefresh').addEventListener('click', () => busy(async () => { await openNotes(); toast('Notifications refreshed.'); }));
  // look for new logins every minute while the project list is on screen
  setInterval(() => {
    if (document.hidden || $('listView').hidden || working || logins.off) return;
    const top = (logins.list[0] || {}).id;
    loadLogins().then(() => { if ((logins.list[0] || {}).id !== top && !$('listView').hidden) renderList(); }).catch(() => {});
  }, 60000);

  /* ---------- To do: the studio's own tasks, in studio-library/todo.json, which only staff can read ---------- */
  // task: { id, text, pid (a project's id, 'other:' and a name for a project that is not on the portal, or ''), who, due, pri (a key of PRI; none: normal, shown as Soon), added, done (the date it was ticked, or null) }
  const TODO = 'todo.json';
  const PRI = { urgent: ['Urgent', 'fa-fire'], normal: ['Soon', 'fa-hourglass-half'], free: ['Can wait', 'fa-mug-hot'] };
  const priOf = t => (PRI[t.pri] ? t.pri : 'normal'), priOpts = on => Object.entries(PRI).map(([k, [name]]) => `<option value="${k}"${k === on ? ' selected' : ''}>${name}</option>`).join('');
  let todos = [], todoSeg = 'open', todoEdit = null, todoNew = newId();
  let todoBy = 'date'; // how the list is grouped, kept in this browser
  try { todoBy = ['date', 'pid', 'who'].find(k => k === localStorage.getItem('uas-todo-by')) || 'date'; } catch (x) { /* private mode */ }
  const showTodoCount = () => { // in the menu: tasks due today or late
    const n = todos.filter(t => !t.done && isDate(t.due) && dayDiff(t.due) <= 0).length, c = $('todoCount');
    c.hidden = !n; c.textContent = n; c.title = `${n} due today or late`;
  };
  // projects that are not on the portal: only their name is kept, in the task itself
  const OTHER = 'other:', NEW = '+', isOther = id => String(id || '').startsWith(OTHER), sameName = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const onPortal = name => data.projects.find(p => sameName(p.project.title) === sameName(name));
  // once a project of that name is on the portal, its tasks belong to it
  const linkTodos = list => list.map(t => { const p = isOther(t.pid) && onPortal(t.pid.slice(OTHER.length)); return p ? { ...t, pid: p.id } : t; });
  const otherPid = name => { // a name already in use, on the portal or in the list, is not added a second time
    const p = onPortal(name), t = todos.find(x => isOther(x.pid) && sameName(x.pid.slice(OTHER.length)) === sameName(name));
    return p ? p.id : t ? t.pid : OTHER + name.replace(/\s+/g, ' ');
  };
  async function loadTodos() { const f = await DB.studioFile(TODO); todos = linkTodos((f.data && f.data.items) || []); showTodoCount(); }
  // every change goes on top of the list as it is on the server now, so two people can use it at the same time.
  // One at a time: a change made while another is being saved waits for it
  let todoTurn = Promise.resolve();
  const changeTodos = fn => (todoTurn = todoTurn.then(async () => {
    while (working) await new Promise(r => setTimeout(r, 80));
    return busy(() => putTodos(fn));
  }));
  const putTodos = async fn => {
    for (let k = 0; ; k++) {
      const f = await DB.studioFile(TODO), list = fn(linkTodos((f.data && f.data.items) || []));
      try { await DB.saveStudioFile(TODO, { items: list }, f.ver); todos = list; break; } catch (x) { if (!x.conflict || k > 2) throw x; }
    }
    showTodoCount();
  };
  const changeTodo = (id, v) => changeTodos(list => {
    if (!list.some(t => t.id === id)) throw new Error('This task was deleted in another window. Open To do again to refresh the list.');
    return list.map(t => (t.id === id ? { ...t, ...v } : t));
  });
  const projName = id => { if (isOther(id)) return id.slice(OTHER.length); const p = data.projects.find(x => x.id === id); return p ? p.project.title || 'Untitled project' : 'Deleted project'; };
  const projOpts = on => {
    const opt = id => `<option value="${esc(id)}"${id === on ? ' selected' : ''}>${esc(projName(id))}</option>`;
    const own = [...new Set([...data.projects.map(p => p.id), ...(on && on !== NEW && !isOther(on) ? [on] : [])])];
    const others = [...new Set([...todos.map(t => t.pid), on].filter(isOther))].sort((a, b) => projName(a).localeCompare(projName(b)));
    return `<option value="">No project</option>${own.map(opt).join('')}${others.length ? `<optgroup label="Not on the portal">${others.map(opt).join('')}</optgroup>` : ''}<option value="${NEW}"${on === NEW ? ' selected' : ''}>Other project…</option>`;
  };
  const todoFields = (t, btns) => `
    <label class="ad-buy-f what"><span>Task</span><input class="ad-in" name="text" value="${esc(t.text || '')}" maxlength="300" placeholder="e.g. Send tile samples to the client" autocomplete="off"></label>
    <label class="ad-buy-f proj"><span>Project</span><select class="ad-in" name="pid">${projOpts(t.pid)}</select><input class="ad-in" name="other" value="${esc(t.other || '')}" maxlength="100" placeholder="Name of the project" aria-label="Name of the project" autocomplete="off"${t.pid === NEW ? '' : ' hidden'}></label>
    <label class="ad-buy-f"><span>Who</span><input class="ad-in" name="who" value="${esc(t.who || '')}" maxlength="60" list="todoWho" placeholder="Optional" autocomplete="off"></label>
    <label class="ad-buy-f"><span>Due date</span><input class="ad-in" name="due" type="date" value="${esc(t.due || '')}"></label>
    <label class="ad-buy-f"><span>Marking</span><select class="ad-in" name="pri">${priOpts(priOf(t))}</select></label>
    <div class="ad-todo-btns">${btns}</div>`;
  const todoRead = f => ({ text: f.elements.text.value.trim(), pid: f.elements.pid.value, other: f.elements.other.value.trim(), who: f.elements.who.value.trim(), due: isDate(f.elements.due.value) ? f.elements.due.value : null, pri: f.elements.pri.value });
  // the task as it is to be saved, or null if something is missing
  const todoTask = f => {
    const { other, ...v } = todoRead(f), miss = (name, msg) => { toast(msg); f.elements[name].focus(); return null; };
    if (!v.text) return miss('text', 'Write the task first.');
    if (v.pid === NEW && !other) return miss('other', 'Write the name of the project.');
    return v.pid === NEW ? { ...v, pid: otherPid(other) } : v;
  };
  const todoOther = f => { f.elements.other.hidden = f.elements.pid.value !== NEW; }; // the name box shows only when it is needed
  const todoAddForm = pid => { $('todoForm').innerHTML = todoFields({ pid }, '<button class="ad-btn small" type="submit"><i class="fa-solid fa-plus"></i> Add</button>'); };
  const todoWhen = t => {
    if (t.done) return `<span class="chip good"><i class="fa-solid fa-circle-check"></i>Done ${fmtDate(t.done)}</span>`;
    if (!isDate(t.due)) return '';
    const n = dayDiff(t.due);
    return n < 0 ? `<span class="chip bad"><i class="fa-solid fa-circle-exclamation"></i>${-n} day${n === -1 ? '' : 's'} late</span>` : n === 0 ? '<span class="chip warn"><i class="fa-solid fa-clock"></i>Due today</span>'
      : `<span class="chip ${n <= 7 ? 'warn' : 'idle'}"><i class="fa-regular fa-calendar"></i>${n === 1 ? 'Tomorrow' : fmtDate(t.due)}</span>`;
  };
  // the list in groups: [[heading, tasks]], without the empty ones. L is in order already (urgent first, then by date), so each group is too
  function todoGroups(L) {
    const by = (key, name, none) => {
      const m = new Map();
      L.forEach(t => { const k = key(t); if (!m.has(k)) m.set(k, [name(t), []]); m.get(k)[1].push(t); });
      const rest = m.get(''); m.delete('');
      return [...[...m.values()].sort((a, b) => a[0].localeCompare(b[0])), ...(rest ? [[none, rest[1]]] : [])];
    };
    if (todoBy === 'pid') return by(t => t.pid || '', t => projName(t.pid), 'No project');
    if (todoBy === 'who') return by(t => (t.who || '').toLowerCase().replace(/\s+/g, ' '), t => t.who, 'No name yet');
    if (todoSeg === 'done') return L.length ? [['', L]] : [];
    const n = t => (isDate(t.due) ? dayDiff(t.due) : null), pick = f => L.filter(t => n(t) !== null && f(n(t)));
    return [['Late', pick(d => d < 0)], ['Today', pick(d => d === 0)], ['Next 7 days', pick(d => d > 0 && d <= 7)], ['Later', pick(d => d > 7)], ['No date', L.filter(t => n(t) === null)]].filter(g => g[1].length);
  }
  function drawTodos() {
    const open = document.querySelector('[data-todoform]'), typed = open && open.dataset.todoform === todoEdit ? todoRead(open) : {}; // an edit under way is kept
    const was = $('todoFilter').value || 'all', used = new Set(todos.map(t => t.pid).filter(Boolean));
    if (was !== 'all' && was !== 'none') used.add(was);
    $('todoFilter').innerHTML = `<option value="all">All projects</option><option value="none">No project</option>${[...used].map(id => `<option value="${esc(id)}">${esc(projName(id))}</option>`).join('')}`;
    $('todoFilter').value = was;
    const pick = $('todoForm').elements.pid; pick.innerHTML = projOpts(pick.value); // with any name just added or no longer used
    const L = todos.filter(t => was === 'all' || (was === 'none' ? !t.pid : t.pid === was)), on = L.filter(t => !t.done), off = L.filter(t => t.done);
    const rank = t => ['urgent', 'normal', 'free'].indexOf(priOf(t)), hot = t => (rank(t) ? 1 : 0); // urgent ones first, then by date
    on.sort((a, b) => hot(a) - hot(b) || (a.due || '9999').localeCompare(b.due || '9999') || rank(a) - rank(b)); off.sort((a, b) => b.done.localeCompare(a.done)); // no date: last
    $('todoSeg').innerHTML = [['open', 'To do', on], ['done', 'Done', off]].map(([k, t, l]) => `<button type="button" role="tab" data-todoseg="${k}" aria-selected="${todoSeg === k}">${t} (${l.length})</button>`).join('');
    $('todoBy').innerHTML = [['date', 'Date'], ['pid', 'Project'], ['who', 'Person']].map(([k, t]) => `<button type="button" data-todoby="${k}" aria-pressed="${todoBy === k}">${t}</button>`).join('');
    $('todoWho').innerHTML = [...new Set(todos.map(t => t.who).filter(Boolean))].sort().map(w => `<option value="${esc(w)}">`).join('');
    const row = t => (t.id === todoEdit
      ? `<form class="ad-todo-form ad-todo-edit" data-todoform="${esc(t.id)}" novalidate>${todoFields({ ...t, ...typed }, '<button class="ad-btn small" type="submit">Save</button><button class="ad-btn ghost small" type="button" data-todocancel>Cancel</button>')}</form>`
      : `<div class="ad-todo${t.done ? ' done' : ''}">
        <label class="ad-todo-tick"><input type="checkbox" data-tododone="${esc(t.id)}"${t.done ? ' checked' : ''} aria-label="Done: ${esc(t.text)}"></label>
        <div class="ad-todo-text"><b>${esc(t.text)}</b><small>${esc([todoBy !== 'pid' && t.pid && projName(t.pid), todoBy !== 'who' && t.who].filter(Boolean).join(' · '))}</small></div>
        <div class="ad-todo-when">${t.done ? '' : `<span class="ad-todo-pri ${priOf(t)}"><i class="fa-solid ${PRI[priOf(t)][1]}" aria-hidden="true"></i><select data-todopri="${esc(t.id)}" aria-label="Marking of ${esc(t.text)}">${priOpts(priOf(t))}</select></span>`}<span>${todoWhen(t)}</span></div>
        <div class="ad-row-btns"><button class="ad-icon" type="button" data-todoedit="${esc(t.id)}" aria-label="Edit ${esc(t.text)}"><i class="fa-solid fa-pen"></i></button><button class="ad-icon del" type="button" data-tododel="${esc(t.id)}" aria-label="Delete ${esc(t.text)}"><i class="fa-solid fa-trash"></i></button></div>
      </div>`);
    $('todoList').innerHTML = todoGroups(todoSeg === 'open' ? on : off).map(([name, l]) => `<section class="ad-todo-group">${name ? `<h2>${todoBy === 'date' && name === 'Late' ? '<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>' : ''}${esc(name)} <small>${l.length}</small></h2>` : ''}${l.map(row).join('')}</section>`).join('')
      || `<p class="pt-empty">${todoSeg === 'done' ? 'Nothing ticked off yet.' : L.length ? 'All done.' : 'No tasks yet. Add the first one above.'}</p>`;
  }
  $('openTodo').addEventListener('click', () => busy(async () => { await loadTodos(); todoSeg = 'open'; todoEdit = null; $('todoFilter').innerHTML = ''; todoAddForm(''); drawTodos(); showView('todoView'); }));
  $('todoFilter').addEventListener('change', e => {
    const v = e.target.value; todoEdit = null; drawTodos();
    $('todoForm').elements.pid.value = v === 'all' || v === 'none' ? '' : v; // a new task is likely for the project on show
    todoOther($('todoForm'));
  });
  $('todoBy').addEventListener('click', e => {
    const b = e.target.closest('[data-todoby]');
    if (!b) return;
    todoBy = b.dataset.todoby;
    try { localStorage.setItem('uas-todo-by', todoBy); } catch (x) { /* private mode */ }
    drawTodos(); document.querySelector(`[data-todoby="${todoBy}"]`).focus();
  });
  $('todoSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-todoseg]');
    if (b) { todoSeg = b.dataset.todoseg; todoEdit = null; drawTodos(); document.querySelector(`[data-todoseg="${todoSeg}"]`).focus(); }
  });
  $('todoForm').addEventListener('submit', async e => {
    e.preventDefault();
    const v = todoTask(e.target), id = todoNew; // the same id if it has to be sent again, so it can't be added twice
    if (!v) return;
    e.target.inert = true;
    const ok = await changeTodos(list => [...list.filter(t => t.id !== id), { id, ...v, added: todayISO, done: null }]);
    $('todoForm').inert = false;
    if (!ok) return;
    todoNew = newId(); todoSeg = 'open';
    const f = $('todoFilter').value;
    if (f !== 'all' && f !== (v.pid || 'none')) $('todoFilter').value = 'all'; // so the new task is on show
    todoAddForm(v.pid); drawTodos(); $('todoForm').elements.text.focus();
  });
  $('todoView').addEventListener('change', e => {
    if (e.target.name !== 'pid') return;
    const f = e.target.form; todoOther(f);
    if (!f.elements.other.hidden) f.elements.other.focus();
  });
  $('todoList').addEventListener('submit', async e => {
    e.preventDefault();
    const v = todoTask(e.target);
    if (!v) return;
    const f = e.target, id = todoEdit;
    f.inert = true;
    if (await changeTodo(id, v)) { if (todoEdit === id) todoEdit = null; drawTodos(); toast('Task saved.'); }
    f.inert = false;
  });
  $('todoList').addEventListener('change', async e => {
    const pid = e.target.dataset.todopri;
    if (pid) {
      const v = e.target.value;
      if (await changeTodo(pid, { pri: v })) toast(`Marked as “${PRI[v][0]}”.`);
      drawTodos(); document.querySelector(`[data-todopri="${pid}"]`)?.focus({ preventScroll: true }); return;
    }
    const id = e.target.dataset.tododone, on = e.target.checked;
    if (!id) return;
    if (await changeTodo(id, { done: on ? todayISO : null })) toast(on ? 'Done. You can find it under “Done”.' : 'Back on the to do list.');
    drawTodos(); // if it could not be saved, the tick goes back
  });
  $('todoList').addEventListener('click', async e => {
    const b = e.target.closest('button'), d = b && b.dataset;
    if (!b) return;
    if (d.todoedit) { todoEdit = d.todoedit; drawTodos(); document.querySelector('[data-todoform]').elements.text.focus(); }
    else if (d.todocancel !== undefined) { todoEdit = null; drawTodos(); }
    else if (d.tododel) {
      const t = todos.find(x => x.id === d.tododel);
      if (t && confirm(`Delete “${t.text}”?`) && await changeTodos(list => list.filter(x => x.id !== t.id))) { drawTodos(); toast('Task deleted.'); }
    }
  });

  /* ---------- Staff log in ---------- */
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('loginError'), btn = f.querySelector('.pt-submit');
    const oops = msg => { err.textContent = msg; err.hidden = false; };
    const u = f.username.value.trim().toLowerCase(), p = f.password.value;
    if (!u || !p) return oops('Please enter your username and password.');
    if (!DB) return oops('The login service didn\'t load. Check your internet connection and refresh the page.');
    btn.disabled = true; btn.textContent = 'Logging in…';
    try {
      await DB.login('staff', u, p);
      if (!(await DB.isStaff('staff'))) { await DB.logout('staff'); return oops('This login isn\'t a studio staff login.'); }
      await reload(); await splitRows();
      err.hidden = true; renderList(); showView('listView'); loadEnq().catch(() => {}); firstLogins(); loadAllBuys().catch(() => {}); loadTold().catch(() => {}); loadTodos().catch(() => {}); fromClientView();
    } catch (x) {
      await DB.logout('staff');
      oops(x.code === 'email_not_confirmed' || /not confirmed/i.test(x.message)
        ? 'This login isn\'t confirmed yet. In Supabase, delete the user and add it again with “Auto Confirm User” ticked.'
        : x.status === 400 || /invalid/i.test(x.message) ? 'That username and password don\'t match.'
        : /fetch|network/i.test(x.message) ? 'Couldn\'t reach the server. Check your internet connection and try again.'
        : `Logged in, but the database said: ${x.message}`);
    } finally { btn.disabled = false; btn.textContent = 'Log in'; }
  });
  document.querySelector('.pt-show').addEventListener('click', e => {
    const inp = $('loginForm').password, b = e.currentTarget, on = inp.type === 'password';
    inp.type = on ? 'text' : 'password';
    b.innerHTML = `<i class="fa-regular ${on ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
  });
  $('logout').addEventListener('click', async () => {
    if (DB) await DB.logout('staff');
    data = { clients: [], projects: [] }; enq = { off: false, list: [] }; showEnqCount(); logins = { off: false, list: [] }; showNoteCount(); todos = []; showTodoCount();
    $('loginForm').reset(); showView('loginView');
  });

  // "Back to studio portal" in the client's view: open the project it was showing
  function fromClientView() {
    const section = { '#todo': 'openTodo', '#enquiries': 'openEnq', '#notifications': 'openNotes', '#materials': 'openMats', '#reach': 'openReach' }[location.hash]; // from the site page's menu
    if (section) { history.replaceState(null, '', location.pathname + location.search); $(section).click(); return; }
    const m = location.hash.match(/^#project=(.+)$/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    const id = decodeURIComponent(m[1]);
    if (data.projects.some(p => p.id === id)) openProject(id);
  }

  // already logged in on this browser? go straight to the list
  showView(null);
  // the phone's back swipe: closes a pop-up first, then goes back to the list of projects (back.js)
  if (window.UASBack) window.UASBack([
    ...views.filter(v => v !== 'loginView' && v !== 'listView').map(v => ({ on: $(v), open: () => !$(v).hidden, close: () => $(v === 'editView' ? 'backToList' : 'openList').click() })),
    ...document.querySelectorAll('dialog')].map(x => (x.nodeName ? window.UASBack.dialog(x) : x)));
  (async () => {
    try {
      if (DB && await DB.user('staff') && await DB.isStaff('staff')) { await reload(); await splitRows(); renderList(); showView('listView'); loadEnq().catch(() => {}); firstLogins(); loadAllBuys().catch(() => {}); loadTold().catch(() => {}); loadTodos().catch(() => {}); fromClientView(); return; }
    } catch (e) { /* not logged in, or offline: show the login */ }
    showView('loginView');
  })();
})();

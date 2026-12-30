/* Client portal. Real clients log in against the studio's database (portal-db.js / Supabase), which sends
   the page only that client's projects. The "demo" login shows the made-up sample in data/portal-demo.js
   and never touches the database. */
(() => {
  if (!window.portalData) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const day = s => (s ? new Date(s + 'T00:00:00') : null);
  const now = new Date();
  const TODAY = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // local date, not UTC
  const fmtDate = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => s ? day(s).toLocaleDateString('en-IN', opts) : '';
  const shortDate = s => fmtDate(s, { day: 'numeric', month: 'short' });
  const rupees = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const lakh = n => n >= 100000 ? `₹${(n / 100000).toFixed(n >= 1000000 ? 1 : 2)} lakh` : rupees(n);
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);
  // who is logged in, and which of their projects is open: { user, project }
  const session = {
    get: () => {
      try {
        const v = sessionStorage.getItem('uas-portal-client');
        if (!v) return null;
        if (v[0] === '{') return JSON.parse(v);
        return { project: v }; // older format: just a project id
      } catch (e) { return null; }
    },
    set: v => { try { v ? sessionStorage.setItem('uas-portal-client', JSON.stringify(v)) : sessionStorage.removeItem('uas-portal-client'); } catch (e) { /* ignore */ } }
  };
  // the demo login: made-up sample data that stays in the page
  const SAMPLE = window.portalNormalize(JSON.parse(JSON.stringify(window.PORTAL_SAMPLE)));
  let DATA = { clients: [], projects: [] };
  let MODE = null; // 'demo', 'client' (a real client) or 'staff' (studio staff using "View as client")
  const PH = src => (window.UASDB ? window.UASDB.photoUrl(src) : src); // private site photos -> signed links
  const TYPES = { architecture: 'Architecture', interior: 'Interior Design', landscape: 'Landscape Design', management: 'Project Management' };
  const projectsOf = user => DATA.projects.filter(x => x.login && String(x.login.username).toLowerCase() === String(user).toLowerCase());
  let USER = null; // username of the logged-in client

  /* ---------- Numbers worked out from one project's data ---------- */
  let M = null; // the logged-in project, with everything derived from it
  function compute(pr) {
    // a group's items come first, then each sub-group's (a room, say, which can hold sub-groups of its own)
    const groups = (pr.boq || []).map((g, gi) => ({ g, gi, rows: window.portalBoq.rows(g) })).filter(x => x.rows.length).map(({ g, gi, rows: items }) => {
      const amount = items.reduce((s, i) => s + i.amount, 0);
      const doneAmt = items.reduce((s, i) => s + i.amount * i.done / 100, 0);
      return { group: g.group, gi, items, amount, done: amount ? doneAmt / amount * 100 : 0 };
    });
    const contract = groups.reduce((s, g) => s + g.amount, 0);
    const overall = contract ? groups.reduce((s, g) => s + g.amount * g.done / 100, 0) / contract * 100 : 0;
    const gstPct = Math.max(0, +((pr.project || {}).gst) || 0), gst = contract * gstPct / 100, total = contract + gst; // payments are shares of the total with GST
    const statusOf = p => (p.full ? 'paid' : p.due && day(p.due) < TODAY ? 'overdue' : p.due && daysBetween(TODAY, day(p.due)) <= 30 ? 'due' : 'upcoming');
    // what has been received against it, in one go or in parts (portalPay): got, left, full, rows
    const withPay = (p, base, gst) => { const amount = base + gst, x = { ...p, base, gst, amount, ...window.portalPay(p, amount) }; return { ...x, status: statusOf(x) }; };
    // instalments are shares of the BOQ value; a project without a BOQ has typed amounts (amt), and its total is their sum
    // while the BOQ awaits approval they follow the studio's latest BOQ (a tentative schedule); see portalBoq.payState
    window.portalBoq.off = !!DATA.approvalsOff;
    const payState = window.portalBoq.payState(pr), pc = window.portalBoq.payContract(pr);
    // a tentative schedule from a BOQ the studio hasn't sent yet: shown to the client under Payments, so they can see
    // where the amounts come from (once sent, it is the BOQ in the BOQ section)
    const srcBoq = payState.state === 'tentative' && pr.boqDraft ? payState.boq.map((g, gi) => ({ group: g.group || 'Items', gi, items: window.portalBoq.rows(g) })).filter(x => x.items.length) : null;
    const payBase = pc > 0 ? pc : (pr.payments || []).reduce((s, p) => s + Math.max(0, +p.amt || 0), 0), payGst = payBase * gstPct / 100;
    const pays = (pr.payments || []).map(p => {
      const f = (+p.pct || 0) / 100, base = payBase * f, pgst = p.noGst ? 0 : payGst * f;
      return withPay(p, base, pgst);
    }).map((p, i) => ({ ...p, src: `payments:${i}` }));
    // the design fee: a lump sum of its own, split into stages; and the vendor payments the studio chose to show
    const P0 = pr.project || {}, fee = Math.max(0, +P0.designFee || 0), feeGstPct = Math.max(0, +P0.designGst || 0);
    const design = fee ? (pr.designPays || []).map(p => {
      const base = fee * (+p.pct || 0) / 100, g = p.noGst ? 0 : base * feeGstPct / 100;
      return withPay(p, base, g);
    }).map((p, i) => ({ ...p, src: `designPays:${i}` })) : [];
    const vendors = (pr.vendorPays || []).map((v, i) => ({ ...v, src: `vendorPays:${i}` })).filter(v => v.show).map(v => {
      const base = Math.max(0, +v.amount || 0), g = base * Math.max(0, +v.gst || 0) / 100;
      return { ...withPay(v, base, g), milestone: [v.vendor, v.work].filter(Boolean).join(' · ') || 'Vendor', gstPct: Math.max(0, +v.gst || 0) };
    }).reverse().sort((a, b) => (b.paid || b.due || '9999-99-99').localeCompare(a.paid || a.due || '9999-99-99')); // newest first, by date paid, or due until then; no date on top (as on the staff page)
    const payTotal = payBase + payGst * (1 - pays.filter(p => p.noGst).reduce((s, p) => s + (+p.pct || 0), 0) / 100); // what the client pays
    const paid = pays.reduce((s, p) => s + p.got, 0);
    const isDue = p => p.status === 'overdue' || p.status === 'due';
    const cDueAmt = pays.filter(isDue).reduce((s, p) => s + p.left, 0); // the contract's part, for its payment bar
    // everything due now: contract instalments, design fee stages and shown vendor payments
    const dueNow = [...pays.filter(isDue), ...design.filter(isDue).map(p => ({ ...p, milestone: `Design fee: ${p.milestone}` })), ...vendors.filter(isDue).map(p => ({ ...p, milestone: `Vendor: ${p.milestone}` }))];
    const dueAmt = dueNow.reduce((s, p) => s + p.left, 0);
    const X = window.portalParts(pr);
    const stages = (X.timeline ? pr.stages || [] : []).filter(s => s.planned && s.planned[0] && s.planned[1]).map(s => {
      const [ps, pe] = s.planned.map(day), [as, ae] = (s.actual || []).map(day);
      const progress = +s.progress || 0;
      let status, late = 0;
      if (progress >= 100) { status = 'done'; late = ae ? daysBetween(pe, ae) : 0; }
      else if (as) { status = 'active'; late = Math.max(0, daysBetween(ps, as)); }
      else { status = TODAY > ps ? 'late' : 'upcoming'; late = TODAY > ps ? daysBetween(ps, TODAY) : 0; }
      return { ...s, progress, ps, pe, as, ae, status, late };
    });
    const active = stages.filter(s => s.status === 'active');
    const lastDone = stages.filter(s => s.status === 'done').pop();
    const behind = lastDone ? Math.max(0, lastDone.late) : 0;
    const updates = [...(pr.updates || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const files = (pr.drawings || []).map((d, k) => ({ ...d, k })).sort((a, b) => (b.date || '').localeCompare(a.date || '')), drawings = files.filter(d => !d.is3d), views = files.filter(d => d.is3d);
    const end = P0.handedOver || P0.handoverNow || P0.handover || null; // handover as it stands now: done, revised or planned
    return { pr, X, end, P: pr.project || {}, groups, contract, payBase, payState, srcBoq, gstPct, gst, total, payTotal, overall, pays, paid, dueNow, dueAmt, cDueAmt, design, fee, feeGstPct, vendors, stages, active, behind, updates, drawings, views };
  }

  const chip = (kind, icon, text) => `<span class="chip ${kind}"><i class="fa-solid ${icon}"></i>${esc(text)}</span>`;
  const stageChip = s => ({
    done: s.late > 0 ? chip('good', 'fa-circle-check', `Done, ${s.late} days late`) : chip('good', 'fa-circle-check', 'Done'),
    active: chip('warn', 'fa-circle-half-stroke', `In progress · ${s.progress}%`),
    late: chip('bad', 'fa-circle-exclamation', 'Not started, late'),
    upcoming: chip('idle', 'fa-circle', 'Upcoming')
  }[s.status]);
  const payChip = p => ({
    paid: chip('good', 'fa-circle-check', p.paid ? `Paid ${shortDate(p.paid)}` : 'Paid'),
    overdue: chip('bad', 'fa-circle-exclamation', `Overdue ${daysBetween(day(p.due), TODAY)} days`),
    due: chip('warn', 'fa-clock', 'Due soon'),
    upcoming: chip('idle', p.got ? 'fa-circle-half-stroke' : 'fa-circle', p.got ? 'Part paid' : 'Upcoming')
  }[p.status]);
  // each part received, with the balance after it
  const payRecs = p => p.rows.map(r => `<small class="pay-rec">${r.date ? `${fmtDate(r.date)}: ` : ''}${rupees(r.amt)} received · Balance <b>${rupees(r.left)}</b></small>`).join('');
  const empty = text => `<p class="pt-empty">${esc(text)}</p>`;

  /* ---------- Render ---------- */
  // project start, start on site, handover, and the days gone and left. Only what the studio typed on the staff page
  // (Details) is shown: no start date, no strip. Days elapsed and the bar count from the day work started on site
  function renderDates(P) {
    const start = P.projectStart || P.siteStart, site = day(P.siteStart), end = day(M.end), over = day(P.handedOver), box = $('ptDates');
    box.hidden = !start;
    if (!start) { box.innerHTML = ''; return; }
    const gone = site ? Math.max(0, daysBetween(site, over || TODAY)) : 0, left = end ? Math.max(0, daysBetween(TODAY, end)) : 0;
    const total = site && end ? daysBetween(site, end) : 0;
    const cells = [
      P.projectStart && ['Project start', fmtDate(P.projectStart)],
      P.siteStart && [site > TODAY ? 'Work starts on site' : 'Work started on site', fmtDate(P.siteStart)],
      end && [over ? 'Handed over' : 'Handover', fmtDate(M.end)],
      site && ['Days elapsed', gone.toLocaleString('en-IN'), site > TODAY ? 'Not started on site yet' : 'since work started on site'],
      end && !over && ['Days remaining', left.toLocaleString('en-IN'), end < TODAY ? 'The handover date has passed' : '']
    ].filter(Boolean);
    box.innerHTML = `<dl>${cells.map(([k, v, sub]) => `<div><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>
      ${total > 0 ? `<div class="pt-dates-bar" role="img" aria-label="${gone} days elapsed since work started on site, ${left} days remaining until handover"><span style="width:${Math.min(100, gone / total * 100)}%"></span></div>` : ''}`;
  }
  /* ---------- Dashboard: the four cards, what is waiting for the client, recent activity and what comes next ---------- */
  // All of it comes from what is already in the project. handoverNow (revised) and handedOver are typed by the studio
  // on the staff page (Details); left empty, no delay is guessed
  let actAll = false;
  const nDays = n => `${n} day${n === 1 ? '' : 's'}`;
  function renderHome() {
    const { X, P, pr, contract, end, overall, paid, payTotal, stages, active, dueNow, dueAmt, pays, design, vendors, updates } = M;
    const next = stages.filter(s => s.status === 'upcoming' || s.status === 'late').sort((a, b) => a.ps - b.ps);
    const allDone = X.progress && contract ? overall >= 99.95 : stages.length > 0 && stages.every(s => s.status === 'done');
    const paidPct = payTotal ? Math.min(100, paid / payTotal * 100) : 0;
    const over = dueNow.filter(p => p.status === 'overdue'), overAmt = over.reduce((s, p) => s + p.left, 0);
    const nextDue = [...pays, ...design, ...vendors].filter(p => !p.full && p.due && day(p.due) >= TODAY).sort((a, b) => a.due.localeCompare(b.due))[0];
    const meter = (label, v) => `<div><p><span>${label}</span><b>${Math.round(v)}%</b></p><div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v)}" aria-label="${label}"><span style="width:${v}%"></span></div></div>`;
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    const revised = !!P.handoverNow && P.handoverNow !== P.handover && !P.handedOver;
    const slip = P.handover && (revised || P.handedOver) ? daysBetween(day(P.handover), day(end)) : 0, left = end ? daysBetween(TODAY, day(end)) : 0;
    $('ptKpis').innerHTML = `
      ${X.progress || payTotal ? `<div class="kpi"><span class="kpi-label">Progress</span><div class="kpi-pair">${X.progress ? meter('Work done', overall) : ''}${payTotal ? meter('Paid', paidPct) : ''}</div></div>` : ''}
      ${X.timeline && X.site ? `<div class="kpi"><span class="kpi-label">Now on site</span>
        <span class="kpi-value small">${P.handedOver ? 'Handed over' : active.length ? active.map(s => esc(s.name)).join('<br>') : allDone ? 'Work complete, handover pending' : next[0] ? `Next: ${esc(next[0].name)}` : 'To be confirmed'}</span>
        <span class="kpi-sub">${active.length && !P.handedOver ? active.map(s => `${s.progress}%`).join(' · ') + ' done' : !P.handedOver && !allDone && next[0] ? `Planned from ${shortDate(iso(next[0].ps))}` : ''}</span></div>` : ''}
      ${X.timeline || end ? `<div class="kpi"><span class="kpi-label">${revised ? 'Handover, revised date' : 'Handover'}</span>
        <span class="kpi-value small">${end ? fmtDate(end) : 'To be confirmed'}</span>
        ${P.handover && (revised || P.handedOver) ? `<dl class="kpi-rows">${row('Originally planned', fmtDate(P.handover))}</dl>` : ''}
        ${P.handedOver ? chip('good', 'fa-circle-check', 'Handed over') : !end ? '' : left < 0 ? chip('warn', 'fa-triangle-exclamation', `${revised ? 'Revised' : 'Planned'} date has passed`)
          : slip > 0 ? chip('warn', 'fa-triangle-exclamation', `${nDays(slip)} later than planned`) : slip < 0 ? chip('good', 'fa-circle-check', `${nDays(-slip)} earlier than planned`)
            : `<span class="kpi-sub">${left ? `${nDays(left)} to go` : 'Today'}</span>`}</div>` : ''}
      <div class="kpi"><span class="kpi-label">Amount due</span><span class="kpi-value">${rupees(dueAmt)}</span>
        <dl class="kpi-rows">${overAmt ? row('Overdue', `<span style="color:var(--bad-text)">${rupees(overAmt)}</span>`) : ''}${nextDue ? row('Next due', fmtDate(nextDue.due)) : ''}</dl>
        ${dueAmt ? '' : chip('good', 'fa-circle-check', 'Nothing due')}</div>`;

    // what the client has to do
    const S = boqState(), todo = [];
    dueNow.forEach(p => todo.push({ n: `Payment: ${p.milestone}`, d: `${rupees(p.left)}, due ${fmtDate(p.due)}`, c: p.status === 'overdue' ? payChip(p) : chip('warn', 'fa-clock', 'Due soon'), go: '#payments', b: 'See payment', o: p.status === 'overdue' ? 0 : 2 }));
    if (S.state === 'pending' || S.state === 'unapproved') todo.push({ n: S.state === 'pending' ? 'Revised BOQ' : 'BOQ', d: S.state === 'pending' ? `${S.count} change${S.count === 1 ? '' : 's'} to check and approve` : 'Check the items and approve', c: chip('warn', 'fa-clock', 'Your approval'), go: '#boq', b: 'Review BOQ', o: 1 });
    picks(pr).filter(s => !window.portalPick(pr, s)).forEach(s => todo.push({ n: slName(s), d: `Choose 1 of ${s.opts.length} options${s.by ? ` by ${fmtDate(s.by)}` : ''}`, c: s.by && day(s.by) < TODAY ? chip('bad', 'fa-circle-exclamation', 'Choice overdue') : chip('warn', 'fa-clock', 'Your selection'), go: `#sel-${s.id}`, b: 'Choose', o: 1 }));
    todo.sort((a, b) => a.o - b.o);
    $('homeTodo').innerHTML = `<h2>Pending from you ${todo.length ? `<span class="count">${todo.length} action${todo.length === 1 ? '' : 's'}</span>` : ''}</h2>
      ${todo.length ? `<ul class="todo-list">${todo.map(t => `<li><div><b>${esc(t.n)}</b><small>${esc(t.d)}</small></div>${t.c}<a class="pt-logout small" href="${esc(t.go)}">${t.b}</a></li>`).join('')}</ul>` : '<p class="kpi-sub">Nothing is waiting for you right now.</p>'}`;

    // what has happened, from dates already in the project
    const A = [], add = (d, i, t) => { if (d && day(d) <= TODAY) A.push({ d, i, t }); };
    updates.forEach(u => { const n = (u.photos || []).length; add(u.date, 'fa-helmet-safety', `Site update${u.stage ? `, ${u.stage}` : ''}${n ? `: ${n} photo${n === 1 ? '' : 's'}` : ''}`); });
    (pr.drawings || []).forEach(d => add(d.date, 'fa-ruler-combined', `${d.is3d ? '3D view' : 'Drawing'} shared: ${[d.name || d.fname, d.rev].filter(Boolean).join(' ')}`));
    [...pays, ...design.map(p => ({ ...p, milestone: `Design fee, ${p.milestone}` }))].forEach(p => (p.rows.length ? p.rows : p.paid ? [{ date: p.paid, amt: p.amount }] : []).forEach(r => add(r.date, 'fa-indian-rupee-sign', `Payment received: ${p.milestone}, ${rupees(r.amt)}`)));
    (pr.approvals || []).forEach(a => add(iso(new Date(a.approved_at)), 'fa-circle-check', `You approved BOQ version ${a.version}`));
    (pr.changes || []).forEach(c => add(c.date, 'fa-pen', `Change added: ${c.title}`));
    (pr.snags || []).forEach(s => { add(s.raised, 'fa-list-check', `Snag noted: ${s.title}`); add(s.fixed, 'fa-list-check', `Snag fixed: ${s.title}`); });
    if (!DATA.choicesOff) (pr.choices || []).forEach(c => add(iso(new Date(c.chosen_at)), 'fa-circle-check', `You chose ${window.portalPickOf(c).name} for ${slName(c.selection || {})}`));
    vendors.filter(v => v.paid).forEach(v => add(v.paid, 'fa-indian-rupee-sign', `Vendor payment made: ${v.milestone}, ${rupees(v.got)}`));
    A.sort((a, b) => b.d.localeCompare(a.d));
    $('homeAct').innerHTML = `<h2>Recent activity</h2>${A.length ? `<ul class="act-list">${A.slice(0, actAll ? 40 : 6).map(a => `<li><time datetime="${a.d}">${shortDate(a.d)}</time><i class="fa-solid ${a.i}" aria-hidden="true"></i><span>${esc(a.t)}</span></li>`).join('')}</ul>${A.length > 6 ? `<button class="home-more" type="button" id="homeMore">${actAll ? 'Show less' : 'Show more'}</button>` : ''}` : '<p class="kpi-sub">Nothing yet.</p>'}`;
    $('homeNext').hidden = !stages.length && !end; // no timeline and no handover date: nothing to say
    $('homeNext').innerHTML = `<h2>What happens next</h2>${next.length && !P.handedOver ? `<ul class="next-list">${next.slice(0, 2).map(s => `<li><b>${esc(s.name)}</b><small>Planned ${fmtDate(iso(s.ps))} to ${fmtDate(iso(s.pe))}</small></li>`).join('')}</ul>`
      : `<p class="kpi-sub">${P.handedOver ? 'The project has been handed over.' : allDone ? `Handover${end ? `, ${left < 0 ? 'date to be confirmed' : `${revised ? 'now expected' : 'planned for'} ${fmtDate(end)}`}` : ''}.` : 'No further stages planned.'}</p>`}`;
  }
  $('homeAct').addEventListener('click', e => { if (e.target.id === 'homeMore') { actAll = !actAll; renderHome(); $('homeMore').focus(); } });

  function render() {
    const { X, stages, P, groups, contract, gstPct, gst, total, payTotal, payState, srcBoq, overall, pays, paid, dueNow, dueAmt, cDueAmt, design, fee, feeGstPct, vendors, active, behind, updates } = M;
    $('ptTitle').textContent = P.title || 'Your project';
    $('ptMeta').textContent = [TYPES[P.type], P.location, P.client, P.updated && `Updated ${fmtDate(P.updated)}`].filter(Boolean).join(' · ');
    $('ptSample').hidden = !M.pr.sample;
    markBoq();
    $('allProjects').hidden = projectsOf(USER).length < 2;

    // the parts this project doesn't have (staff page, Details) are left out
    Object.entries({ timeline: X.timeline, progress: X.site, boq: X.boq }).forEach(([id, on]) => { $(id).hidden = document.querySelector(`.pt-tabs a[href="#${id}"]`).hidden = !on; });
    $('boq').classList.toggle('no-done', !X.progress);

    renderHome();
    $('selList').innerHTML = ''; renderSelections();
    renderDates(P);
    renderGantt();
    renderViews();
    renderDrawings();

    $('feed').innerHTML = updates.length ? updates.map(u => `
      <article class="up">
        <div class="up-date">${shortDate(u.date)}<small>${fmtDate(u.date, { year: 'numeric' })}</small></div>
        <div>
          <p class="up-stage">${esc(u.stage)}</p>
          <p class="up-note">${esc(u.note)}</p>
          ${(u.photos || []).length ? `<div class="up-photos">${u.photos.map(src => `<a href="${esc(PH(src))}" target="_blank" rel="noopener"><img src="${esc(PH(src))}" alt="Site photo: ${esc(u.stage)}" loading="lazy"></a>`).join('')}</div>` : ''}
        </div>
      </article>`).join('') : empty('No site updates yet.');

    // defects the studio chose to show (marked "Client sees" on the site page), open ones first
    const snags = [...(M.pr.snags || [])].sort((a, b) => !!a.fixed - !!b.fixed || b.no - a.no), openSnags = snags.filter(s => !s.fixed).length;
    $('snags').hidden = $('snagTab').hidden = !snags.length;
    $('snagNote').textContent = `${openSnags} to fix · ${snags.length - openSnags} fixed`;
    $('snagList').innerHTML = snags.map(s => `
      <article class="up">
        <div class="up-date">${shortDate(s.raised)}<small>${fmtDate(s.raised, { year: 'numeric' })}</small></div>
        <div>
          ${s.room ? `<p class="up-stage">${esc(s.room)}</p>` : ''}
          <p class="up-note">${esc(s.title)}</p>
          ${s.fixed ? chip('good', 'fa-circle-check', `Fixed ${shortDate(s.fixed)}`) : chip('warn', 'fa-circle-half-stroke', 'To be fixed')}
          ${(s.photos || []).length ? `<div class="up-photos">${s.photos.map(src => `<a href="${esc(PH(src))}" target="_blank" rel="noopener"><img src="${esc(PH(src))}" alt="Photo of the snag" loading="lazy"></a>`).join('')}</div>` : ''}
        </div>
      </article>`).join('');

    // changes the studio chose to show (marked "Client sees" on the staff page), newest first; the cost is approved with the BOQ
    const changes = [...(M.pr.changes || [])].sort((a, b) => b.no - a.no), money = n => (n < 0 ? '−' : '+') + rupees(Math.abs(n));
    $('changes').hidden = $('changeTab').hidden = !changes.length;
    $('changeList').innerHTML = changes.map(c => {
      const s = window.portalBoq.changeState(M.pr, c), d = Math.abs(c.days);
      const facts = c.drop ? '' : [+s.cost ? `${money(s.cost)} before GST` : '', d ? `${d} day${d === 1 ? '' : 's'} ${c.days > 0 ? 'more' : 'less'}` : ''].filter(Boolean).join(' · ');
      return `
      <article class="up">
        <div class="up-date">${shortDate(c.date)}<small>${fmtDate(c.date, { year: 'numeric' })}</small></div>
        <div>
          <p class="up-stage">${esc([`Change ${c.no}`, c.room, c.by && `Asked by: ${c.by}`].filter(Boolean).join(' · '))}</p>
          <p class="up-note">${esc(c.title)}</p>
          ${c.detail ? `<p>${esc(c.detail)}</p>` : ''}
          ${facts ? `<p>${facts}</p>` : ''}
          ${{ drop: chip('idle', 'fa-ban', 'Not going ahead'), open: chip('idle', 'fa-clock', 'Cost being worked out'), free: chip('good', 'fa-circle-check', 'No extra cost'),
            todo: chip('idle', 'fa-clock', 'Estimate, not in your BOQ yet'), unsent: chip('idle', 'fa-clock', 'Estimate, not in your BOQ yet'), sent: chip('good', 'fa-circle-check', 'In your BOQ'),
            waiting: `${chip('warn', 'fa-clock', 'Waiting for your approval')} <a href="#boq">Open the BOQ</a>`, approved: chip('good', 'fa-circle-check', `Approved in BOQ version ${s.version}`) }[s.k]}
        </div>
      </article>`;
    }).join('');

    $('boqNote').textContent = groups.length ? `${groups.reduce((s, g) => s + g.items.length, 0)} items${X.progress ? ` · ${Math.round(overall)}% done by value` : ''}` : srcBoq ? `${srcBoq.reduce((s, g) => s + g.items.length, 0)} items · tentative` : '';
    // approval: a banner above the BOQ, and with changes since the last approval, a tag on each changed or new item
    const S = boqState(), chgOf = (g, i) => { const t = S.state === 'pending' && S.diff.items.get(`${g.gi}|${i.key}`); return t && t.status !== 'same' ? t : null; };
    $('boqAp').innerHTML = apPanel(S);
    $('boqList').classList.toggle('only-chg', S.state === 'pending' && onlyChg);
    $('boqList').innerHTML = groups.length ? groups.map((g, k) => { const nChg = g.items.filter(i => chgOf(g, i)).length; return `
      <details class="boq-g${nChg ? ' has-chg' : ''}" id="bg-${k}"${k === 0 || (nChg && onlyChg) ? ' open' : ''}>
        <summary>
          <span class="boq-gname"><b>${esc(g.group)}</b>${nChg ? ` <span class="boq-tag">${nChg} change${nChg === 1 ? '' : 's'}</span>` : ''}</span>
          <span class="done">${Math.round(g.done)}% done<div class="meter thin"><span style="width:${g.done}%"></span></div></span>
          <span class="amt">${rupees(g.amount)}</span>
          <i class="fa-solid fa-chevron-down"></i>
        </summary>
        <div class="pt-table-wrap">
          <table class="pt-table boq-t">
            <thead><tr><th>Item</th><th class="n">Qty</th><th>Unit</th><th class="n">Rate</th><th class="n">Amount</th><th class="n">Done</th></tr></thead>
            <tbody>${g.items.map((i, n) => `${window.portalBoq.heads(g.items, n).map(h => `
              <tr class="boq-sub${h.depth ? ' deep' : ''}" style="--d:${h.depth}"><td colspan="4">${esc(h.name)}</td><td class="n">${rupees(h.amount)}</td><td></td></tr>`).join('')}
              <tr class="${[i.trail.length ? 'in-sub' : '', chgOf(g, i) ? 'chg' : ''].join(' ').trim()}"${i.trail.length ? ` style="--d:${i.trail.length}"` : ''}><td class="strong">${esc(i.name)}${chgTag(chgOf(g, i), i)}</td><td class="n">${i.qty.toLocaleString('en-IN')}</td><td>${esc(i.unit)}</td>
              <td class="n">${rupees(i.rate)}</td><td class="n strong">${rupees(i.amount)}</td>
              <td class="n"><span class="pct"><span>${i.done}%</span><span class="meter thin"><span style="width:${i.done}%"></span></span></span></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </details>`; }).join('') +
      `<div class="boq-total"><span>Total contract value</span><span>${rupees(contract)}</span></div>` +
      (gstPct ? `<div class="boq-total boq-gst"><span>GST ${gstPct}%</span><span>${rupees(gst)}</span></div><div class="boq-total boq-grand"><span>Total including GST</span><span>${rupees(total)}</span></div>` : '') : (srcBoq ? '' : empty('The bill of quantities will appear here once it is ready.'));

    // the studio's tentative BOQ, not yet sent for approval: the payment schedule is worked out from it meanwhile.
    // With nothing sent it stands in for the BOQ; after a BOQ was sent, it shows below it as the coming revision.
    const srcSum = srcBoq ? srcBoq.reduce((s, g) => s + g.items.reduce((t, i) => t + i.amount, 0), 0) : 0;
    $('boqTent').innerHTML = !srcBoq ? '' : `
      ${groups.length ? '<h3 class="pay-h">Tentative revision, not sent yet</h3>' : ''}
      <div class="boq-ap wait"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><div>
        <b>Tentative BOQ</b>
        <p>The studio’s ${groups.length ? 'latest estimate, a revision of the BOQ above' : 'estimate'}, not yet sent for your approval, so items and amounts may still change. Your <a href="#payments">payment schedule</a> is worked out from it for now. Once the studio sends it, you can check and approve it here.</p>
      </div></div>
      ${srcBoq.map((g, k) => { const amt = g.items.reduce((t, i) => t + i.amount, 0); return `
      <details class="boq-g"${k === 0 ? ' open' : ''}>
        <summary>
          <span class="boq-gname"><b>${esc(g.group)}</b></span>
          <span class="done">${g.items.length} item${g.items.length === 1 ? '' : 's'}</span>
          <span class="amt">${rupees(amt)}</span>
          <i class="fa-solid fa-chevron-down"></i>
        </summary>
        <div class="pt-table-wrap">
          <table class="pt-table boq-t">
            <thead><tr><th>Item</th><th class="n">Qty</th><th>Unit</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
            <tbody>${g.items.map((i, n) => `${window.portalBoq.heads(g.items, n).map(h => `
              <tr class="boq-sub${h.depth ? ' deep' : ''}" style="--d:${h.depth}"><td colspan="4">${esc(h.name)}</td><td class="n">${rupees(h.amount)}</td></tr>`).join('')}
              <tr${i.trail.length ? ` class="in-sub" style="--d:${i.trail.length}"` : ''}><td class="strong">${esc(i.name)}</td><td class="n">${i.qty.toLocaleString('en-IN')}</td><td>${esc(i.unit)}</td>
              <td class="n">${rupees(i.rate)}</td><td class="n strong">${rupees(i.amount)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </details>`; }).join('')}
      <div class="boq-total"><span>Tentative contract value</span><span>${rupees(srcSum)}</span></div>
      ${gstPct ? `<div class="boq-total boq-gst"><span>GST ${gstPct}%</span><span>${rupees(srcSum * gstPct / 100)}</span></div><div class="boq-total boq-grand"><span>Total including GST</span><span>${rupees(srcSum * (1 + gstPct / 100))}</span></div>` : ''}`;

    // design fee and vendor tables: Amount | GST | Total per row, and a totals row
    // an invoice column, only when at least one row of that table has one
    const hasInv = rows => rows.some(p => p.bill || (p.inv && p.inv.file));
    const invTd = p => `<td>${p.bill ? `<button class="pt-logout small" type="button" data-bill="${p.src}"><i class="fa-solid fa-file-invoice"></i> Invoice ${esc(p.bill.no)}</button> ` : ''}${p.inv && p.inv.file ? `<button class="pt-logout small" type="button" data-inv="${p.src}" title="${esc(p.inv.fname || 'Invoice')}"><i class="fa-solid fa-file-invoice"></i> Invoice</button>` : ''}</td>`;
    const payTable = (rows, first, gstHead, share) => `<div class="pt-table-wrap"><table class="pt-table">
      <thead><tr><th>${first}</th>${share ? '<th class="n">Share</th>' : ''}<th class="n">Amount</th><th class="n">${gstHead}</th><th class="n">Total</th><th>Due date</th><th>Status</th>${hasInv(rows) ? '<th>Invoice</th>' : ''}</tr></thead>
      <tbody>${rows.map(p => `
        <tr><td class="strong">${esc(p.milestone)}</td>${share ? `<td class="n">${+(+p.pct || 0).toFixed(2)}%</td>` : ''}<td class="n">${rupees(p.base)}</td><td class="n">${p.gst ? rupees(p.gst) : 'No GST'}${!share && p.gstPct ? `<small class="muted"> (${+p.gstPct.toFixed(2)}%)</small>` : ''}</td><td class="n strong">${rupees(p.amount)}</td>
        <td>${fmtDate(p.due) || '–'}</td><td>${payChip(p)}${payRecs(p)}</td>${hasInv(rows) ? invTd(p) : ''}</tr>`).join('')}
      </tbody>
      <tfoot><tr class="pay-foot"><td class="strong">Total</td>${share ? `<td class="n">${+rows.reduce((s, p) => s + (+p.pct || 0), 0).toFixed(2)}%</td>` : ''}<td class="n">${rupees(rows.reduce((s, p) => s + p.base, 0))}</td><td class="n">${rupees(rows.reduce((s, p) => s + p.gst, 0))}</td><td class="n strong">${rupees(rows.reduce((s, p) => s + p.amount, 0))}</td><td colspan="${hasInv(rows) ? 3 : 2}"></td></tr></tfoot>
    </table></div>`;
    const paidOf = rows => rows.reduce((s, p) => s + p.got, 0), sumOf = rows => rows.reduce((s, p) => s + p.amount, 0);
    const subSum = rows => `<p class="pay-sub-sum">Paid <b>${rupees(paidOf(rows))}</b> of ${rupees(sumOf(rows))} · Balance <b>${rupees(sumOf(rows) - paidOf(rows))}</b></p>`;
    // the boxes and the bar over a schedule: its value, paid so far, balance. The contract and the design fee both use it
    const payBoxes = (label, total, paid, due) => {
      const up = Math.max(0, total - paid - due), w = n => `${(n / total * 100).toFixed(2)}%`;
      return `<div class="kpi"><span class="kpi-label">${label}</span><span class="kpi-value small">${rupees(total)}</span></div>
      <div class="kpi"><span class="kpi-label">Paid so far</span><span class="kpi-value small">${rupees(paid)}</span></div>
      <div class="kpi"><span class="kpi-label">Balance</span><span class="kpi-value small">${rupees(total - paid)}</span></div>
      <div class="pay-bar">
        <div class="seg" role="img" aria-label="Paid ${rupees(paid)}, due now ${rupees(due)}, later ${rupees(up)}">
          ${paid ? `<span class="s-paid" style="width:${w(paid)}"></span>` : ''}${due ? `<span class="s-due" style="width:${w(due)}"></span>` : ''}${up ? `<span class="s-up" style="width:${w(up)}"></span>` : ''}
        </div>
        <div class="seg-legend">
          <span><i style="background:var(--ink)"></i>Paid ${lakh(paid)}</span>
          <span><i style="background:var(--bad)"></i>Due now ${lakh(due)}</span>
          <span><i style="background:var(--plan)"></i>Later ${lakh(up)}</span>
        </div>
      </div>`;
    };
    // the whole fee with GST, less the GST of the stages marked as having none
    const feeTotal = fee + fee * feeGstPct / 100 * (1 - design.filter(p => p.noGst).reduce((s, p) => s + (+p.pct || 0), 0) / 100);
    $('designPay').innerHTML = design.length ? `<h3 class="pay-h">Design fee</h3>
      <div class="pay-sum">${payBoxes(`Design fee${feeGstPct ? ' with GST' : ''}`, feeTotal, paidOf(design), design.filter(p => p.status === 'overdue' || p.status === 'due').reduce((s, p) => s + p.left, 0))}</div>${payTable(design, 'Stage', feeGstPct ? `GST ${feeGstPct}%` : 'GST', true)}` : '';
    $('vendorPay').innerHTML = vendors.length ? `<h3 class="pay-h">Payments to vendors</h3>
      <p class="pay-note">Paid directly to these vendors, apart from the contract.</p>${payTable(vendors, 'Vendor', 'GST', false)}${subSum(vendors)}` : '';
    const anyPay = pays.length || design.length || vendors.length;
    $('payHead').textContent = design.length || vendors.length ? 'Contract' : '';
    $('payHead').hidden = !(design.length || vendors.length) || !pays.length || !payTotal;

    if (!pays.length || !payTotal) {
      $('paySum').innerHTML = anyPay ? '' : empty('The payment schedule will appear here once it is ready.');
      $('payTable').innerHTML = '';
      return;
    }
    const sumPct = pays.reduce((s, p) => s + (+p.pct || 0), 0);
    const schedNote = payState.state === 'tentative'
      ? `<p class="pay-sched tentative"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><span><b>Tentative schedule.</b> It is worked out from the studio’s ${srcBoq ? '<a href="#boqTent">tentative BOQ</a> in the Bill of quantities section' : '<a href="#boq">BOQ above</a>'}, so the amounts can still change. It becomes final once you approve the BOQ.</span></p>`
      : payState.state === 'final' ? `<p class="pay-sched final"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><span><b>Final schedule,</b> as per the BOQ you approved on ${esc(window.portalBoq.when(payState.at))} (version ${esc(payState.version)}).</span></p>` : '';
    $('paySum').innerHTML = `${schedNote}
      ${payBoxes(`Contract value${gstPct ? ' with GST' : ''}`, payTotal, paid, cDueAmt)}`;
    $('payTable').innerHTML = `
      <thead><tr><th>Milestone</th><th class="n">Share</th><th class="n">Amount</th><th class="n">GST${gstPct ? ` ${gstPct}%` : ''}</th><th class="n">Total</th><th>Due date</th><th>Status</th>${hasInv(pays) ? '<th>Invoice</th>' : ''}</tr></thead>
      <tbody>${pays.map((p, k) => `
        <tr id="py-${k}"><td class="strong">${esc(p.milestone)}</td><td class="n">${+(+p.pct || 0).toFixed(2)}%</td><td class="n">${rupees(p.base)}</td><td class="n">${p.noGst ? 'No GST' : rupees(p.gst)}</td><td class="n strong">${rupees(p.amount)}</td>
        <td>${fmtDate(p.due)}</td><td>${payChip(p)}${payRecs(p)}</td>${hasInv(pays) ? invTd(p) : ''}</tr>`).join('')}
      </tbody>
      <tfoot><tr class="pay-foot"><td class="strong">Total</td><td class="n">${+sumPct.toFixed(2)}%</td><td class="n">${rupees(pays.reduce((s, p) => s + p.base, 0))}</td><td class="n">${rupees(pays.reduce((s, p) => s + p.gst, 0))}</td><td class="n strong">${rupees(pays.reduce((s, p) => s + p.amount, 0))}</td><td colspan="${hasInv(pays) ? 3 : 2}"></td></tr></tfoot>`;

  }

  /* ---------- Drawings ---------- */
  const extOf = d => ((String(d.fname || '').match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
  const viewable = d => /^(pdf|jpe?g|png|webp|gif|svg)$/.test(extOf(d));
  const canView = d => viewable(d) || (window.UASCad.is(d) && !noDraw(M.pr)); // a DWG opens on the page, unless downloads are off
  const dwIcon = d => ({ pdf: 'fa-file-pdf', dwg: 'fa-compass-drafting', dxf: 'fa-compass-drafting', jpg: 'fa-file-image', jpeg: 'fa-file-image', png: 'fa-file-image', webp: 'fa-file-image', zip: 'fa-file-zipper', xlsx: 'fa-file-excel', xls: 'fa-file-excel', doc: 'fa-file-word', docx: 'fa-file-word' }[extOf(d)] || 'fa-file');
  // downloads the studio has turned off for a project (staff page, Details tab). Both stay readable on the page
  const noBoq = pr => !!(pr.project || {}).noBoqDl, noDraw = pr => !!(pr.project || {}).noDrawDl;
  const dbKind = () => (MODE === 'staff' ? 'staff' : 'client');
  // 3D views: a gallery of the small pictures; a click opens the full one
  function renderViews() {
    const list = M.views, off = noDraw(M.pr);
    $('views3d').hidden = $('viewTab').hidden = !list.length;
    $('viewNote').textContent = `${list.length} view${list.length === 1 ? '' : 's'}`;
    $('viewList').innerHTML = list.map(d => {
      const name = d.name || d.fname || '3D view', can = d.file && canView(d);
      return `
      <figure class="v3" id="dw-${d.k}">
        <${can ? `button type="button" data-dw="${d.k}" data-act="view" aria-label="Open ${esc(name)}"` : 'div'} class="v3-pic"><i class="fa-solid ${dwIcon(d)}" aria-hidden="true"></i></${can ? 'button' : 'div'}>
        <figcaption>
          <b>${esc(name)}</b>
          <small>${esc([d.cat, d.rev && `Rev ${d.rev}`, d.date && fmtDate(d.date)].filter(Boolean).join(' · '))}</small>
          ${d.file && !off ? `<button class="pt-logout small" type="button" data-dw="${d.k}" data-act="get"><i class="fa-solid fa-download"></i> Download</button>` : ''}
        </figcaption>
      </figure>`;
    }).join('');
    if (list.length) viewPics(M.pr, list, off).catch(x => console.warn(x)); // the names and buttons still work without the pictures
  }
  async function viewPics(pr, list, off) {
    const pic = d => d.thumb || (d.file && /^(jpe?g|png|webp|gif)$/.test(extOf(d)) ? d.file : ''), some = list.filter(pic);
    if (!window.UASDB || !some.length) return;
    const put = (d, el) => { const box = document.querySelector(`#dw-${d.k} .v3-pic`); if (box && M && M.pr === pr) box.replaceChildren(el); };
    if (!off) {
      const links = await window.UASDB.drawingLinks(dbKind(), some.map(pic));
      some.forEach(d => { if (!links[pic(d)]) return; const im = new Image(); im.alt = ''; im.onload = () => put(d, im); im.src = links[pic(d)]; });
      return;
    }
    for (const d of some) { // downloads off: the small picture carries the watermark too
      const url = URL.createObjectURL(await window.UASDB.drawingBlob(dbKind(), { file: pic(d), fname: d.fname })), im = new Image();
      try {
        await new Promise((ok, bad) => { im.onload = ok; im.onerror = () => bad(new Error('Could not open the picture')); im.src = url; });
        const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        const ctx = c.getContext('2d');
        ctx.drawImage(im, 0, 0, c.width, c.height); paintMark(ctx, c.width, c.height);
        put(d, c);
      } catch (x) { console.warn(x); } finally { URL.revokeObjectURL(url); }
    }
  }
  function renderDrawings() {
    const list = M.drawings, withFile = [...list, ...M.views].filter(d => d.file).length;
    $('dwNote').textContent = list.length ? `${list.length} drawing${list.length === 1 ? '' : 's'}` : '';
    $('dwZip').hidden = withFile < 2 || noDraw(M.pr);
    if (!list.length) { $('dwList').innerHTML = empty('Drawings will appear here once the studio shares them.'); return; }
    const cats = [...new Set(list.map(d => d.cat || 'Other'))];
    $('dwList').innerHTML = cats.map(c => `
      <div class="dw-group">
        <h3>${esc(c)}</h3>
        ${list.filter(d => (d.cat || 'Other') === c).map(d => `
        <div class="dw" id="dw-${d.k}">
          <i class="fa-solid ${dwIcon(d)} dw-ic" aria-hidden="true"></i>
          <div class="dw-name">
            <b>${esc(d.name || d.fname || 'Drawing')}</b>
            <small>${esc([d.rev && `Rev ${d.rev}`, d.date && fmtDate(d.date), extOf(d).toUpperCase(), window.UASReport ? window.UASReport.size(d.size) : ''].filter(Boolean).join(' · '))}</small>
          </div>
          <div class="dw-btns">${d.file ? `
            ${canView(d) ? `<button class="pt-logout small" type="button" data-dw="${d.k}" data-act="view"><i class="fa-regular fa-eye"></i> View</button>` : ''}
            ${!noDraw(M.pr) ? `<button class="pt-logout small" type="button" data-dw="${d.k}" data-act="get"><i class="fa-solid fa-download"></i> Download</button>` : viewable(d) ? '' : '<span class="chip idle"><i class="fa-solid fa-lock"></i>Ask the studio for this file</span>'}`
            : '<span class="chip idle"><i class="fa-solid fa-flask"></i>Sample, no file</span>'}
          </div>
        </div>`).join('')}
      </div>`).join('');
  }
  const saveFrom = url => { const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
  const getDrawing = async d => { try { saveFrom(await window.UASDB.drawingUrl(dbKind(), d, true)); } catch (x) { alert(`${x.message}. Please try again, or call the studio.`); } };
  const openDrawing = async e => {
    const b = e.target.closest('[data-dw]');
    if (!b || !window.UASDB) return;
    const d = (M.pr.drawings || [])[+b.dataset.dw];
    if (!d || !d.file) return;
    const view = b.dataset.act === 'view';
    if (view && noDraw(M.pr)) { openMarked(d); return; } // downloads off: shown on the page, with a watermark
    if (view && window.UASCad.is(d)) { window.UASCad.open(d, { blob: () => window.UASDB.drawingBlob(dbKind(), d), get: () => getDrawing(d), help: 'Please try again, or call the studio.' }); return; }
    const w = view ? window.open('', '_blank') : null; // opened straight from the click so it isn't blocked
    b.disabled = true;
    try {
      const url = await window.UASDB.drawingUrl(dbKind(), d, !view);
      if (w) w.location.href = url;
      else saveFrom(url);
    } catch (x) {
      if (w) w.close();
      alert(`${x.message}. Please try again, or call the studio.`);
    } finally { b.disabled = false; }
  };
  $('dwList').addEventListener('click', openDrawing);
  $('viewList').addEventListener('click', openDrawing);
  $('dwZip').addEventListener('click', () => openDownloads('one', 'zip'));

  /* ---------- Watermark, for projects whose downloads are turned off ---------- */
  // A web page can't stop a screenshot, so what is on screen says whose login it came from and when. Over the BOQ
  // it is a see-through layer; on a drawing it is painted into the picture, so a saved picture carries it too.
  const markLines = () => [`${clientName() || 'Client'} (${USER}) · ${fmtDate(iso(new Date()))}`, 'Urban Arch Studio · Not for construction'];
  function markBoq() {
    const on = noBoq(M.pr), sec = $('boq');
    sec.classList.toggle('marked', on);
    if (!on) { sec.style.removeProperty('--mark'); return; }
    const [a, b] = markLines(), w = Math.max(340, Math.max(a.length, b.length) * 8.5 + 60), h = Math.round(w * .5);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(${w / 2} ${h / 2}) rotate(-24)" text-anchor="middle" font-family="Arial, sans-serif" font-size="15" fill="#808080" fill-opacity=".34"><text y="-5">${esc(a)}</text><text y="16">${esc(b)}</text></g></svg>`;
    sec.style.setProperty('--mark', `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`);
  }
  function paintMark(ctx, W, H) {
    const [a, b] = markLines(), f = Math.max(12, Math.min(W, H) / 38);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${f}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.lineWidth = f / 9;
    ctx.fillStyle = 'rgba(90,90,90,.30)'; ctx.strokeStyle = 'rgba(255,255,255,.28)'; // the pale edge keeps it readable on dark pictures
    const dx = Math.max(ctx.measureText(a).width, ctx.measureText(b).width) + f * 4, dy = f * 8, R = Math.hypot(W, H) / 2;
    ctx.translate(W / 2, H / 2); ctx.rotate(-24 * Math.PI / 180);
    for (let r = -Math.ceil(R / dy); r <= Math.ceil(R / dy); r++) {
      for (let c = -Math.ceil(R / dx) - 1; c <= Math.ceil(R / dx); c++) {
        const x = c * dx + (r % 2 ? dx / 2 : 0), y = r * dy;
        [[a, y], [b, y + f * 1.4]].forEach(([t, ty]) => { ctx.strokeText(t, x, ty); ctx.fillText(t, x, ty); });
      }
    }
    ctx.restore();
  }
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
  let pdfLib = null;
  const loadPdfLib = () => pdfLib || (pdfLib = import(`${PDFJS}legacy/build/pdf.min.mjs`).then(m => {
    m.GlobalWorkerOptions.workerSrc = `${PDFJS}legacy/build/pdf.worker.min.mjs`;
    return m;
  }).catch(x => { pdfLib = null; console.warn(x); throw new Error('The drawing viewer could not be loaded'); }));
  const vw = $('mkDialog'), vwPages = $('mkPages');
  let vwRun = 0, vwZoom = 1, vwDone = null, vwList = []; // vwList: { el, w, h, paint(ctx, scale), task, at, seen }
  const vwSay = t => { $('mkStatus').textContent = t; $('mkStatus').hidden = !t; };
  const vwWatch = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(x => {
    const p = vwList.find(y => y.el === x.target);
    if (!p) return;
    p.seen = x.isIntersecting;
    if (p.seen) vwPaint(p);
    else if (p.at) { p.el.replaceChildren(); p.at = 0; } // long drawing sets: keep only the pages near the screen in memory
  }), { root: vwPages, rootMargin: '300px' }) : null;
  async function vwPaint(p) {
    const run = vwRun, cssW = p.el.clientWidth;
    // sharp enough for this screen, within the canvas size that phones allow
    const px = Math.min(cssW * Math.min(window.devicePixelRatio || 1, 2), 4000, 4000 * p.w / p.h, Math.sqrt(14e6 * p.w / p.h));
    const scale = px / p.w;
    if (!cssW || p.at === scale || p.busy) return;
    p.busy = true;
    try {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(p.w * scale)); c.height = Math.max(1, Math.round(p.h * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await p.paint(ctx, scale);
      if (run !== vwRun) return;
      paintMark(ctx, c.width, c.height);
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', p.label);
      if (p.seen) { p.el.replaceChildren(c); p.at = scale; }
    } catch (x) { if (run === vwRun) { console.warn(x); vwSay('Part of this drawing could not be shown. Please close it and try again.'); } return; } finally { p.busy = false; }
    if (run === vwRun && p.seen) vwPaint(p); // the zoom changed while it was being drawn
  }
  function vwSize(z) {
    const old = vwZoom, box = vwPages, fx = (box.scrollLeft + box.clientWidth / 2) / old, fy = (box.scrollTop + box.clientHeight / 2) / old;
    vwZoom = Math.min(4, Math.max(1, z));
    box.style.setProperty('--zoom', vwZoom);
    box.scrollLeft = fx * vwZoom - box.clientWidth / 2; box.scrollTop = fy * vwZoom - box.clientHeight / 2;
    $('mkOut').disabled = vwZoom <= 1; $('mkIn').disabled = vwZoom >= 4;
    $('mkZoom').textContent = `${Math.round(vwZoom * 100)}%`;
    vwList.filter(p => p.seen).forEach(vwPaint);
  }
  function vwReset() {
    vwRun++;
    if (vwWatch) vwWatch.disconnect();
    vwPages.replaceChildren(); vwList = [];
    if (vwDone) vwDone();
    vwDone = null;
  }
  const vwClose = () => { if (!vw.open) return; if (typeof vw.close === 'function') vw.close(); else vw.removeAttribute('open'); vwReset(); };
  async function openMarked(d) {
    vwReset();
    const run = vwRun, name = d.name || d.fname || 'Drawing';
    $('mkTitle').textContent = name;
    vwSay('Opening the drawing…'); vwSize(1);
    if (typeof vw.showModal === 'function') vw.showModal(); else vw.setAttribute('open', '');
    let drop = null; // frees the file if the viewer is closed while it is still opening
    try {
      const blob = await window.UASDB.drawingBlob(dbKind(), d);
      if (run !== vwRun) return;
      const pages = [];
      if (extOf(d) === 'pdf') {
        const lib = await loadPdfLib();
        const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, cMapUrl: `${PDFJS}cmaps/`, cMapPacked: true, standardFontDataUrl: `${PDFJS}standard_fonts/` });
        drop = () => { task.destroy(); };
        const doc = await task.promise;
        for (let n = 1; n <= doc.numPages && run === vwRun; n++) {
          const pg = await doc.getPage(n), v = pg.getViewport({ scale: 1 });
          pages.push({ w: v.width, h: v.height, label: `${name}, page ${n} of ${doc.numPages}`, paint: (ctx, scale) => pg.render({ canvasContext: ctx, viewport: pg.getViewport({ scale }) }).promise });
        }
      } else {
        const url = URL.createObjectURL(extOf(d) === 'svg' ? new Blob([blob], { type: 'image/svg+xml' }) : blob), im = new Image();
        drop = () => URL.revokeObjectURL(url);
        await new Promise((ok, bad) => { im.onload = ok; im.onerror = () => bad(new Error('Could not open the drawing')); im.src = url; });
        const w = im.naturalWidth || 1600, h = im.naturalHeight || 1200;
        pages.push({ w, h, label: name, paint: async (ctx, scale) => ctx.drawImage(im, 0, 0, w * scale, h * scale) });
      }
      if (run !== vwRun) { drop(); return; }
      vwDone = drop;
      vwList = pages.map(p => {
        const el = document.createElement('div');
        el.className = 'mk-page'; el.style.aspectRatio = `${p.w} / ${p.h}`;
        vwPages.append(el);
        return { ...p, el, at: 0, busy: false, seen: !vwWatch };
      });
      vwSay('');
      vwList.forEach(p => { if (vwWatch) vwWatch.observe(p.el); else vwPaint(p); });
    } catch (x) {
      if (drop) drop();
      if (run !== vwRun) return;
      console.warn(x);
      vwSay(`${/^(Could not|The drawing viewer)/.test(x.message) ? x.message : 'Could not open the drawing'}. Please try again, or call the studio.`);
    }
  }
  $('mkClose').addEventListener('click', vwClose);
  vw.addEventListener('close', () => { if (!vw.open) vwReset(); }); // Esc; the event comes late, when another drawing may already be open
  $('mkIn').addEventListener('click', () => vwSize(vwZoom * 1.5));
  $('mkOut').addEventListener('click', () => vwSize(vwZoom / 1.5));
  vwPages.addEventListener('contextmenu', e => e.preventDefault());
  let vwTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(vwTimer); vwTimer = setTimeout(() => vwList.filter(p => p.seen).forEach(vwPaint), 200); });
  // invoices raised by the studio on the staff page: drawn from their own details
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-bill]');
    if (!b || !M) return;
    const [key, i] = b.dataset.bill.split(':'), bill = ((M.pr[key] || [])[+i] || {}).bill;
    if (bill && !window.UASReport.invoice(bill)) alert('The invoice opens in a new tab, which was blocked. Allow pop-ups for this site and try again.');
  });
  // invoices attached to payments: open in a new tab (PDFs and photos show in the browser)
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-inv]');
    if (!b || !window.UASDB || !M) return;
    const [key, i] = b.dataset.inv.split(':'), inv = ((M.pr[key] || [])[+i] || {}).inv;
    if (!inv || !inv.file) return;
    const w = viewable(inv) ? window.open('', '_blank') : null;
    b.disabled = true;
    try {
      const url = await window.UASDB.drawingUrl(dbKind(), inv, !w);
      if (w) w.location.href = url;
      else { const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
    } catch (x) {
      if (w) w.close();
      alert(`${x.message}. Please try again, or call the studio.`);
    } finally { b.disabled = false; }
  });

  /* ---------- Selections: the client chooses one of the options and signs ---------- */
  // Shown by the studio from the staff page; each choice is a permanent row in the database (supabase/selections.sql),
  // stamped there with the login and time. Nothing shows until that table is set up
  const picks = pr => (DATA.choicesOff ? [] : pr.selections || []);
  const slName = s => [s.room, s.item].filter(Boolean).join(': ');
  const slDiff = o => (o.diff == null || o.diff === '' ? '' : +o.diff === 0 ? 'No extra cost' : `${rupees(Math.abs(o.diff))} ${o.diff > 0 ? 'extra' : 'less'}, before GST`);
  function renderSelections() {
    const L = picks(M.pr), typed = {};
    document.querySelectorAll('#selList form').forEach(f => { typed[f.dataset.sel] = [...new FormData(f)]; }); // kept when another selection is confirmed
    $('selections').hidden = $('selTab').hidden = !L.length;
    $('selNote').textContent = L.length ? `${L.filter(s => !window.portalPick(M.pr, s)).length} to choose · ${L.filter(s => window.portalPick(M.pr, s)).length} chosen` : '';
    const cards = (s, on) => s.opts.map((o, i) => `
      <div class="sel-opt${on && on.id === o.id ? ' on' : ''}"><label>
        ${o.photo ? `<img src="${esc(PH(o.photo))}" alt="${esc(o.name)}" loading="lazy">` : '<span class="sel-none"><i class="fa-regular fa-image" aria-hidden="true"></i></span>'}
        <span class="sel-txt">${on ? '' : `<input type="radio" name="opt" value="${esc(o.id)}"${MODE === 'staff' ? ' disabled' : ''}>`}<span><b>${esc(o.name)}</b>${o.note ? `<small>${esc(o.note)}</small>` : ''}${slDiff(o) ? `<small class="sel-diff">${slDiff(o)}</small>` : ''}${on && on.id === o.id ? chip('good', 'fa-circle-check', 'Your choice') : ''}</span></span></label>
        ${o.photo ? `<a class="sel-big" href="${esc(PH(o.photo))}" target="_blank" rel="noopener" aria-label="Open the photo of ${esc(o.name)}"><i class="fa-solid fa-up-right-and-down-left-from-center"></i></a>` : ''}</div>`).join('');
    $('selList').innerHTML = [...L].sort((a, b) => !!window.portalPick(M.pr, a) - !!window.portalPick(M.pr, b)).map(s => {
      const p = window.portalPick(M.pr, s);
      return `<article class="sel" id="sel-${esc(s.id)}"><h3>${esc(slName(s))}</h3>${s.note ? `<p>${esc(s.note)}</p>` : ''}
        ${p ? `<p class="pt-sec-note">Chosen on ${esc(PB.when(p.at))}, signed by ${esc(p.by)}.${p.note ? ` Comment: ${esc(p.note)}` : ''}</p><div class="sel-opts">${cards(p.sel, p)}</div>`
        : `<form data-sel="${esc(s.id)}" novalidate>${s.by ? `<p class="pt-sec-note">Please choose by ${fmtDate(s.by)}.</p>` : ''}
          <fieldset class="sel-opts"><legend class="sr-only">Options for ${esc(slName(s))}</legend>${cards(s)}</fieldset>
          ${MODE === 'staff' ? '<p class="boq-ap-note">You are viewing as the client. Only the client can choose.</p>' : `<div class="sel-form">
            <label class="pt-field"><span>Comments (optional)</span><textarea name="note" maxlength="1000"></textarea></label>
            <label class="pt-field"><span>Your full name</span><input name="by" autocomplete="name" maxlength="80"></label>
            <p class="pt-dl-status" role="status"></p><button class="btn" type="submit">Confirm my choice</button>
            <p class="pt-ap-small">Your choice is saved with your name and the date and time. To change it later, please ask the studio.</p></div>`}</form>`}</article>`;
    }).join('');
    document.querySelectorAll('#selList form').forEach(f => (typed[f.dataset.sel] || []).forEach(([k, v]) => { const el = f.elements[k]; if (el) el.value = v; }));
  }
  $('selList').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, s = picks(M.pr).find(x => x.id === f.dataset.sel), st = f.querySelector('[role=status]'), btn = f.querySelector('[type=submit]'), say = t => { st.textContent = t; };
    const opt = (f.querySelector('[name=opt]:checked') || {}).value, name = f.elements.by.value.trim(), note = f.elements.note.value.trim();
    if (!opt) return say('Please choose one of the options.');
    if (name.length < 2) { say('Please type your full name.'); f.elements.by.focus(); return; }
    btn.disabled = true; say('Saving your choice…');
    const pr = M.pr;
    try {
      const row = MODE === 'demo' ? { id: `demo-${Date.now()}`, project_id: pr.id, selection_id: s.id, round: s.round || 1, selection: JSON.parse(JSON.stringify(s)), option_id: opt, note, signed_name: name, chosen_at: new Date().toISOString() }
        : await window.UASDB.choose(pr.id, s, opt, note, name);
      pr.choices = [...(pr.choices || []), row];
      if (M && M.pr === pr) { renderSelections(); renderHome(); const el = $(`sel-${s.id}`); el.tabIndex = -1; el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); }
    } catch (x) { btn.disabled = false; say(x && x.message ? x.message : 'Could not save your choice. Please try again.'); }
  });

  /* ---------- BOQ approval ---------- */
  // The client approves the BOQ as a whole. Each approval is kept as a frozen copy (portal-db.js approveBoq,
  // supabase/boq-approvals.sql); later changes by the studio show here as changed, new or removed items until
  // the client approves again. The comparison itself is in portal-report.js (portalBoq.status).
  const PB = window.portalBoq;
  let onlyChg = false; // "Show only the changes"
  // nothing to approve until the approvals table is set up in the database
  const boqState = () => (DATA.approvalsOff ? { state: 'none', list: [] } : PB.status(M.pr));
  const clientName = () => { const c = (DATA.clients || []).find(x => x.username.toLowerCase() === String(USER).toLowerCase()); return (c && c.name) || M.P.client || ''; };
  const qtyText = i => `${i.qty.toLocaleString('en-IN')} ${i.unit || ''} × ${rupees(i.rate)} = ${rupees(i.amount)}`.replace(/\s+/g, ' ');
  const chgTag = (t, i) => !t ? '' : t.status === 'new' ? ' <span class="boq-tag new">New</span>'
    : ` <span class="boq-tag">Changed</span><small class="boq-was">Before: ${String(t.before.name).trim() !== String(i.name).trim() ? `“${esc(t.before.name)}”, ` : ''}${esc(qtyText(t.before))}</small>`;
  const apHistory = S => !S.list.length ? '' : `
      <details class="boq-ap-hist"${S.state === 'pending' ? ' open' : ''}><summary>Approval history (${S.list.length})</summary><ul>${[...S.list].reverse().map(a => `
        <li><span><b>Version ${esc(a.version)}</b> · ${esc(PB.when(a.approved_at))} · ${esc(a.signed_name)}</span><span class="n">${rupees(PB.value(a.boq, a.gst))}</span>
        ${noBoq(M.pr) ? '' : `<button class="pt-logout small" type="button" data-appdf="${esc(a.version)}" title="The BOQ as approved in version ${esc(a.version)}"><i class="fa-regular fa-file-pdf"></i> PDF</button>`}</li>`).join('')}</ul></details>`;
  function apPanel(S) {
    if (S.state === 'none') return '';
    const totalWord = S.gstNow || S.gstThen || (M.P.gst > 0) ? 'Total including GST' : 'Total';
    const acts = MODE === 'staff' ? '<p class="boq-ap-note">You are viewing as the client. Only the client can approve.</p>' : `
        <div class="boq-ap-acts"><button class="btn boq-ap-btn" type="button" data-approve>${S.state === 'pending' ? 'Approve the changes' : 'Approve BOQ'}</button>
        <a class="pt-logout small" href="${esc(waLink('I have a question about the BOQ before I approve it.'))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> Ask the studio</a></div>`;
    if (S.state === 'approved') return `
      <div class="boq-ap ok"><i class="fa-solid fa-circle-check"></i><div>
        <b>Approved · version ${esc(S.last.version)}</b>
        <p>Approved on ${esc(PB.when(S.last.approved_at))} by ${esc(S.last.signed_name)}. ${totalWord}: ${rupees(S.valueNow)}.</p>${apHistory(S)}</div></div>`;
    if (S.state === 'unapproved') return `
      <div class="boq-ap wait"><i class="fa-solid fa-file-signature"></i><div>
        <b>Waiting for your approval</b>
        <p>Please check the items, quantities and rates below. When everything is right, approve the BOQ. Your approval is saved with your name and the date. ${totalWord}: ${rupees(S.valueNow)}.</p>${acts}</div></div>`;
    const D = S.diff, n = st => [...D.items.values()].filter(x => x.status === st).length;
    const what = [n('changed') && `${n('changed')} changed`, n('new') && `${n('new')} new`, D.removed.length && `${D.removed.length} removed`, S.gstChanged && `GST ${S.gstThen}% → ${S.gstNow}%`].filter(Boolean).join(' · ');
    return `
      <div class="boq-ap wait"><i class="fa-solid fa-file-signature"></i><div>
        <b>BOQ revised: ${S.count} change${S.count === 1 ? '' : 's'} waiting for your approval</b>
        <p class="boq-ap-prev"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Version ${esc(S.last.version)} approved on ${esc(PB.when(S.last.approved_at))} by ${esc(S.last.signed_name)}</p>
        <p>The studio has revised the BOQ since then, so it needs your approval again, as version ${S.list.length + 1}: ${what}. ${totalWord}: ${rupees(S.valueThen)} approved, ${rupees(S.valueNow)} now.</p>
        ${D.removed.length ? `<div class="boq-ap-rem"><span>Removed since your approval</span><ul>${D.removed.map(r => `<li><s>${esc(r.name || 'Item')}</s> <small>${esc([r.group, r.sub].filter(Boolean).join(' › '))} · ${esc(qtyText(r))}</small></li>`).join('')}</ul></div>` : ''}
        ${D.count ? `<label class="boq-ap-only"><input type="checkbox" id="boqOnlyChg"${onlyChg ? ' checked' : ''}> Show only the changes</label>` : ''}
        ${acts}${apHistory(S)}</div></div>`;
  }
  const ap = $('apDialog');
  const apClose = () => { if (!ap.open) return; if (typeof ap.close === 'function') ap.close(); else ap.removeAttribute('open'); };
  $('boqAp').addEventListener('change', e => { if (e.target.id === 'boqOnlyChg') { onlyChg = e.target.checked; render(); } });
  $('boqAp').addEventListener('click', e => {
    const pdfBtn = e.target.closest('[data-appdf]');
    if (pdfBtn) {
      const a = (M.pr.approvals || []).find(x => String(x.version) === pdfBtn.dataset.appdf), R = window.UASReport;
      if (!a || !R) return;
      const snap = { ...M.pr, boq: a.boq, project: { ...M.P, gst: a.gst } };
      if (!R.pdf([snap], { photoUrl: PH, client: clientName(), parts: ['boq'], label: `Approved BOQ v${a.version}`, approval: a })) alert('The report tab was blocked. Allow pop-ups for this site and try again.');
      return;
    }
    if (!e.target.closest('[data-approve]')) return;
    const S = boqState();
    $('apSummary').innerHTML = S.state === 'pending'
      ? `You are approving <b>${S.count} change${S.count === 1 ? '' : 's'}</b> since version ${esc(S.last.version)}. This becomes <b>version ${S.list.length + 1}</b> of your approved BOQ, ${rupees(S.valueNow)} in total.`
      : `You are approving the BOQ of <b>${esc(M.P.title || 'your project')}</b>: ${PB.flat(M.pr.boq).length} items, ${rupees(S.valueNow)} in total. This becomes <b>version 1</b>.`;
    $('apForm').hidden = false; $('apDone').hidden = true;
    $('apAgree').checked = false; $('apName').value = clientName(); $('apStatus').textContent = '';
    if (typeof ap.showModal === 'function') ap.showModal(); else ap.setAttribute('open', '');
    $('apAgree').focus();
  });
  $('apClose').addEventListener('click', apClose);
  $('apDoneClose').addEventListener('click', apClose);
  ap.addEventListener('click', e => { if (e.target === ap) apClose(); });
  $('apForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('apName').value.trim().replace(/\s+/g, ' '), btn = $('apSubmit'), say = t => { $('apStatus').textContent = t; };
    if (!$('apAgree').checked) return say('Please tick the box to confirm you have checked the BOQ.');
    if (name.length < 2) return say('Please type your full name.');
    btn.disabled = true; say('Saving your approval…');
    try {
      let row;
      if (MODE === 'demo') {
        const list = M.pr.approvals || [];
        row = { id: `demo-${Date.now()}`, project_id: M.pr.id, version: list.length + 1, boq: JSON.parse(JSON.stringify(M.pr.boq || [])), gst: M.P.gst ?? null, client_username: USER, signed_name: name.slice(0, 80), approved_at: new Date().toISOString() };
      } else row = await window.UASDB.approveBoq(M.pr.id, M.pr.boq || [], name.slice(0, 80));
      M.pr.approvals = [...(M.pr.approvals || []), row];
      onlyChg = false;
      M = compute(M.pr); // the payment schedule turns final with the approval
      render();
      $('apDoneText').textContent = `Version ${row.version}, ${PB.when(row.approved_at)}, by ${row.signed_name}.${MODE === 'demo' ? ' (Demo: this approval is not saved.)' : ''}`;
      $('apWa').href = waLink(`I have approved the BOQ (version ${row.version}) in the client portal.`);
      $('apForm').hidden = true; $('apDone').hidden = false; say('');
    } catch (x) {
      say(x && x.message ? x.message : 'Could not save the approval. Please try again.');
    } finally { btn.disabled = false; }
  });

  /* ---------- Download project details (PDF / Excel / drawings ZIP) ---------- */
  const dl = $('dlDialog');
  let dlFixed = null; // 'all' from the project list, 'one' for a client with a single project
  const dlProjects = () => {
    const scope = dlFixed || (dl.querySelector('input[name="dlscope"]:checked') || {}).value;
    return scope === 'one' && M ? [M.pr] : projectsOf(USER);
  };
  const dlStatus = t => { $('dlStatus').textContent = t; };
  // which parts go into the PDF / Excel (remembered on this device)
  const partBoxes = [...$('dlParts').querySelectorAll('input[type="checkbox"]')];
  const PARTS_KEY = 'uas-portal-dl-parts';
  try { const saved = JSON.parse(localStorage.getItem(PARTS_KEY)); if (Array.isArray(saved)) partBoxes.forEach(b => { b.checked = saved.includes(b.value); }); } catch (e) { /* keep all ticked */ }
  const dlParts = () => partBoxes.filter(b => b.checked && !b.disabled).map(b => b.value);
  const partsRefresh = () => {
    const boq = partBoxes.find(b => b.value === 'boq'), list = dlProjects();
    boq.disabled = list.length > 0 && list.every(p => noBoq(p) || !window.portalParts(p).boq);
    boq.closest('label').hidden = boq.disabled;
    $('dlBoq').hidden = boq.disabled || !boq.checked;
    const photos = partBoxes.find(b => b.value === 'photos'), updates = partBoxes.find(b => b.value === 'updates');
    // a part none of the chosen projects has isn't offered
    const gone = k => list.length > 0 && list.every(p => !window.portalParts(p)[k]);
    partBoxes.forEach(b => { const k = { timeline: 'timeline', updates: 'site', photos: 'site', vendors: 'vendors' }[b.value]; if (k) b.closest('label').hidden = gone(k); });
    photos.disabled = !updates.checked;
    $('dlPartsAll').textContent = partBoxes.every(b => b.checked) ? 'Clear all' : 'Select all';
    try { localStorage.setItem(PARTS_KEY, JSON.stringify(partBoxes.filter(b => b.checked).map(b => b.value))); } catch (e) { /* private mode */ }
  };
  $('dlPartsAll').addEventListener('click', () => { const all = partBoxes.every(b => b.checked); partBoxes.forEach(b => { b.checked = !all; }); partsRefresh(); });
  $('dlParts').addEventListener('change', partsRefresh);
  partsRefresh();

  // which BOQ items go into the PDF / Excel: every item unless untick here (kept while the page is open)
  const boqOff = new Set();
  const pid = pr => String(pr.id || (pr.project || {}).title || '');
  const itemId = (pr, gi, i) => `${pid(pr)}|${gi}|${i.key}`;
  const boqPick = (pr, gi, i) => !noBoq(pr) && !boqOff.has(itemId(pr, gi, i));
  const boqItemBoxes = () => [...$('dlBoqTree').querySelectorAll('input[data-item]')];
  // a group or sub-group box covers the items below it: ticked, unticked or partly (indeterminate)
  const boqBoxesOf = box => boqItemBoxes().filter(b => b.dataset.g === box.dataset.g && (!box.dataset.sub || b.dataset.subs.split(' ').includes(box.dataset.sub)));
  const boqSync = () => {
    $('dlBoqTree').querySelectorAll('input[data-head]').forEach(h => {
      const kids = boqBoxesOf(h), on = kids.filter(b => b.checked).length;
      h.checked = on === kids.length; h.indeterminate = on > 0 && on < kids.length;
    });
    const all = boqItemBoxes(), on = all.filter(b => b.checked).length;
    $('dlBoqCount').textContent = !all.length ? 'No BOQ items yet.' : on === all.length ? `All ${all.length} items` : `${on} of ${all.length} items selected`;
    $('dlBoqAll').textContent = on === all.length ? 'Clear all' : 'Select all';
    $('dlBoqAll').hidden = $('dlBoqPick').hidden = !all.length;
  };
  const boqRender = () => {
    const all = dlProjects(), list = all.filter(p => !noBoq(p)), many = all.length > 1;
    // one tick box of the list: cls is grp (a BOQ group), sub (a sub-group) or itm (an item); d is how far it is indented
    const box = (attrs, on, name, amount, cls, d) => `<label class="${cls}" style="--d:${d}"><input type="checkbox" ${attrs}${on ? ' checked' : ''}><span>${esc(name)} <small>${rupees(amount)}</small></span></label>`;
    $('dlBoqTree').innerHTML = list.map(pr => {
      const groups = (pr.boq || []).map((g, gi) => ({ g, gi, items: window.portalBoq.rows(g) })).filter(x => x.items.length);
      if (!groups.length) return '';
      return (many ? `<p class="pt-dl-boq-proj">${esc((pr.project || {}).title || 'Project')}</p>` : '') + groups.map(({ g, gi, items }) => {
        const gk = esc(`${pid(pr)}|${gi}`);
        const heads = n => window.portalBoq.heads(items, n).map(h => box(`data-head data-g="${gk}" data-sub="${esc(items[n].trail[h.depth].key)}"`, false, h.name, h.amount, 'sub', h.depth + 1)).join('');
        const item = i => box(`data-item="${esc(itemId(pr, gi, i))}" data-g="${gk}" data-subs="${esc(i.trail.map(t => t.key).join(' '))}"`, !boqOff.has(itemId(pr, gi, i)), i.name, i.amount, 'itm', i.trail.length + 1);
        return box(`data-head data-g="${gk}"`, false, g.group || 'Items', items.reduce((s, i) => s + i.amount, 0), 'grp', 0) +
          items.map((i, n) => heads(n) + item(i)).join('');
      }).join('');
    }).join('');
    boqSync();
  };
  $('dlBoqTree').addEventListener('change', e => {
    const b = e.target;
    (b.dataset.head !== undefined ? boqBoxesOf(b) : [b]).forEach(x => { x.checked = b.checked; boqOff[b.checked ? 'delete' : 'add'](x.dataset.item); });
    boqSync();
  });
  $('dlBoqAll').addEventListener('click', () => {
    const all = boqItemBoxes(), on = !all.every(b => b.checked);
    all.forEach(x => { x.checked = on; boqOff[on ? 'delete' : 'add'](x.dataset.item); });
    boqSync();
  });
  $('dlBoqPick').addEventListener('click', () => {
    const open = $('dlBoqTree').hidden;
    $('dlBoqTree').hidden = !open;
    $('dlBoqPick').setAttribute('aria-expanded', String(open));
  });
  const dlRefresh = e => {
    if (!e || e.target.name === 'dlscope') { boqRender(); partsRefresh(); }
    const can = dlProjects().filter(p => !noDraw(p)), n = can.reduce((s, p) => s + (p.drawings || []).filter(d => d.file).length, 0);
    $('dlZipNote').textContent = n ? `${n} file${n === 1 ? '' : 's'}, in folders by type of drawing.` : 'No drawing files to download yet.';
    dl.querySelector('[data-dl="zip"]').disabled = !n;
    dl.querySelector('[data-dl="zip"]').hidden = !can.length;
  };
  function openDownloads(scope, run) {
    const many = projectsOf(USER).length > 1;
    dlFixed = !M ? 'all' : !many ? 'one' : null;
    $('dlScope').hidden = !!dlFixed;
    if (!dlFixed) dl.querySelector(`input[name="dlscope"][value="${scope || 'one'}"]`).checked = true;
    $('dlOneName').textContent = M ? M.P.title || '' : '';
    $('dlAllCount').textContent = `${projectsOf(USER).length} projects`;
    dlStatus('');
    dlRefresh();
    if (typeof dl.showModal === 'function') dl.showModal(); else dl.setAttribute('open', '');
    if (run) dl.querySelector(`[data-dl="${run}"]`).focus();
  }
  const closeDownloads = () => { if (!dl.open) return; if (typeof dl.close === 'function') dl.close(); else dl.removeAttribute('open'); };
  $('dlOpen').addEventListener('click', () => openDownloads('one'));
  $('dlOpenAll').addEventListener('click', () => openDownloads('all'));
  $('dlClose').addEventListener('click', closeDownloads);
  dl.addEventListener('click', e => { if (e.target === dl) closeDownloads(); }); // a click outside the box
  dl.addEventListener('change', dlRefresh);
  let dlBusy = false;
  dl.querySelector('.pt-dl-opts').addEventListener('click', async e => {
    const b = e.target.closest('[data-dl]');
    if (!b || dlBusy) return;
    const R = window.UASReport;
    if (!R) { dlStatus('The download tool didn\'t load. Refresh the page and try again.'); return; }
    const list = dlProjects();
    const c = (DATA.clients || []).find(x => String(x.username).toLowerCase() === String(USER).toLowerCase());
    if (b.dataset.dl === 'pdf') {
      dlStatus(R.pdf(list, { photoUrl: PH, client: (c && c.name) || (M && M.P.client) || '', parts: dlParts(), boqPick, noBoq })
        ? 'The report opened in a new tab. In the print window, choose “Save as PDF”.'
        : 'Your browser blocked the report tab. Allow pop-ups for this site and try again.');
      return;
    }
    dlBusy = true; b.disabled = true;
    try {
      if (b.dataset.dl === 'excel') { dlStatus('Preparing the spreadsheet…'); await R.excel(list, { parts: dlParts(), boqPick }); dlStatus('Excel file downloaded.'); }
      else {
        dlStatus('Preparing the drawings…');
        const n = await R.drawingsZip(list.filter(p => !noDraw(p)), d => window.UASDB.drawingBlob(dbKind(), d), (k, t) => dlStatus(`Downloading drawings: ${k} of ${t}…`));
        dlStatus(n ? `ZIP with ${n} file${n === 1 ? '' : 's'} downloaded.` : 'No drawing files to download yet.');
      }
    } catch (x) { dlStatus(x.message || 'Something went wrong. Please try again.'); }
    finally { dlBusy = false; b.disabled = false; dlRefresh(); }
  });

  function renderGantt() {
    const { stages } = M;
    if (!stages.length) { $('gantt').innerHTML = empty('The project timeline will appear here once it is planned.'); return; }
    const first = new Date(Math.min(...stages.map(s => s.ps)));
    const last = new Date(Math.max(...stages.map(s => s.pe), ...stages.filter(s => s.ae).map(s => s.ae)));
    const start = new Date(first.getFullYear(), first.getMonth(), 1);
    const end = new Date(last.getFullYear(), last.getMonth() + 1, 1);
    const span = end - start;
    const x = d => `${((d - start) / span * 100).toFixed(3)}%`;
    const wd = (a, b) => `${(Math.max(b - a, 86400000) / span * 100).toFixed(3)}%`;
    const months = [];
    for (let m = new Date(start); m < end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(new Date(m));
    const grid = months.map(m => `<i class="g-grid" style="left:${x(m)}"></i>`).join('');
    const today = TODAY >= start && TODAY <= end ? `<i class="g-today" style="left:${x(TODAY)}"></i>` : '';
    const dates = (a, b) => `${a ? shortDate(iso(a)) : '–'} → ${b ? shortDate(iso(b)) : 'ongoing'}`;
    const tipDates = (a, b) => `${a ? fmtDate(iso(a)) : '–'} to ${b ? fmtDate(iso(b)) : 'ongoing'}`;

    $('gantt').innerHTML = `
      <div class="g-scale"><div></div><div class="g-months">${months.map(m =>
        `<span style="left:${x(m)}">${m.toLocaleDateString('en-IN', { month: 'short' })}${m.getMonth() === 0 || +m === +start ? ` ${String(m.getFullYear()).slice(2)}` : ''}</span>`).join('')}${today}</div></div>
      ${stages.map((s, k) => {
        const actEnd = s.ae || (s.as ? (TODAY > s.as ? TODAY : s.as) : null);
        return `
        <div class="g-row" id="st-${k}">
          <div class="g-name"><b>${esc(s.name)}</b><small>Planned ${dates(s.ps, s.pe)}</small>${stageChip(s)}</div>
          <div class="g-track">
            ${grid}
            <span class="g-bar plan" tabindex="0" style="left:${x(s.ps)};width:${wd(s.ps, s.pe)}"
              data-tip="<b>${esc(s.name)}</b><br>Planned: ${tipDates(s.ps, s.pe)}"></span>
            ${s.as ? `<span class="g-bar act${s.ae ? '' : ' open'}" tabindex="0" style="left:${x(s.as)};width:${wd(s.as, actEnd)}"
              data-tip="<b>${esc(s.name)}</b><br>Actual: ${tipDates(s.as, s.ae)}${s.ae ? '' : `<br>${s.progress}% done`}"></span>` : ''}
            ${today}
          </div>
        </div>`;
      }).join('')}`;
  }

  /* Tooltip for timeline bars (mouse and keyboard) */
  const tip = $('ptTip');
  const showTip = (el, cx, cy) => {
    tip.innerHTML = el.dataset.tip;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(window.innerWidth - r.width - 8, Math.max(8, cx - r.width / 2))}px`;
    tip.style.top = `${Math.max(8, cy - r.height - 12)}px`;
  };
  document.addEventListener('pointermove', e => {
    const b = e.target.closest && e.target.closest('.g-bar');
    if (b) showTip(b, e.clientX, e.clientY); else if (!tip.hidden && !document.activeElement.closest?.('.g-bar')) tip.hidden = true;
  });
  document.addEventListener('focusin', e => {
    const b = e.target.closest('.g-bar');
    if (b) { const r = b.getBoundingClientRect(); showTip(b, r.left + r.width / 2, r.top); }
  });
  document.addEventListener('focusout', () => { tip.hidden = true; });
  window.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

  /* ---------- Log in / out ---------- */
  // view: 'login', 'pick' (a client with several projects chooses one) or a project to open
  const show = pr => {
    const pick = pr === 'pick';
    if (pick) pr = null;
    M = pr ? compute(pr) : null;
    $('loginView').hidden = !!pr || pick;
    $('pickView').hidden = !pick;
    $('dashView').hidden = !pr;
    if (pick) renderPick();
    // studio staff go back to the staff page; only a real client (or the demo) logs out here
    document.querySelectorAll('[data-studio]').forEach(b => { b.hidden = MODE !== 'staff'; });
    $('logout').hidden = $('logoutPick').hidden = MODE === 'staff';
    $('askOpen').hidden = !pr;
    closeAsk(); closeDownloads(); apClose(); onlyChg = actAll = false;
    log.innerHTML = ''; greeted = false; setChips(START);
    if (pr) render();
    window.scrollTo(0, 0);
  };
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, u = f.username.value.trim().toLowerCase(), p = f.password.value;
    const err = $('loginError'), btn = f.querySelector('.pt-submit');
    const oops = msg => { err.textContent = msg; err.hidden = false; };
    const WRONG = 'That username and password don\'t match. Check them, or call the studio to reset your login.';
    if (!u || !p) return oops('Please enter your username and password.');
    let data, mode;
    if (u === 'demo') {
      if (!SAMPLE.clients.some(c => c.username === 'demo' && c.password === p)) return oops(WRONG);
      data = SAMPLE; mode = 'demo';
    } else {
      if (!window.UASDB) return oops('The login service didn\'t load. Check your internet connection and refresh the page.');
      btn.disabled = true; btn.textContent = 'Logging in…';
      try {
        await window.UASDB.login('client', u, p);
        data = await window.UASDB.load('client'); mode = 'client';
      } catch (x) {
        await window.UASDB.logout('client');
        return oops(x.status === 400 || /invalid/i.test(x.message) ? WRONG
          : /fetch|network/i.test(x.message) ? 'Couldn\'t reach the server. Check your internet connection and try again.'
          : `Something went wrong on the server (${x.message}). Please call the studio.`);
      } finally { btn.disabled = false; btn.textContent = 'Log in'; }
    }
    const mine = data.projects.filter(x => x.login && String(x.login.username).toLowerCase() === u);
    if (!mine.length) {
      if (mode === 'client') await window.UASDB.logout('client');
      return oops('Your login works, but no project has been added to it yet. Please call the studio.');
    }
    err.hidden = true;
    DATA = data; MODE = mode; USER = u;
    if (mode === 'client') window.UASDB.visited(); // shows under Notifications on the staff page; not waited for
    open(mine.length === 1 ? mine[0] : 'pick');
  });
  $('fillDemo').addEventListener('click', () => {
    const f = $('loginForm');
    f.username.value = 'demo'; f.password.value = 'demo123';
    f.querySelector('.pt-submit').focus();
  });
  document.querySelector('.pt-show').addEventListener('click', e => {
    const inp = $('loginForm').password, b = e.currentTarget, on = inp.type === 'password';
    inp.type = on ? 'text' : 'password';
    b.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
    b.innerHTML = `<i class="fa-regular ${on ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
  });
  const logout = () => {
    if (MODE === 'client' && window.UASDB) window.UASDB.logout('client'); // staff viewing as a client stay logged in on the staff page
    USER = null; MODE = null; DATA = { clients: [], projects: [] };
    session.set(null); $('loginForm').reset(); show(null);
  };
  $('logout').addEventListener('click', logout);
  $('logoutPick').addEventListener('click', logout);
  // back to the staff page: the tab this one was opened from, as it was left (it may hold unsaved changes);
  // if that tab has gone, the staff page opens here at the same project
  const toStudio = () => {
    const id = M ? M.pr.id : (session.get() || {}).project;
    const here = () => { location.href = `admin.html${id ? `#project=${encodeURIComponent(id)}` : ''}`; };
    let from = null;
    try { if (window.opener && !window.opener.closed && /\/admin(\.html)?$/.test(window.opener.location.pathname)) from = window.opener; } catch (e) { /* another site */ }
    if (!from) return here();
    from.focus(); window.close();
    setTimeout(here, 400); // only reached if the browser refused to close this tab
  };
  document.querySelectorAll('[data-studio]').forEach(b => b.addEventListener('click', toStudio));
  $('allProjects').addEventListener('click', () => open('pick'));
  // open a project (or the project list) for the logged-in client and remember it for this tab
  function open(pr) {
    session.set({ user: USER, project: pr === 'pick' ? null : pr.id, mode: MODE });
    show(pr);
  }

  /* ---------- A client with several projects: choose one ---------- */
  function renderPick() {
    const mine = projectsOf(USER);
    const c = (DATA.clients || []).find(x => x.username.toLowerCase() === String(USER).toLowerCase());
    $('pickMeta').textContent = [c && c.name, `${mine.length} projects`].filter(Boolean).join(' · ');
    $('pickList').innerHTML = mine.map(pr => {
      const m = compute(pr), P = m.P, next = m.dueNow[0];
      return `
      <button class="pick" type="button" data-pick="${esc(pr.id)}">
        <span class="pick-type">${esc(TYPES[P.type] || 'Project')}${pr.sample ? ' · <span class="pt-sample">Sample</span>' : ''}</span>
        <span class="pick-title">${esc(P.title || 'Your project')}</span>
        <span class="pick-meta">${esc([P.location, m.end && `${P.handedOver ? 'Handed over' : 'Handover'} ${fmtDate(m.end)}`].filter(Boolean).join(' · '))}</span>
        ${m.X.progress ? `<span class="pick-bar"><span class="meter thin"><span style="width:${m.overall}%"></span></span><span>${Math.round(m.overall)}% done</span></span>` : ''}
        <span class="pick-foot">${next ? payChip(next) + ` <b>${rupees(m.dueAmt)}</b> due` : chip('good', 'fa-circle-check', 'Nothing due')}<i class="fa-solid fa-arrow-right"></i></span>
      </button>`;
    }).join('');
  }
  $('pickList').addEventListener('click', e => {
    const b = e.target.closest('[data-pick]');
    if (b) open(DATA.projects.find(x => x.id === b.dataset.pick));
  });

  /* Section tabs: underline the one in view */
  const tabs = [...document.querySelectorAll('.pt-tabs a')];
  const secObs = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) tabs.forEach(t => t.classList.toggle('on', t.hash === `#${en.target.id}`)); });
  }, { rootMargin: '-40% 0px -55% 0px' });
  document.querySelectorAll('.pt-sec').forEach(s => secObs.observe(s));

  /* ---------- Assistant (free: rules over this project's own records; nothing typed leaves the page) ---------- */
  const ask = $('ask'), log = $('askLog');
  let greeted = false;
  const STUDIO = { phone: '919869825589', phoneShow: '+91 98698 25589', email: 'utkarsh@urbanarchstudio.in' };
  const say = (html, who = 'bot') => {
    const m = document.createElement('div');
    m.className = `msg ${who}`;
    m.innerHTML = html;
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
    return m;
  };
  const START = ['How much do I owe?', 'What is happening on site?', 'What is next?', 'When is handover?', 'Is anything delayed?', 'Show me site photos', 'Show me the drawings', 'Talk to the studio'];
  // questions about a part this project doesn't have aren't suggested
  const Q_PART = { 'What is happening on site?': 'site', 'Show me site photos': 'site', 'What is next?': 'timeline', 'Is anything delayed?': 'timeline' };
  const setChips = list => { $('askChips').innerHTML = list.filter(q => !M || !Q_PART[q] || M.X[Q_PART[q]]).map(q => `<button type="button">${esc(q)}</button>`).join(''); };

  function openAsk() {
    ask.classList.add('open'); ask.setAttribute('aria-hidden', 'false'); $('askOpen').hidden = true;
    if (!greeted) {
      greeted = true;
      const a = M.active[0];
      const now = [a ? `${esc(a.name)} is ${a.progress}% done` : M.X.progress ? `the work is ${Math.round(M.overall)}% done overall` : '', M.dueAmt ? `${rupees(M.dueAmt)} is due` : ''].filter(Boolean).join(', and ');
      say(`<p>Hello! I answer from your project's records: dates, costs, site progress and payments. English or Hinglish both work.</p>
        ${now ? `<p class="ask-sub">Right now ${now}.</p>` : ''}`);
      setChips(START);
    }
    setTimeout(() => $('askInput').focus(), 150);
  }
  function closeAsk() {
    ask.classList.remove('open'); ask.setAttribute('aria-hidden', 'true');
    if (M) $('askOpen').hidden = false;
  }
  $('askOpen').addEventListener('click', openAsk);
  $('askClose').addEventListener('click', closeAsk);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ask.classList.contains('open')) closeAsk(); });

  $('askChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) send(b.textContent); });
  $('askForm').addEventListener('submit', e => { e.preventDefault(); const v = $('askInput').value.trim(); if (v) { $('askInput').value = ''; send(v); } });

  // "Show me" buttons: scroll to that part of the dashboard and light it up for a moment
  log.addEventListener('click', e => {
    const b = e.target.closest('.ask-jump');
    if (!b) return;
    const el = document.querySelector(b.dataset.jump);
    if (!el) return;
    if (window.innerWidth <= 760) closeAsk();
    if (el.tagName === 'DETAILS') el.open = true;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: el.classList.contains('pt-sec') ? 'start' : 'center' });
    el.classList.remove('pt-flash'); void el.offsetWidth; el.classList.add('pt-flash');
    setTimeout(() => el.classList.remove('pt-flash'), 2200);
  });

  function send(q) {
    say(esc(q), 'me');
    const t = say('<span>•</span><span>•</span><span>•</span>');
    t.classList.add('typing');
    setTimeout(() => {
      t.remove();
      const r = answer(q);
      say(r.html);
      setChips(r.chips || START);
    }, 500 + Math.random() * 300);
  }

  /* Understanding the question: keywords per topic (English, Hinglish, a little Hindi) */
  const TOPICS = {
    change: ['change', 'changes', 'modify', 'replace', 'different', 'alter', 'badal', 'badalna', 'badlna', 'add', 'remove', 'upgrade', 'colour', 'color', 'instead'],
    paid: ['paid', 'diya', 'diye', 'receipt', 'receipts', 'history', 'jama', 'so far', 'already'],
    pay: ['owe', 'due', 'pay', 'pays', 'payment', 'payments', 'balance', 'outstanding', 'pending', 'instalment', 'installment', 'invoice', 'money', 'paisa', 'paise', 'baaki', 'baki', 'bakaya', 'dena', 'dene', 'bhugtan', 'rupees', 'rupaye', 'पैसा', 'बाकी', 'भुगतान'],
    delay: ['delay', 'late', 'behind', 'on track', 'on time', 'slow', 'der', 'deri', 'atka', 'ruka', 'देर'],
    handover: ['handover', 'hand over', 'finish', 'completion', 'move in', 'shift', 'ready', 'deadline', 'end date', 'possession', 'khatam', 'kab tak', 'poora', 'pura', 'din', 'lagenge', 'chabi', 'keys'],
    next: ['next', 'this week', 'upcoming', 'coming', 'aage', 'agla', 'agle', 'after this', 'future', 'आगे'],
    drawings: ['drawing', 'drawings', '3d', 'render', 'renders', 'naksha', 'nakshe', 'naksa', 'layout', 'layouts', 'dwg', 'pdf', 'blueprint', 'elevation', 'elevations', 'floor plan', 'नक्शा', 'ड्राइंग'],
    photos: ['photo', 'photos', 'picture', 'pictures', 'pics', 'pic', 'image', 'images', 'tasveer', 'dikhao', 'look like', 'फोटो'],
    site: ['site', 'progress', 'happening', 'status', 'update', 'updates', 'kaam', 'chal', 'going on', 'currently', 'right now', 'काम'],
    cost: ['boq', 'cost', 'costs', 'budget', 'total', 'price', 'quotation', 'quote', 'estimate', 'value', 'kharcha', 'kharch', 'lagat', 'rate', 'kitne', 'खर्चा'],
    contact: ['contact', 'call', 'phone', 'talk', 'speak', 'architect', 'whatsapp', 'number', 'email', 'baat', 'meet', 'meeting', 'visit', 'milna', 'complaint', 'problem', 'issue', 'studio'],
    help: ['help', 'what can you', 'kya puch', 'options', 'madad'],
    thanks: ['thank', 'thanks', 'dhanyavad', 'dhanyawad', 'shukriya', 'ok thanks'],
    hello: ['hello', 'hi', 'hey', 'namaste', 'namaskar', 'good morning', 'good evening', 'नमस्ते']
  };
  const ORDER = Object.keys(TOPICS); // earlier wins a tie
  const WHEN = ['when', 'kab', 'date', 'start', 'begin', 'shuru', 'finish', 'end', 'कब'];
  const STOP = new Set(['what', 'when', 'where', 'which', 'much', 'many', 'does', 'will', 'have', 'about', 'tell', 'status', 'cost', 'costs', 'price', 'start', 'finish', 'stage', 'work', 'works', 'done', 'complete', 'progress', 'there', 'that', 'this', 'with', 'from', 'into', 'kitna', 'kitne', 'hoga', 'total', 'payment', 'amount', 'show', 'photo', 'photos', 'update', 'please', 'your', 'project', 'site', 'going', 'happening', 'paid', 'next', 'handover', 'change', 'colour', 'color', 'different', 'replace', 'instead']);

  function readQuestion(q) {
    const s = ' ' + q.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim() + ' ';
    const tokens = s.trim().split(' ');
    const match = k => k.includes(' ') ? s.includes(` ${k} `) : tokens.some(t => t === k || (k.length >= 4 && t.startsWith(k)));
    const score = {};
    ORDER.forEach(k => { score[k] = TOPICS[k].filter(match).length; });
    const top = ORDER.reduce((a, k) => (score[k] > (score[a] || 0) ? k : a), null);
    const words = tokens.filter(w => w.length > 3 && !STOP.has(w));
    const hits = name => {
      const n = String(name).toLowerCase();
      return words.filter(w => n.includes(w) || (w.endsWith('s') && n.includes(w.slice(0, -1)))).length;
    };
    const best = (list, nameOf) => {
      let b = null, n = 0;
      list.forEach((x, k) => { const h = hits(nameOf(x)); if (h > n) { b = { x, k }; n = h; } });
      return b && { ...b, n };
    };
    return { score, top, when: WHEN.some(match), hits, best };
  }

  /* Pieces answers are built from */
  const waLink = q => `https://wa.me/${STUDIO.phone}?text=${encodeURIComponent(`Hello, this is about my project "${M.P.title || ''}"${M.P.location ? ` (${M.P.location})` : ''}.${q ? `\n\n${q}` : ''}`)}`;
  const waBtn = (q, label = 'Ask the studio on WhatsApp') => `<a class="ask-wa" href="${esc(waLink(q))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i>${esc(label)}</a>`;
  const jumpBtn = (sel, label) => (document.querySelector(sel) || {}).hidden ? '' : `<button type="button" class="ask-jump" data-jump="${esc(sel)}">${esc(label)} <i class="fa-solid fa-arrow-right"></i></button>`;
  const bar = (pct, label = '') => `<span class="ask-meter">${label ? `<span class="ask-meter-name">${esc(label)}</span>` : ''}<span class="meter thin"><span style="width:${Math.round(pct)}%"></span></span><span>${Math.round(pct)}%</span></span>`;
  const photosOf = ups => ups.flatMap(u => (u.photos || []).map(src => ({ src, stage: u.stage })));
  const thumbs = list => list.length ? `<div class="ask-photos">${list.slice(0, 4).map(p =>
    `<a href="${esc(PH(p.src))}" target="_blank" rel="noopener"><img src="${esc(PH(p.src))}" alt="Site photo: ${esc(p.stage)}" loading="lazy"></a>`).join('')}</div>` : '';
  const inDays = n => n === 0 ? 'today' : n > 0 ? `in ${n} day${n === 1 ? '' : 's'}` : `${-n} day${n === -1 ? '' : 's'} ago`;
  const notYet = (what, part) => (part && !M.X[part] ? { html: `<p>This project doesn't have a ${what}. For anything about it, please ask the studio.</p>${waBtn(`I have a question about the ${what} for my project.`)}`, chips: START } : { html: `<p>Your ${what} hasn't been added yet. The studio will put it up soon.</p>${waBtn(`Could you share the ${what} for my project?`)}` });

  function stageAnswer(st, wantPhotos) {
    const k = M.stages.indexOf(st);
    let p;
    if (st.status === 'done') p = `Finished${st.ae ? ` on ${fmtDate(iso(st.ae))}` : ''}${st.late > 0 ? `, ${st.late} days after the plan` : ', on time'}.`;
    else if (st.status === 'active') p = `Started ${fmtDate(iso(st.as))}. Planned to finish ${fmtDate(iso(st.pe))} (${inDays(daysBetween(TODAY, st.pe))}).`;
    else if (st.status === 'late') p = `It was planned to start ${fmtDate(iso(st.ps))} but hasn't started yet, so it is ${st.late} days late.`;
    else p = `Planned to start ${fmtDate(iso(st.ps))} (${inDays(daysBetween(TODAY, st.ps))}) and finish ${fmtDate(iso(st.pe))}.`;
    const ups = M.updates.filter(u => u.stage === st.name);
    const u = ups[0];
    const pics = photosOf(ups);
    return {
      html: `<p><b>${esc(st.name)}</b> ${stageChip(st)}</p>
        ${st.status === 'active' ? bar(st.progress) : ''}
        <p>${p}</p>
        ${u ? `<p class="ask-sub">Latest update, ${shortDate(u.date)}: ${esc(u.note)}</p>` : ''}
        ${wantPhotos && !pics.length ? '<p class="ask-sub">No photos of this stage yet.</p>' : thumbs(pics)}
        ${jumpBtn(`#st-${k}`, 'Show on the timeline')}`,
      chips: ['What is next?', 'Is anything delayed?', `What does ${st.name.toLowerCase()} cost?`]
    };
  }

  function answer(q) {
    const { X, P, groups, contract, payBase, gst, total, payState, overall, dueNow, dueAmt, stages, active, behind, updates } = M;
    // only a design fee, no contract: the payment questions are answered from the fee's stages
    const feeOnly = !M.payTotal && M.design.length > 0, pays = feeOnly ? M.design : M.pays, sumOf = k => pays.reduce((s, p) => s + p[k], 0);
    const paid = feeOnly ? sumOf('got') : M.paid, payTotal = feeOnly ? sumOf('amount') : M.payTotal, gstPct = feeOnly ? M.feeGstPct : M.gstPct;
    const tentNote = payState.state === 'tentative' ? '<p class="ask-sub">This payment schedule is tentative: it becomes final once you approve the BOQ.</p>' : '';
    const Q = readQuestion(q);
    const t = Q.top, sc = Q.score;
    const end = M.end, slip = P.handover && end ? daysBetween(day(P.handover), day(end)) : 0;
    const handover = P.handedOver ? `The project was handed over on <b>${fmtDate(end)}</b>` : !end ? 'Handover is not fixed yet'
      : slip ? `Handover is now expected on <b>${fmtDate(end)}</b>, ${Math.abs(slip)} day${Math.abs(slip) === 1 ? '' : 's'} ${slip > 0 ? 'later' : 'earlier'} than first planned (${fmtDate(P.handover)})` : `Handover is planned for <b>${fmtDate(end)}</b>`;
    const items = groups.flatMap((g, gk) => g.items.map(i => ({ ...i, group: g.group, gk })));
    const stage = Q.best(stages, s => s.name);
    const item = Q.best(items, i => `${i.name} ${i.sub}`);
    const group = Q.best(groups, g => g.group);
    const mile = Q.best(pays, p => p.milestone);
    const moneyQ = sc.pay || sc.paid;

    // Changes to design or materials: the studio decides, so hand over with the request filled in
    if (sc.change) {
      const th = item ? { name: item.x.name, done: item.x.done } : group ? { name: group.x.group, done: group.x.done } : stage ? { name: stage.x.name, done: stage.x.progress } : null;
      return {
        html: `<p>Changes to the design, materials or finishes need the studio's go-ahead first, so the cost and dates can be checked.</p>
          ${th ? `<p class="ask-sub">${esc(th.name)} is ${Math.round(th.done)}% done${th.done >= 100 ? ', so it is already finished.' : th.done > 0 ? ', so part of it is already in place.' : ', so there is still time.'}</p>` : ''}
          ${waBtn(q, 'Send this request to the studio')}`,
        chips: ['What is next?', 'Talk to the studio', 'How much do I owe?']
      };
    }

    // Drawings: answered before stage or BOQ names, so "electrical drawing" finds the drawing
    if (t === 'drawings') {
      const only3 = /\b3\s?-?d\b|render/i.test(q), list = only3 ? M.views : M.drawings.length ? M.drawings : M.views, v3 = list === M.views && list.length, one = v3 ? '3D view' : 'drawing';
      if (!list.length) return notYet(only3 ? '3D views' : 'drawings');
      const d = Q.best(only3 ? list : [...M.drawings, ...M.views], x => `${x.name} ${x.cat || ''}`.replace(/\b(3\s?-?d|views?|renders?|drawings?)\b/gi, '')); // “views” in the question isn't a view's name
      const pick = d ? [d.x] : list.slice(0, 4);
      return {
        html: `<p>${d ? 'Here it is:' : `There ${list.length === 1 ? `is 1 ${one}` : `are ${list.length} ${one}s`} for your project${list.length > 4 ? '. The latest:' : ':'}`}</p>
          <ul class="ask-list">${pick.map(x => `<li><span>${esc(x.name)}<small>${esc([x.cat, x.rev && `Rev ${x.rev}`, x.date && fmtDate(x.date)].filter(Boolean).join(' · '))}</small></span></li>`).join('')}</ul>
          ${jumpBtn(d ? `#dw-${d.x.k}` : v3 ? '#views3d' : '#drawings', d ? 'Show it' : `Show all ${one}s`)}`,
        chips: ['Show me site photos', 'What is next?', 'Talk to the studio']
      };
    }

    // Something specific named in the question
    if (mile && moneyQ && (!stage || mile.n >= stage.n)) {
      const p = mile.x;
      const st = { paid: p.paid ? `Paid on ${fmtDate(p.paid)}.` : 'Paid.', overdue: `Due ${fmtDate(p.due)}, now ${daysBetween(day(p.due), TODAY)} days overdue.`, due: `Due ${fmtDate(p.due)} (${inDays(daysBetween(TODAY, day(p.due)))}).`, upcoming: p.due ? `Expected around ${fmtDate(p.due)}.` : 'Date to be confirmed.' }[p.status];
      return {
        html: `<p><b>${esc(p.milestone)}</b> ${payChip(p)}</p><p>${+(+p.pct || 0).toFixed(2)}% of the ${feeOnly ? 'design fee' : 'contract'}: <b>${rupees(p.amount)}</b>. ${st}${p.got && p.left ? ` ${rupees(p.got)} received so far, balance <b>${rupees(p.left)}</b>.` : ''}</p>${jumpBtn(feeOnly ? '#payments' : `#py-${mile.k}`, 'Show in payments')}`,
        chips: ['How much do I owe?', 'What have I paid so far?', 'What is next?']
      };
    }
    if (stage && !sc.cost && !moneyQ && (!item || stage.n >= item.n)) return stageAnswer(stage.x, sc.photos > 0);
    if (item && item.n > 0 && (!group || item.n >= group.n) && !moneyQ) {
      const i = item.x;
      const st = stages.find(s => s.name === i.group);
      return {
        html: `<p><b>${esc(i.name)}</b> <span class="ask-sub">· ${esc([i.group, i.sub].filter(Boolean).join(' · '))}</span></p>
          <p>${i.qty.toLocaleString('en-IN')} ${esc(i.unit)} × ${rupees(i.rate)} = <b>${rupees(i.amount)}</b></p>
          ${bar(i.done, 'Done')}
          ${st && st.status !== 'done' ? `<p class="ask-sub">It's part of ${esc(st.name)}, planned to finish ${fmtDate(iso(st.pe))}.</p>` : ''}
          ${jumpBtn(`#bg-${i.gk}`, 'Show in the BOQ')}`,
        chips: ['What is the total cost?', 'What is next?', 'How much do I owe?']
      };
    }
    if (group && !moneyQ) {
      const g = group.x;
      return {
        html: `<p><b>${esc(g.group)}</b> comes to <b>${rupees(g.amount)}</b> across ${g.items.length} item${g.items.length === 1 ? '' : 's'}.</p>${bar(g.done, 'Done')}${jumpBtn(`#bg-${group.k}`, 'Show in the BOQ')}`,
        chips: ['What is the total cost?', 'Is anything delayed?', 'How much do I owe?']
      };
    }

    // General topics
    if (t === 'paid') {
      if (!pays.length) return notYet('payment schedule');
      const done = pays.filter(p => p.got > 0);
      return {
        html: `<p>You have paid <b>${rupees(paid)}</b> of ${rupees(payTotal)}${gstPct ? ' (with GST)' : ''} (${payTotal ? Math.round(paid / payTotal * 100) : 0}%).</p>
          ${done.length ? `<ul class="ask-list">${done.map(p => `<li><span>${esc(p.milestone)}<small>${p.full ? fmtDate(p.paid) : `Part paid, balance ${rupees(p.left)}`}</small></span><b>${rupees(p.got)}</b></li>`).join('')}</ul>` : ''}
          ${dueAmt ? `<p class="ask-sub">${rupees(dueAmt)} is due now.</p>` : ''}
          ${tentNote}${jumpBtn('#payments', 'Show payments')}`,
        chips: ['How much do I owe?', 'When is the next payment?', 'What is the total cost?']
      };
    }
    if (t === 'pay') {
      if (!pays.length) return notYet('payment schedule');
      const next = pays.find(p => p.status === 'upcoming');
      return {
        html: dueNow.length
          ? `<p>You have <b>${rupees(dueAmt)}</b> due now:</p>
            <ul class="ask-list">${dueNow.map(p => `<li><span>${esc(p.milestone)}<small>${p.status === 'overdue' ? `Overdue by ${daysBetween(day(p.due), TODAY)} days` : `Due ${fmtDate(p.due)}`}</small></span><b>${rupees(p.left)}</b></li>`).join('')}</ul>
            <p class="ask-sub">Paid so far: ${rupees(paid)} of ${rupees(payTotal)}.${next ? ` After that: ${rupees(next.amount)} at “${esc(next.milestone)}”${next.due ? `, around ${fmtDate(next.due)}` : ''}.` : ''}</p>
            ${tentNote}${jumpBtn('#payments', 'Show payments')}
            ${waBtn(`I'd like to talk about the payment for "${dueNow[0].milestone}".`, 'Message the studio about this payment')}`
          : `<p>Nothing is due right now.</p><p class="ask-sub">Paid so far: ${rupees(paid)} of ${rupees(payTotal)}.${next ? ` Next: ${rupees(next.left)} at “${esc(next.milestone)}”${next.due ? `, around ${fmtDate(next.due)}` : ''}.` : ''}</p>${tentNote}${jumpBtn('#payments', 'Show payments')}`,
        chips: ['What have I paid so far?', 'What is the total cost?', 'What is next?']
      };
    }
    if (t === 'delay') {
      if (!stages.length) return notYet('project timeline', 'timeline');
      const lateDone = stages.filter(x => x.status === 'done' && x.late > 0);
      const lateNow = stages.filter(x => x.status === 'late' || (x.status === 'active' && TODAY > x.pe));
      return {
        html: `<p>${slip > 0 ? `The handover date has moved by <b>${slip} day${slip === 1 ? '' : 's'}</b>.` : behind > 0 ? `The project is running about <b>${behind} days behind</b> the original plan.` : 'The project is <b>on track</b>.'}</p>
          ${lateNow.length ? `<p>Needs attention: ${lateNow.map(x => esc(x.name)).join(', ')}.</p>` : ''}
          ${lateDone.length ? `<p class="ask-sub">Finished late: ${lateDone.map(x => `${esc(x.name)} (${x.late} days)`).join(', ')}.</p>` : ''}
          <p>${handover}.</p>
          ${jumpBtn('#timeline', 'Show the timeline')}
          ${behind > 0 ? waBtn('Could you tell me more about the delay and the plan to catch up?', 'Ask the studio about the delay') : ''}`,
        chips: ['When is handover?', 'What is next?', 'What is happening on site?']
      };
    }
    if (t === 'handover') {
      const left = stages.filter(x => x.status !== 'done');
      return {
        html: `<p>${handover}${end && !P.handedOver ? `, ${inDays(daysBetween(TODAY, day(end)))}` : ''}.</p>
          ${X.progress ? bar(overall, 'Work done') : ''}
          ${left.length ? `<p class="ask-sub">Still to come: ${left.map(x => `${esc(x.name)} (to finish ${shortDate(iso(x.pe))})`).join('; ')}.</p>` : ''}
          ${jumpBtn('#timeline', 'Show the timeline')}`,
        chips: ['Is anything delayed?', 'What is next?', 'How much do I owe?']
      };
    }
    if (t === 'next') {
      if (!stages.length) return notYet('project timeline', 'timeline');
      const soon = stages.filter(x => (x.status === 'upcoming' || x.status === 'late') && daysBetween(TODAY, x.ps) <= 45);
      const pay = dueNow[0] || pays.find(p => p.status === 'upcoming');
      return {
        html: `${active.length ? `<p><b>Now on site</b></p>${active.map(x => `${bar(x.progress, x.name)}<p class="ask-sub">Planned to finish ${fmtDate(iso(x.pe))}.</p>`).join('')}` : '<p>No stage is under way right now.</p>'}
          ${soon.length ? `<p><b>Coming up</b></p><p>${soon.map(x => `${esc(x.name)}, ${x.status === 'late' ? 'due to have started' : 'starting'} ${fmtDate(iso(x.ps))}`).join('<br>')}</p>` : ''}
          ${pay ? `<p><b>Next payment</b></p><p>${rupees(pay.left)} for “${esc(pay.milestone)}”${pay.due ? `, ${pay.status === 'overdue' ? 'overdue since' : 'due'} ${fmtDate(pay.due)}` : ''}.</p>` : ''}
          ${jumpBtn('#timeline', 'Show the timeline')}`,
        chips: ['Is anything delayed?', 'Show me site photos', 'When is handover?']
      };
    }
    if (t === 'photos') {
      const pics = photosOf(updates);
      if (!pics.length) return { html: '<p>No site photos have been added yet.</p>', chips: START };
      const u = updates.find(x => (x.photos || []).length);
      return {
        html: `<p>Latest site photos, from ${shortDate(u.date)} onwards:</p>${thumbs(pics)}<p class="ask-sub">Tap a photo to open it full size.</p>${jumpBtn('#progress', 'Show all site updates')}`,
        chips: ['What is happening on site?', 'What is next?', 'Is anything delayed?']
      };
    }
    if (t === 'site') {
      if (!X.site && !X.progress) return notYet('site progress record', 'site');
      const u = updates[0];
      return {
        html: `${X.progress ? bar(overall, 'Overall') : ''}
          ${active.map(x => bar(x.progress, x.name)).join('')}
          ${u ? `<p class="ask-sub">Latest update (${shortDate(u.date)}): ${esc(u.note)}</p>${thumbs(photosOf([u]))}` : ''}
          ${jumpBtn('#progress', 'Show site progress')}`,
        chips: ['What is next?', 'Show me site photos', 'Is anything delayed?']
      };
    }
    if (t === 'cost') {
      // no BOQ yet, but the instalments were typed as amounts: their total is the contract value
      if (!groups.length && payBase > 0) return {
        html: `<p>The ${payState.state === 'tentative' ? 'estimated' : 'total'} contract value is <b>${rupees(payBase)}</b>${payTotal !== payBase ? `, or <b>${rupees(payTotal)}</b> with ${gstPct}% GST` : ''}, paid in ${pays.length} instalment${pays.length === 1 ? '' : 's'}.</p>${tentNote}
          <p class="ask-sub">${payState.state === 'tentative' ? 'The studio’s tentative bill of quantities is in the Bill of quantities section; it will be sent to you for approval.' : 'A detailed bill of quantities hasn\'t been added for this project.'}</p>
          ${jumpBtn('#payments', 'Show payments')}`,
        chips: ['What have I paid so far?', 'How much do I owe?', 'What is the next payment?']
      };
      if (!groups.length && feeOnly) return {
        html: `<p>The design fee is <b>${rupees(payTotal)}</b>${gstPct ? ' with GST' : ''}, paid in ${pays.length} stage${pays.length === 1 ? '' : 's'}.</p>${jumpBtn('#payments', 'Show payments')}`,
        chips: ['What have I paid so far?', 'How much do I owe?']
      };
      if (!groups.length) return notYet('bill of quantities', 'boq');
      const top = [...groups].sort((a, b) => b.amount - a.amount).slice(0, 3);
      return {
        html: `<p>The total contract value is <b>${rupees(contract)}</b>${gstPct ? `, or <b>${rupees(total)}</b> with ${gstPct}% GST` : ''}.</p>
          <ul class="ask-list">${top.map(g => `<li><span>${esc(g.group)}</span><b>${lakh(g.amount)}</b></li>`).join('')}</ul>
          <p class="ask-sub">Ask about any item, for example “cost of wardrobes”.</p>
          ${jumpBtn('#boq', 'Show the BOQ')}`,
        chips: ['Cost of the modular kitchen?', 'What have I paid so far?', 'How much do I owe?']
      };
    }
    if (t === 'contact') {
      return {
        html: `<p>${P.architect ? `Your architect is <b>${esc(P.architect)}</b>.` : 'You can reach the studio here:'}</p>
          <p><a href="tel:+${STUDIO.phone}">${STUDIO.phoneShow}</a><br><a href="mailto:${STUDIO.email}">${STUDIO.email}</a></p>
          ${waBtn('', 'Message on WhatsApp')}`,
        chips: START
      };
    }
    if (t === 'help') {
      return {
        html: `<p>You can ask me things like:</p>
          <ul class="ask-list plain"><li>How much is due, and what have I paid?</li><li>When does painting start?</li><li>What does the wardrobe cost?</li><li>Is anything delayed? When is handover?</li><li>Show me the latest site photos</li><li>Show me the electrical drawing</li></ul>
          <p class="ask-sub">Hinglish works too: “kitna baaki hai?”, “painting kab shuru hogi?”</p>`,
        chips: START
      };
    }
    if (t === 'thanks') return { html: '<p>You\'re welcome! Anything else about your project?</p>', chips: START };
    if (t === 'hello') return { html: '<p>Hello! Ask me about dates, costs, site progress or payments.</p>', chips: START };
    return {
      html: `<p>I couldn't find an answer to that in your project's records.</p>
        <p class="ask-sub">The studio can help. Your question will be filled in for you:</p>
        ${waBtn(q)}
        <p class="ask-sub">Or call <a href="tel:+${STUDIO.phone}">${STUDIO.phoneShow}</a>.</p>`,
      chips: ['What can you answer?', ...START.slice(0, 4)]
    };
  }

  // Come back to where this tab was. A real client's login is remembered by the browser; the staff page's
  // "View as client" opens this page with mode 'staff' and the project to show.
  // the phone's back swipe: closes a pop-up or the assistant first, then goes back to the choice of projects (back.js)
  if (window.UASBack) window.UASBack([
    { on: $('dashView'), open: () => !$('dashView').hidden && !$('allProjects').hidden, close: () => $('allProjects').click() },
    { on: $('ask'), open: () => $('ask').classList.contains('open'), close: () => $('askClose').click() },
    ...[...document.querySelectorAll('dialog')].map(window.UASBack.dialog)]);
  $('loginView').hidden = true; // until we know whether someone is already logged in
  (async () => {
    const saved = session.get() || {};
    try {
      if (saved.mode === 'demo') { DATA = SAMPLE; MODE = 'demo'; USER = saved.user || null; }
      else if (window.UASDB) {
        const kind = saved.mode === 'staff' ? 'staff' : 'client';
        const who = await window.UASDB.user(kind);
        if (who) {
          DATA = await window.UASDB.load(kind); MODE = kind;
          USER = kind === 'staff' ? saved.user || null : window.UASDB.usernameOf(who);
        }
      }
    } catch (x) { USER = null; }
    const mine = USER ? projectsOf(USER) : [];
    if (!mine.length) { USER = null; MODE = null; }
    if (MODE === 'client') window.UASDB.visited(); // came back while still logged in
    const pr = saved.project && mine.find(x => x.id === saved.project);
    show(pr || (mine.length === 1 ? mine[0] : mine.length ? 'pick' : null));
  })();
})();

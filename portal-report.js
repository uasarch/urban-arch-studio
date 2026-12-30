/* Downloads for the client portal and the staff page: the complete project details as a PDF report
   (a print-ready page the browser saves as PDF), as an Excel file, and all drawings as one ZIP.
   Works on the projects it is given, so a client only ever downloads their own. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const day = s => (s ? new Date(s + 'T00:00:00') : null);
  const now = new Date();
  const TODAY = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fmtDate = s => (s ? day(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const rupees = n => '₹' + Math.round(n || 0).toLocaleString('en-IN');
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);
  const TYPES = { architecture: 'Architecture', interior: 'Interior Design', landscape: 'Landscape Design', management: 'Project Management' };
  const STUDIO = { name: 'Urban Arch Studio', phone: '+91 98698 25589', email: 'utkarsh@urbanarchstudio.in' };
  // a BOQ group's items in order: its own first, then each sub-group's, depth first, as a sub-group can hold
  // sub-groups of its own (Master bedroom › Wardrobe). trail lists the sub-groups an item sits in; sub names them.
  const boqRows = g => {
    const out = [];
    const walk = (node, trail) => {
      // key names the item within its group (the sub-group it sits in and its place there), for picking items to download
      (node.items || []).forEach(([name, qty, unit, rate, done, id], n) => out.push({ key: `${trail.length ? trail[trail.length - 1].key : 'r'}:${n}`, id: id || null, name, qty: +qty || 0, unit, rate: +rate || 0, done: +done || 0, amount: (+qty || 0) * (+rate || 0), trail, sub: trail.map(t => t.name).join(' › ') }));
      (node.subs || []).forEach((s, k) => walk(s, [...trail, { key: `${trail.length ? trail[trail.length - 1].key + '.' : ''}${k}`, name: s.name || 'Other' }]));
    };
    walk(g, []);
    return out;
  };
  // the sub-group headings to show above item n: each level whose sub-group starts there, with its total
  const boqHeads = (items, n) => {
    const t = items[n].trail, p = (items[n - 1] || {}).trail || [];
    return t.map((x, depth) => ({ ...x, depth })).filter(x => !p[x.depth] || p[x.depth].key !== x.key)
      .map(x => ({ name: x.name, depth: x.depth, amount: items.filter(i => i.trail.some(y => y.key === x.key)).reduce((s, i) => s + i.amount, 0) }));
  };
  /* BOQ approvals. The client approves the BOQ as a whole; each approval keeps a frozen copy of it (see
     boq_approvals in supabase/setup.sql). Later changes are found by comparing the BOQ with that copy, item by
     item: an item is known by its permanent id (it[5]), so renaming or moving it keeps it the same item. A copy
     approved before items had ids is matched by place. Only the name, quantity, unit and rate count as a change:
     "% done" moves on site and needs no approval. */
  const boqFlat = boq => (boq || []).flatMap((g, gi) => boqRows(g).map(r => ({ ...r, gi, group: g.group || 'Items', pk: `${gi}|${r.key}` })));
  const trimmed = v => String(v ?? '').trim();
  const sameItem = (a, b) => trimmed(a.name) === trimmed(b.name) && a.qty === b.qty && trimmed(a.unit) === trimmed(b.unit) && a.rate === b.rate;
  // items: Map from an item's place (pk) to { status: 'same' | 'changed' | 'new', before }; removed: approved items now gone
  const boqDiff = (boq, approved) => {
    const before = boqFlat(approved), byId = new Map(), byPlace = new Map(), used = new Set(), items = new Map();
    before.forEach(b => (b.id ? byId : byPlace).set(b.id || b.pk, b));
    boqFlat(boq).forEach(i => {
      const b = (i.id && byId.get(i.id)) || byPlace.get(i.pk);
      if (b) used.add(b);
      items.set(i.pk, !b ? { status: 'new' } : sameItem(i, b) ? { status: 'same', before: b } : { status: 'changed', before: b });
    });
    const removed = before.filter(b => !used.has(b));
    return { items, removed, count: [...items.values()].filter(x => x.status !== 'same').length + removed.length };
  };
  const boqValue = (boq, gst) => { const c = boqFlat(boq).reduce((s, i) => s + i.amount, 0); return c + c * Math.max(0, +gst || 0) / 100; };
  // where a project's BOQ stands with the client:
  // none (nothing to approve), unapproved (never approved), pending (changes since the last approval) or approved
  const boqStatus = pr => {
    const list = pr.approvals || [], last = list[list.length - 1] || null, n = boqFlat(pr.boq).length;
    const gstNow = Math.max(0, +((pr.project || {}).gst) || 0), valueNow = boqValue(pr.boq, gstNow);
    if (!last) return { state: n ? 'unapproved' : 'none', last, count: n, valueNow, list };
    const diff = boqDiff(pr.boq, last.boq), gstThen = Math.max(0, +last.gst || 0), gstChanged = gstThen !== gstNow;
    const count = diff.count + (gstChanged ? 1 : 0);
    return { state: count ? 'pending' : 'approved', last, diff, gstChanged, gstThen, gstNow, count, valueNow, valueThen: boqValue(last.boq, gstThen), list };
  };
  const when = t => (t ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  // which BOQ the contract payments are worked out from, and whether that schedule is tentative or final.
  // Until the client approves the BOQ they are shown, the schedule follows the studio's latest BOQ, sent or not
  // (boqDraft; the portal gets null when it is the same as boq) and is tentative. Once approved, it follows the
  // approved BOQ and is final; later unsent changes leave it alone until they are sent. Without approvals switched
  // on, or with no BOQ at all (typed instalment amounts), it follows boq and has no label (state '').
  const payState = (pr, off = window.portalBoq.off) => {
    if (off) return { boq: pr.boq || [], state: '' };
    const S = boqStatus(pr);
    if (S.state === 'approved') return { boq: pr.boq, state: 'final', version: S.last.version, at: S.last.approved_at };
    const boq = pr.boqDraft || pr.boq || [];
    return { boq, state: boqFlat(boq).length ? 'tentative' : '' };
  };
  const payContract = pr => boqFlat(payState(pr).boq).reduce((s, i) => s + i.amount, 0);
  /* Where a change in the change log stands. Its cost is approved with the BOQ: c.boq says how it got there, either as a
     line of its own ({ bid }) or through BOQ changes made by hand ({ own, sentAfter }; see admin.js). opts.draft: the
     studio's unsent BOQ, on the staff page. Returns { k, cost, version } */
  const changeState = (pr, c, opts = {}) => {
    const off = opts.off ?? window.portalBoq.off, bid = c.boq && c.boq.bid, list = pr.approvals || [];
    const amount = boq => { const i = boqFlat(boq).find(x => x.id === bid); return i ? i.amount : null; };
    const live = bid ? amount(pr.boq) : null, cost = live != null && !opts.draft ? live : c.cost;
    const is = (k, version) => ({ k, cost, version });
    if (c.drop) return is('drop');
    if (cost == null) return is('open');
    if (!+cost) return is('free');
    if (!c.boq) return is('todo');
    if (bid ? live == null || (opts.draft && amount(opts.draft) !== live) : c.boq.sentAfter == null) return is('unsent');
    if (off) return is('sent');
    const last = list[list.length - 1], a = bid ? last && amount(last.boq) === live && list.find(x => amount(x.boq) === live) : list.find(x => x.version > c.boq.sentAfter);
    return a ? is('approved', a.version) : is('waiting');
  };
  // off: approvals are not switched on (the pages set it from the loaded data)
  window.portalBoq = { rows: boqRows, heads: boqHeads, flat: boqFlat, diff: boqDiff, status: boqStatus, value: boqValue, when, payState, payContract, changeState, off: false };
  // What a project includes. The studio switches parts off on the staff page (Details): a design-only project, say, has no
  // BOQ, vendor payments, timeline or site progress. A BOQ, vendor payments or site updates already there are still shown.
  // progress = the "% done" figures, which come from the BOQ
  window.portalParts = pr => {
    const P = pr.project || {}, boq = !P.noBoq || !!(boqFlat(pr.boq || []).length || boqFlat(pr.boqDraft || []).length);
    return { timeline: !P.noTimeline, boq, vendors: !P.noVendors || !!(pr.vendorPays || []).length, site: !P.noSite || !!(pr.updates || []).length, progress: boq && !P.noSite };
  };
  // Money received against one payment of this size (with GST): received in full on one date (p.paid), or in parts,
  // p.recs = [{ date, amt }]. rows = each receipt with the balance left after it. Under a rupee left counts as settled.
  // what the client chose in a choice row, and in the current round of a selection (null: not chosen yet)
  window.portalPickOf = c => { const o = ((c.selection || {}).opts || []).find(x => x.id === c.option_id) || {}; return { id: c.option_id, name: o.name || 'Option', at: c.chosen_at, by: c.signed_name, note: c.note || '', sel: c.selection }; };
  window.portalPick = (pr, s) => { const c = (pr.choices || []).find(x => x.selection_id === s.id && x.round === (s.round || 1)); return c ? window.portalPickOf(c) : null; };
  window.portalPay = (p, amount) => {
    const recs = p.recs || [];
    if (!recs.length) return { rows: [], got: p.paid ? amount : 0, left: p.paid ? 0 : amount, full: !!p.paid, paid: p.paid || null, over: 0 };
    let got = 0;
    const rows = recs.map(r => { got += Math.max(0, +r.amt || 0); const d = amount - got; return { date: r.date || null, amt: Math.max(0, +r.amt || 0), left: d < 1 ? 0 : d, over: d <= -1 ? -d : 0 }; });
    const end = rows[rows.length - 1], full = got > 0 && !end.left;
    return { rows, got, left: end.left, full, paid: full ? recs.map(r => r.date || '').sort().pop() || null : null, over: end.over };
  };
  const boqGroup = (group, gi, items) => {
    const amount = items.reduce((s, i) => s + i.amount, 0);
    return { group, gi, items, amount, done: amount ? items.reduce((s, i) => s + i.amount * i.done / 100, 0) / amount * 100 : 0 };
  };
  // opts.boqPick(project, groupIndex, item) says whether a BOQ item goes into the download; none given = every item
  const pickedGroups = (pr, m, opts) => (!opts || !opts.boqPick ? m.groups
    : m.groups.map(g => boqGroup(g.group, g.gi, g.items.filter(i => opts.boqPick(pr, g.gi, i)))).filter(g => g.items.length));
  const size = n => (!n ? '' :n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const fileSafe = s => String(s || 'project').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'project';

  // everything the downloads show, worked out from one project's data
  function summary(pr) {
    const P = pr.project || {};
    const groups = (pr.boq || []).map((g, gi) => ({ g, gi, rows: boqRows(g) })).filter(x => x.rows.length).map(({ g, gi, rows: items }) => boqGroup(g.group, gi, items));
    const contract = groups.reduce((s, g) => s + g.amount, 0);
    const overall = contract ? groups.reduce((s, g) => s + g.amount * g.done / 100, 0) / contract * 100 : 0;
    const gstPct = Math.max(0, +P.gst || 0), gst = contract * gstPct / 100, total = contract + gst; // payments are shares of the total with GST
    // a project without a BOQ has typed instalment amounts (amt): the payments' total is their sum
    const pc = payContract(pr); // the BOQ value the payments follow (see payState)
    const payBase = pc > 0 ? pc : (pr.payments || []).reduce((s, p) => s + Math.max(0, +p.amt || 0), 0), payGst = payBase * gstPct / 100;
    const statusOf = p => (p.full ? 'Paid' : p.due && day(p.due) < TODAY ? 'Overdue' : p.due && daysBetween(TODAY, day(p.due)) <= 30 ? 'Due soon' : 'Upcoming');
    const withPay = (p, base, gst) => { const amount = base + gst, x = { ...p, base, gst, amount, ...window.portalPay(p, amount) }; return { ...x, status: statusOf(x) }; };
    const pays = (pr.payments || []).map(p => {
      const f = (+p.pct || 0) / 100, base = payBase * f, pgst = p.noGst ? 0 : payGst * f;
      return withPay(p, base, pgst);
    });
    // the design fee (a lump sum split into stages) and the vendor payments shown to the client
    const fee = Math.max(0, +P.designFee || 0), feeGstPct = Math.max(0, +P.designGst || 0);
    const design = fee ? (pr.designPays || []).map(p => { const base = fee * (+p.pct || 0) / 100, g = p.noGst ? 0 : base * feeGstPct / 100; return withPay(p, base, g); }) : [];
    const vendors = (pr.vendorPays || []).filter(v => v.show).map(v => { const base = Math.max(0, +v.amount || 0), g = base * Math.max(0, +v.gst || 0) / 100; return { ...withPay(v, base, g), gstPct: Math.max(0, +v.gst || 0) }; })
      .reverse().sort((a, b) => (b.paid || b.due || '9999-99-99').localeCompare(a.paid || a.due || '9999-99-99')); // newest first, by date paid, or due until then; no date on top (as on the staff page)
    const isDue = p => p.status === 'Overdue' || p.status === 'Due soon';
    const paid = pays.reduce((s, p) => s + p.got, 0);
    const due = [...pays, ...design, ...vendors].filter(isDue).reduce((s, p) => s + p.left, 0);
    const stages = (pr.stages || []).map(s => {
      const progress = +s.progress || 0, ps = (s.planned || [])[0], as = (s.actual || [])[0];
      const status = progress >= 100 ? 'Done' : as ? `In progress (${progress}%)` : ps && day(ps) < TODAY ? 'Not started, late' : 'Upcoming';
      return { name: s.name, ps, pe: (s.planned || [])[1], as, ae: (s.actual || [])[1], progress, status };
    });
    const updates = [...(pr.updates || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const drawings = (pr.drawings || []).map(d => (d.is3d ? { ...d, cat: ['3D view', d.cat].filter(Boolean).join(', ') } : d)).sort((a, b) => (a.cat || '').localeCompare(b.cat || '') || (b.date || '').localeCompare(a.date || ''));
    // a tentative schedule from a BOQ not yet sent to the client: the PDF shows that BOQ under Payments
    const ps = payState(pr), srcGroups = ps.state === 'tentative' && pr.boqDraft ? ps.boq.map((g, gi) => ({ g, gi, rows: boqRows(g) })).filter(x => x.rows.length).map(({ g, gi, rows: items }) => boqGroup(g.group, gi, items)) : null;
    return { P, title: P.title || 'Untitled project', groups, contract, payBase, payState: ps, srcGroups, gstPct, gst, total, payTotal: payBase + payGst * (1 - (pr.payments || []).filter(p => p.noGst).reduce((s, p) => s + (+p.pct || 0), 0) / 100), overall, pays, paid, due, fee, feeGstPct, design, vendors, stages, updates, drawings };
  }

  const loaded = {};
  const loadScript = src => loaded[src] || (loaded[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve;
    s.onerror = () => { delete loaded[src]; reject(new Error('The download tool didn\'t load. Check your internet connection and try again.')); };
    document.head.appendChild(s);
  }));
  const saveBlob = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const stamp = () => {
    const d = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  };
  // opts.label names a download of one part ("BOQ"): it goes on the file name and the report's cover
  // opts.parts lists the parts to include (timeline, boq, payments, design, vendors, drawings, updates, photos); none given = all
  const wants = opts => { const p = opts && Array.isArray(opts.parts) ? opts.parts : null; return k => !p || p.includes(k); };
  const baseName = projects => (projects.length === 1 ? fileSafe(summary(projects[0]).title) : 'All projects');

  /* ---------- PDF report ---------- */
  const abs = src => { try { return new URL(src, location.href).href; } catch (e) { return ''; } };
  const table = (head, rows, numCols = []) => rows.length ? `<table><thead><tr>${head.map((h, i) => `<th${numCols.includes(i) ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="none">Not added yet.</p>';
  // writes a page in the studio's report format into the tab w, then opens the print window. cover and foot are HTML
  function printPage(w, title, cover, body, foot) {
    const logo = abs('assets/uploads/2023/05/Untitled-design-2026-03-09T163347.533.png');
    w.document.open();
    w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Epilogue:wght@400;500;600&family=Roboto:wght@400;500&display=swap" rel="stylesheet">
<style>
  /* our own page header and footer: filling the margin boxes keeps the browser's (date, title, about:blank) off the PDF */
  @page { size: A4; margin: 14mm 13mm 16mm;
    @top-left { content: ""; } @top-center { content: ""; } @top-right { content: ""; }
    @bottom-left { content: "Urban Arch Studio · urbanarchstudio.in"; font: 8pt Roboto, system-ui, sans-serif; color: #888; }
    @bottom-center { content: ""; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Roboto, system-ui, sans-serif; color: #888; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #3a3a3a; font: 10.5pt/1.5 Roboto, system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { max-width: 820px; margin: 0 auto; padding: 24px 16px 48px; }
  h1, h2, h3, .eyebrow, .kpis b, .cover b { font-family: Epilogue, system-ui, sans-serif; color: #111; }
  .bar { position: sticky; top: 0; display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; background: #111; color: #fff; padding: 12px 16px; font-size: 14px; }
  .bar button { font: 500 14px Epilogue, sans-serif; background: #fff; color: #111; border: 0; border-radius: 999px; padding: 9px 18px; cursor: pointer; }
  .cover { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding-bottom: 14px; border-bottom: 2px solid #111; margin-bottom: 22px; }
  .cover img { height: 42px; }
  .cover p { margin: 0; text-align: right; font-size: 9.5pt; color: #666; }
  .cover b { font-size: 12pt; display: block; }
  .eyebrow { margin: 0; font-size: 8.5pt; letter-spacing: .14em; text-transform: uppercase; color: #777; }
  h1 { font-size: 20pt; font-weight: 600; margin: 2px 0 4px; line-height: 1.2; }
  .meta { margin: 0 0 14px; color: #666; }
  .stamp { margin: 0 0 8px; padding: 10px 14px; border: 2px solid #006300; border-radius: 6px; color: #333; }
  .stamp b { display: block; color: #006300; font-family: Epilogue, system-ui, sans-serif; font-weight: 600; }
  .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 8px; }
  .kpis div { border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
  .kpis span { display: block; font-size: 8.5pt; color: #777; }
  .kpis b { font-size: 11.5pt; font-weight: 600; }
  h2 { font-size: 13pt; font-weight: 600; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #ccc; break-after: avoid; }
  h3 { font-size: 10.5pt; font-weight: 600; margin: 12px 0 4px; break-after: avoid; }
  h3 span { font-weight: 400; color: #777; font-family: Roboto, sans-serif; font-size: 9.5pt; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th { text-align: left; font-weight: 500; color: #777; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .06em; border-bottom: 1px solid #bbb; padding: 4px 6px; }
  td { border-bottom: 1px solid #e6e6e6; padding: 5px 6px; vertical-align: top; }
  tr { break-inside: avoid; }
  .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td b { color: #111; font-weight: 500; }
  .total { display: flex; justify-content: flex-end; gap: 16px; margin: 6px 0 0; padding: 6px; border-top: 2px solid #111; }
  .total b { color: #111; }
  .none { color: #888; font-style: italic; margin: 4px 0; }
  .up { break-inside: avoid; padding: 8px 0; border-bottom: 1px solid #e6e6e6; }
  .up p { margin: 0 0 4px; }
  .up-head { color: #555; }
  .photos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 6px; }
  .photos img { width: 100%; height: 110px; object-fit: cover; border-radius: 4px; background: #eee; }
  .foot { margin-top: 28px; padding-top: 10px; border-top: 1px solid #ccc; font-size: 9pt; color: #777; }
  .stamp.draft { border-color: #999; } .stamp.draft b { color: #555; }
  .facts td { width: 36%; } .facts td:nth-child(odd) { width: 14%; color: #777; }
  .close { break-inside: avoid; } .close + .foot { margin-top: 10px; padding-top: 6px; break-before: avoid; }
  .terms { white-space: pre-line; margin: 0; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; break-inside: avoid; }
  .sign div { padding-top: 48px; } .sign p { margin: 0; padding-top: 6px; border-top: 1px solid #111; }
  @media (max-width: 640px) { .kpis { grid-template-columns: repeat(2, 1fr); } .photos { grid-template-columns: repeat(2, 1fr); } table { font-size: 8.5pt; } }
  @media print { .bar { display: none; } .page { padding: 0; max-width: none; } }
</style></head><body>
<div class="bar"><span>To keep a copy, choose <b>Save as PDF</b> as the printer.</span><button type="button" onclick="window.print()">Save as PDF / Print</button></div>
<div class="page">
  <div class="cover">
    <img src="${esc(logo)}" alt="${STUDIO.name}">
    <p>${cover}</p>
  </div>
  ${body}
  <p class="foot">${STUDIO.name} · ${STUDIO.phone} · ${STUDIO.email}. ${foot}</p>
</div></body></html>`);
    w.document.close();
    // open the print window once the photos and fonts are in (or after 8 seconds at most)
    const imgs = [...w.document.images];
    const ready = Promise.all(imgs.map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }))));
    const fonts = w.document.fonts ? w.document.fonts.ready : null;
    Promise.race([Promise.all([ready, fonts]), new Promise(r => setTimeout(r, 8000))]).then(() => { try { w.focus(); w.print(); } catch (e) { /* the button in the page still works */ } });
  }
  // a vendor work order (staff page): its sums, and its PDF. Call workOrder straight from a click
  // a work order item sold as sheets, boxes…: the other count, after the unit ("sq ft" → "13 sheets", "sheet" → "416 sq ft"; or rft, kg…)
  const pieceNote = x => {
    const q = +x.qty || 0, per = +x.per || 0, pack = String(x.pack || '').trim() || 'piece', r2 = n => (Math.round(n * 100) / 100).toLocaleString('en-IN');
    if (!q || !per) return '';
    const byPack = String(x.unit || '').trim().toLowerCase() === pack.toLowerCase();
    const pu = esc(String(x.pu || '').trim() || (byPack || !String(x.unit || '').trim() ? 'sq ft' : String(x.unit).trim())); // sq ft, rft, kg…
    return `<br><small>${byPack ? `${r2(q * per)} ${pu}` : `${r2(q / per)} ${esc(/(s|x|ch|sh)$/i.test(pack) ? `${pack}es` : `${pack}s`)}`} (${r2(per)} ${pu} each)</small>`;
  };
  // the quantity in the unit the rate is per (ru): 26 sheets at a rate per sq ft of 32 sq ft sheets is 832. No ru: the quantity's unit
  const rateQty = x => {
    const q = +x.qty || 0, ru = String(x.ru || '').trim().toLowerCase(), u = String(x.unit || '').trim().toLowerCase(), per = +x.per || 0;
    const pack = (String(x.pack || '').trim() || 'piece').toLowerCase();
    if (!ru || ru === u || !(per > 0)) return q;
    return ru === pack ? q / per : u === pack ? q * per : q;
  };
  const lineAmt = x => rateQty(x) * (+x.rate || 0);
  // transport and labour are optional lump sums on top of the items; GST, when it is on for the order, is
  // charged on them too. extras: the ones entered; pct: the GST rate charged, 0 when it is off (noGst)
  const orderSums = o => {
    const items = (o.items || []).reduce((s, x) => s + lineAmt(x), 0), extras = [['Transport', +o.transport || 0], ['Labour', +o.labour || 0]].filter(x => x[1] > 0);
    const base = extras.reduce((s, x) => s + x[1], items), pct = o.noGst ? 0 : Math.max(0, +o.gst || 0), gst = base * pct / 100;
    return { items, extras, base, pct, gst, total: base + gst };
  };
  function workOrder(o, no) {
    const w = window.open('', '_blank');
    if (!w) return false;
    const t = orderSums(o), facts = [['Vendor', [o.vendor, o.address].filter(Boolean).join(', ')], ['Phone', o.phone], ['GSTIN', o.gstin], ['Site', o.site], ['Order date', fmtDate(o.date)], ['Start', fmtDate(o.start)], ['Finish by', fmtDate(o.finish)]].filter(f => f[1]);
    const say = { draft: ['Draft', 'Not issued yet. Do not start work on this copy.'], cancelled: ['Cancelled', 'This order is no longer valid.'] }[o.state];
    printPage(w, `${no} - ${fileSafe(o.vendor || 'vendor')} - ${stamp()}`, `<b>Work order ${esc(no)}</b>${esc(o.vendor)}<br>${fmtDate(o.date)}`, `
      <p class="eyebrow">Work order ${esc(no)}</p>
      <h1>${esc(o.work || 'Work order')}</h1>
      ${say ? `<p class="stamp draft"><b>${say[0]}</b>${say[1]}</p>` : ''}
      <table class="facts"><tbody>${facts.map((f, n) => (n % 2 ? '' : `<tr>${[f, facts[n + 1] || ['', '']].map(([k, v]) => `<td>${k}</td><td><b>${esc(v)}</b></td>`).join('')}</tr>`)).join('')}</tbody></table>
      <h2>Items</h2>
      ${table(['No.', 'Item', 'Qty', 'Unit', 'Rate', 'Amount'], [...(o.items || []).map((x, n) => [n + 1, `<b>${esc(x.name)}</b>${x.spec ? `<br>${esc(x.spec)}` : ''}`, (+x.qty || 0).toLocaleString('en-IN'), esc(x.unit) + pieceNote(x), `₹${(+x.rate || 0).toLocaleString('en-IN')}${String(x.ru || '').trim() && rateQty(x) !== (+x.qty || 0) ? ` / ${esc(String(x.ru).trim())}` : ''}`, `<b>${rupees(lineAmt(x))}</b>`]), ...t.extras.map(([k, v]) => ['', `<b>${k}</b>`, '', '', '', `<b>${rupees(v)}</b>`])], [2, 4, 5])}
      ${t.gst ? `<p class="total"><span>Total before GST</span><b>${rupees(t.base)}</b></p><p class="total"><span>GST ${t.pct}%</span><b>${rupees(t.gst)}</b></p>` : ''}
      <p class="total"><span>Order total${t.gst ? ' including GST' : ''}</span><b>${rupees(t.total)}</b></p>
      ${(o.stages || []).length ? `<h2>Payment stages</h2>${table(['Stage', 'Share', `Amount${t.gst ? ' with GST' : ''}`], o.stages.map(p => [`<b>${esc(p.name)}</b>`, `${+(+p.pct || 0).toFixed(2)}%`, `<b>${rupees(t.total * (+p.pct || 0) / 100)}</b>`]), [1, 2])}` : ''}
      <div class="close">${o.terms ? `<h2>Terms</h2><p class="terms">${esc(o.terms)}</p>` : ''}
      <div class="sign"><div><p>For ${STUDIO.name}<br>Name, signature and date</p></div><div><p>Accepted by ${esc(o.vendor || 'the vendor')}<br>Name, signature and date</p></div></div></div>`,
      `Work order ${esc(no)}.`);
    return true;
  }

  /* ---------- Invoices raised on the staff page (p.bill, see admin.js) ---------- */
  const STATES = { '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh' };
  // site in the state of the firm's GSTIN: half CGST, half SGST. In another state: IGST
  const billSums = b => {
    const base = +b.base || 0, pct = b.gst ? +b.pct || 0 : 0, r2 = n => Math.round(n * 100) / 100, home = !b.pos || !b.gstin || b.pos === b.gstin.slice(0, 2);
    const taxes = !pct ? [] : home ? ['SGST', 'CGST'].map(name => ({ name, pct: pct / 2, amt: r2(base * pct / 200) })) : [{ name: 'IGST', pct, amt: r2(base * pct / 100) }];
    const tax = r2(taxes.reduce((s, t) => s + t.amt, 0));
    return { base, taxes, tax, total: r2(base + tax) };
  };
  const inWords = n => {
    const A = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'], B = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const say = x => (x >= 1e7 ? `${say(Math.floor(x / 1e7))} Crore ${say(x % 1e7)}` : x >= 1e5 ? `${say(Math.floor(x / 1e5))} Lakh ${say(x % 1e5)}` : x >= 1e3 ? `${say(Math.floor(x / 1e3))} Thousand ${say(x % 1e3)}` : x >= 100 ? `${A[Math.floor(x / 100)]} Hundred ${say(x % 100)}` : x >= 20 ? `${B[Math.floor(x / 10)]} ${A[x % 10]}` : A[x]).trim();
    const p = Math.round(n * 100), r = Math.floor(p / 100), k = p % 100;
    return `INR ${say(r) || 'Zero'}${k ? ` and ${say(k)} Paise` : ''} Only`;
  };
  // the invoice as a PDF, laid out like the studio's own invoices. Call straight from a click
  function invoice(b, draft) {
    const w = window.open('', '_blank');
    if (!w) return false;
    const s = billSums(b), m = n => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), st = c => (c ? `${STATES[c]}, Code : ${c}` : ''), ln = t => esc(t).replace(/\n/g, '<br>');
    const kv = L => L.filter(x => x[1]).map(([k, v]) => `<br>${k}: ${esc(v)}`).join('');
    w.document.open();
    w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${draft ? 'Draft invoice' : 'Invoice'} ${b.no} - ${fileSafe(b.name)} - ${fileSafe(b.to.name)}`)}</title>
<style>
  @page { size: A4; margin: 14mm 13mm; @top-left { content: ""; } @top-center { content: ""; } @top-right { content: ""; } @bottom-left { content: ""; } @bottom-center { content: ""; } @bottom-right { content: ""; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #111; font: 10pt/1.45 Arial, Helvetica, sans-serif; }
  .bar { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; background: #111; color: #fff; padding: 12px 16px; font-size: 14px; }
  .bar button { font: inherit; background: #fff; color: #111; border: 0; border-radius: 999px; padding: 9px 18px; cursor: pointer; }
  .page { max-width: 760px; margin: 0 auto; padding: 24px 16px; }
  h1 { font-size: 13pt; text-align: center; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; } .page > table + table { margin-top: -1px; }
  td, th { border: 1px solid #555; padding: 5px 7px; vertical-align: top; text-align: left; font-weight: 400; }
  .n { text-align: right; white-space: nowrap; } small { font-size: 8.5pt; color: #444; }
  .items td { border-top: 0; border-bottom: 0; } .items .gap td { height: 150px; } .items tfoot td { border: 1px solid #555; }
  .sign { height: 92px; text-align: right; position: relative; } .sign span { position: absolute; right: 7px; bottom: 5px; }
  .end { text-align: center; font-size: 9pt; margin: 8px 0 0; }
  @media print { .bar { display: none; } .page { padding: 0; max-width: none; } }
</style></head><body>
<div class="bar"><span>To keep a copy, choose <b>Save as PDF</b> as the printer.</span><button type="button" onclick="window.print()">Save as PDF / Print</button></div>
<div class="page">
  <h1>${draft ? 'DRAFT – ' : ''}${b.gst ? 'Tax Invoice' : 'Invoice'}</h1>
  <table><tbody>
    <tr><td rowspan="2" style="width:56%"><b>${esc(b.name)}</b>${b.address ? `<br>${ln(b.address)}` : ''}${kv([['GSTIN/UIN', b.gstin], ['State Name', b.gstin && st(b.gstin.slice(0, 2))], ['PAN', b.pan]])}</td><td><small>Invoice No.</small><br><b>${esc(b.no)}</b></td><td><small>Dated</small><br><b>${fmtDate(b.date)}</b></td></tr>
    <tr><td colspan="2">${b.pos ? `<small>Place of Supply</small><br>${esc(st(b.pos))}` : ''}</td></tr>
    <tr><td colspan="3"><small>Buyer (Bill to)</small><br><b>${esc(b.to.name)}</b>${b.to.address ? `<br>${ln(b.to.address)}` : ''}${kv([['GSTIN/UIN', b.to.gstin], ['State Name', st(b.to.state)]])}</td></tr>
  </tbody></table>
  <table class="items"><thead><tr><th style="width:44px">Sl No.</th><th>Particulars</th>${b.gst ? '<th style="width:90px">HSN/SAC</th>' : ''}<th class="n" style="width:140px">Amount</th></tr></thead><tbody>
    <tr><td>1</td><td><b>${esc(b.desc)}</b></td>${b.gst ? `<td>${esc(b.sac)}</td>` : ''}<td class="n"><b>${m(s.base)}</b></td></tr>
    ${s.taxes.map(t => `<tr><td></td><td class="n"><b>${t.name} ${t.pct}%</b></td><td></td><td class="n"><b>${m(t.amt)}</b></td></tr>`).join('')}
    <tr class="gap"><td></td><td></td>${b.gst ? '<td></td>' : ''}<td></td></tr></tbody>
    <tfoot><tr><td></td><td class="n">Total</td>${b.gst ? '<td></td>' : ''}<td class="n"><b>₹ ${m(s.total)}</b></td></tr></tfoot></table>
  <table><tbody><tr><td><small>Amount Chargeable (in words)</small><small style="float:right"><i>E. &amp; O.E</i></small><br><b>${inWords(s.total)}</b></td></tr></tbody></table>
  ${s.taxes.length ? `<table><thead><tr><th>HSN/SAC</th><th class="n">Taxable Value</th>${s.taxes.slice().reverse().map(t => `<th class="n">${t.name} ${t.pct}%</th>`).join('')}<th class="n">Total Tax Amount</th></tr></thead><tbody><tr><td>${esc(b.sac)}</td><td class="n">${m(s.base)}</td>${s.taxes.map(t => `<td class="n">${m(t.amt)}</td>`).join('')}<td class="n"><b>${m(s.tax)}</b></td></tr>
    <tr><td colspan="${3 + s.taxes.length}"><small>Tax Amount (in words)</small><br><b>${inWords(s.tax)}</b></td></tr></tbody></table>` : ''}
  <table><tbody><tr><td style="width:56%">${b.remark ? `<small><i>Remarks:</i></small><br>${esc(b.remark)}` : ''}${b.bank ? `${b.remark ? '<br>' : ''}<small><i>Bank details:</i></small><br>${ln(b.bank)}` : ''}</td><td class="sign"><b>for ${esc(b.name)}</b><span>Authorised Signatory</span></td></tr></tbody></table>
  <p class="end">This is a Computer Generated Invoice</p>
</div></body></html>`);
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* the button in the page still works */ } }, 300);
    return true;
  }

  // Call straight from a click (the report opens in a new tab, which browsers only allow from a click).
  // opts.photoUrl turns a stored photo into an address; opts.client is the client's name for the cover.
  function pdf(projects, opts = {}) {
    const w = window.open('', '_blank');
    if (!w) return false;
    const photo = src => abs(opts.photoUrl ? opts.photoUrl(src) : src);
    // an Invoice column (the attached file's name), only when a row of that table has one
    const invName = p => [p.bill && `No. ${p.bill.no}`, p.inv && p.inv.file && (p.inv.fname || 'Attached')].filter(Boolean).join(', ');
    const hasInv = rows => rows.some(invName);
    const invCol = rows => (hasInv(rows) ? ['Invoice'] : []), invOf = (rows, p) => (hasInv(rows) ? [esc(invName(p)) || '–'] : []);
    // the status, and under it each part received with the balance after it
    const payText = p => [p.full ? `Paid${p.paid ? ` ${fmtDate(p.paid)}` : ''}` : esc(p.got ? `Part paid, ${p.status.toLowerCase()}` : p.status), ...p.rows.map(r => `${r.date ? `${fmtDate(r.date)}: ` : ''}${rupees(r.amt)} received, balance ${rupees(r.left)}`)].join('<br>');
    // design fee and vendor tables, with a totals row and paid / balance
    const subPays = (rows, first, gstHead, share) => {
      const T = k => rows.reduce((s, p) => s + (+p[k] || 0), 0), paidAmt = rows.reduce((s, p) => s + p.got, 0);
      const name = p => esc(share ? p.milestone : [p.vendor, p.work].filter(Boolean).join(' · ') || 'Vendor');
      return table([first, ...(share ? ['Share'] : []), 'Amount', gstHead, 'Total', 'Due date', 'Status', ...invCol(rows)],
        [...rows.map(p => [`<b>${name(p)}</b>`, ...(share ? [`${+(+p.pct || 0).toFixed(2)}%`] : []), rupees(p.base), p.gst ? rupees(p.gst) : 'No GST', `<b>${rupees(p.amount)}</b>`, fmtDate(p.due) || '–', payText(p), ...invOf(rows, p)]),
          ['<b>Total</b>', ...(share ? [`<b>${+T('pct').toFixed(2)}%</b>`] : []), `<b>${rupees(T('base'))}</b>`, `<b>${rupees(T('gst'))}</b>`, `<b>${rupees(T('amount'))}</b>`, '', '', ...invOf(rows, {}).map(() => '')]],
        share ? [1, 2, 3, 4] : [1, 2, 3]) + `<p class="total"><span>Paid ${rupees(paidAmt)} · Balance</span><b>${rupees(T('amount') - paidAmt)}</b></p>`;
    };
    const has = wants(opts);
    const dates = (a, b) => (a || b ? `${fmtDate(a) || '–'} → ${fmtDate(b) || (a ? 'ongoing' : '–')}` : '–');

    const body = projects.map((pr, k) => {
      const m = summary(pr), P = m.P, X = window.portalParts(pr);
      const has = k => wants(opts)(k) && ({ timeline: X.timeline, boq: X.boq, updates: X.site }[k] ?? true) && !(k === 'boq' && opts.noBoq && opts.noBoq(pr)); // BOQ downloads can be off for one project
      // the BOQ part: only the items picked for this download, with totals of those items
      const bg = pickedGroups(pr, m, opts), all = m.groups.reduce((s, g) => s + g.items.length, 0), nPicked = bg.reduce((s, g) => s + g.items.length, 0);
      const part = nPicked < all, bSum = bg.reduce((s, g) => s + g.amount, 0), bGst = bSum * m.gstPct / 100;
      // only a design fee: no contract amounts to show
      const feeOnly = !m.payTotal && m.design.length > 0, sumOf = k => m.design.reduce((s, p) => s + p[k], 0);
      // opts.approval: this is a BOQ the client approved (a frozen copy), so it shows the approval and no site progress
      const ap = opts.approval, dn = ap || !X.progress ? () => [] : x => [x];
      return `
      <section class="proj"${k ? ' style="break-before:page"' : ''}>
        <p class="eyebrow">${esc(TYPES[P.type] || 'Project')}</p>
        <h1>${esc(m.title)}</h1>
        <p class="meta">${esc([P.location, P.client && `Client: ${P.client}`, P.architect && `Project lead: ${P.architect}`, P.updated && `Last updated ${fmtDate(P.updated)}`].filter(Boolean).join(' · '))}</p>
        ${ap ? `<p class="stamp"><b>Approved by the client · version ${esc(ap.version)}</b>${esc(when(ap.approved_at))} · ${esc(ap.signed_name)} (login ${esc(ap.client_username)})</p>` : `<div class="kpis">
          ${X.progress ? `<div><span>Progress</span><b>${Math.round(m.overall)}%</b></div>` : ''}
          ${X.timeline || P.handover || P.handoverNow || P.handedOver ? `<div><span>${P.handedOver ? 'Handed over' : P.handoverNow && P.handoverNow !== P.handover ? 'Handover (revised)' : 'Handover'}</span><b>${fmtDate(P.handedOver || P.handoverNow || P.handover) || 'To be confirmed'}</b></div>` : ''}
          ${feeOnly ? `<div><span>Design fee${m.feeGstPct ? ' with GST' : ''}</span><b>${rupees(sumOf('amount'))}</b></div>
          <div><span>Paid so far</span><b>${rupees(sumOf('got'))}</b></div>` : `<div><span>Contract value${m.gstPct ? ' with GST' : ''}</span><b>${rupees(m.payTotal)}</b></div>
          <div><span>Paid so far</span><b>${rupees(m.paid)}</b></div>`}
          <div><span>Due now</span><b>${rupees(m.due)}</b></div>
        </div>`}

        ${has('timeline') ? `<h2>Timeline</h2>
        ${table(['Stage', 'Planned', 'Actual', '% done', 'Status'], m.stages.map(s => [`<b>${esc(s.name)}</b>`, dates(s.ps, s.pe), dates(s.as, s.ae), `${s.progress}%`, esc(s.status)]), [3])}` : ''}

        ${!has('boq') ? '' : `<h2>Bill of quantities</h2>${part && nPicked ? `<p class="meta">Selected items only: ${nPicked} of ${all}.</p>` : ''}`}
        ${!has('boq') ? '' : bg.length ? bg.map(g => `
          <h3>${esc(g.group || 'Items')} <span>${rupees(g.amount)}${ap || !X.progress ? '' : ` · ${Math.round(g.done)}% done`}</span></h3>
          ${table(['Item', 'Qty', 'Unit', 'Rate', 'Amount', ...dn('Done')], g.items.flatMap((i, n) => [
            ...boqHeads(g.items, n).map(h => [`${'&nbsp;&nbsp;&nbsp;'.repeat(h.depth)}<b><i>${esc(h.name)}</i></b>`, '', '', '', `<b><i>${rupees(h.amount)}</i></b>`, ...dn('')]),
            ['&nbsp;&nbsp;&nbsp;'.repeat(i.trail.length) + esc(i.name), i.qty.toLocaleString('en-IN'), esc(i.unit), rupees(i.rate), `<b>${rupees(i.amount)}</b>`, ...dn(`${i.done}%`)]]), [1, 3, 4, 5])}`).join('') +
          `<p class="total"><span>${part ? 'Total of selected items' : 'Total contract value'}</span><b>${rupees(bSum)}</b></p>` +
          (m.gstPct ? `<p class="total"><span>GST ${m.gstPct}%</span><b>${rupees(bGst)}</b></p><p class="total"><span>${part ? 'Selected items including GST' : 'Total including GST'}</span><b>${rupees(bSum + bGst)}</b></p>` : '') : (m.srcGroups ? '' : `<p class="none">${all ? 'No items selected.' : 'Not added yet.'}</p>`)}
        ${has('boq') && m.srcGroups ? (S => `<h3>${m.groups.length ? 'Tentative revision, not sent yet' : 'Tentative BOQ'}</h3><p class="meta">The studio’s estimate, not yet sent for the client’s approval. The payment schedule is worked out from it for now.</p>
          ${table(['Item', 'Qty', 'Unit', 'Rate', 'Amount'], m.srcGroups.flatMap(g => [[`<b>${esc(g.group || 'Items')}</b>`, '', '', '', `<b>${rupees(g.amount)}</b>`],
            ...g.items.flatMap((i, n) => [...boqHeads(g.items, n).map(h => [`${'&nbsp;&nbsp;&nbsp;'.repeat(h.depth + 1)}<b><i>${esc(h.name)}</i></b>`, '', '', '', `<i>${rupees(h.amount)}</i>`]),
              ['&nbsp;&nbsp;&nbsp;'.repeat(i.trail.length + 1) + esc(i.name), i.qty.toLocaleString('en-IN'), esc(i.unit), rupees(i.rate), rupees(i.amount)]])]), [1, 3, 4])}
          <p class="total"><span>Tentative contract value</span><b>${rupees(S)}</b></p>${m.gstPct ? `<p class="total"><span>Including ${m.gstPct}% GST</span><b>${rupees(S * (1 + m.gstPct / 100))}</b></p>` : ''}`)(m.srcGroups.reduce((s, g) => s + g.amount, 0)) : ''}

        ${has('payments') && !feeOnly ? `<h2>Payments${m.payState.state === 'tentative' ? ' (tentative)' : ''}</h2>
        ${m.pays.length && m.payState.state === 'tentative' ? '<p class="meta">Tentative schedule, worked out from the studio’s BOQ estimate. It becomes final once the client approves the BOQ.</p>' : ''}
        ${m.pays.length && m.payState.state === 'final' ? `<p class="meta">Final schedule, as per the BOQ the client approved on ${esc(when(m.payState.at))} (version ${esc(m.payState.version)}).</p>` : ''}
        ${table(['Milestone', 'Share', 'Amount', m.gstPct ? `GST ${m.gstPct}%` : 'GST', 'Total', 'Due date', 'Status', ...invCol(m.pays)], [...m.pays.map(p => [`<b>${esc(p.milestone)}</b>`, `${+(+p.pct || 0).toFixed(2)}%`, rupees(p.base), p.noGst ? 'No GST' : rupees(p.gst), `<b>${rupees(p.amount)}</b>`, fmtDate(p.due) || '–', payText(p), ...invOf(m.pays, p)]),
          ...(m.pays.length ? [(T => ['<b>Total</b>', `<b>${+T('pct').toFixed(2)}%</b>`, `<b>${rupees(T('base'))}</b>`, `<b>${rupees(T('gst'))}</b>`, `<b>${rupees(T('amount'))}</b>`, '', '', ...invOf(m.pays, {}).map(() => '')])(k => m.pays.reduce((s, p) => s + (+p[k] || 0), 0))] : [])], [1, 2, 3, 4])}
        ${m.pays.length ? `<p class="total"><span>Paid ${rupees(m.paid)} · Balance</span><b>${rupees(m.payTotal - m.paid)}</b></p>` : ''}` : ''}
        ${has('design') && m.design.length ? `<h2>Design fee</h2><p class="meta">${rupees(m.fee)}${m.feeGstPct ? ` plus ${m.feeGstPct}% GST` : ''}, paid in stages.</p>${subPays(m.design, 'Stage', m.feeGstPct ? `GST ${m.feeGstPct}%` : 'GST', true)}` : ''}
        ${has('vendors') && m.vendors.length ? `<h2>Payments to vendors</h2>${subPays(m.vendors, 'Vendor', 'GST', false)}` : ''}

        ${has('drawings') ? `<h2>${m.drawings.some(d => d.is3d) ? 'Drawings and 3D views' : 'Drawings'}</h2>
        ${table(['Drawing', 'Category', 'Revision', 'Date', 'File'], m.drawings.map(d => [`<b>${esc(d.name)}</b>`, esc(d.cat), esc(d.rev), fmtDate(d.date), esc([d.fname, size(d.size)].filter(Boolean).join(' · '))]))}` : ''}

        ${!has('updates') ? '' : `<h2>Site updates</h2>`}
        ${!has('updates') ? '' : m.updates.length ? m.updates.map(u => `
          <div class="up">
            <p class="up-head"><b>${fmtDate(u.date)}</b>${u.stage ? ` · ${esc(u.stage)}` : ''}</p>
            <p>${esc(u.note)}</p>
            ${has('photos') && (u.photos || []).length ? `<div class="photos">${u.photos.map(src => `<img src="${esc(photo(src))}" alt="">`).join('')}</div>` : ''}
          </div>`).join('') : '<p class="none">No site updates yet.</p>'}
      </section>`;
    }).join('');

    const docTitle = `${baseName(projects)} - ${(opts.label || 'project report').toLowerCase()} - ${stamp()}`;
    printPage(w, docTitle, `<b>${esc(opts.label || 'Project report')}</b>${esc([opts.client, `${projects.length} project${projects.length === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}<br>Prepared ${fmtDate(stamp())}`, body,
      opts.approval ? `This is the BOQ exactly as the client approved it on ${esc(when(opts.approval.approved_at))}, kept unchanged in the client portal.` : `Figures are as recorded in the client portal on ${fmtDate(stamp())}.`);
    return true;
  }

  /* ---------- Excel ---------- */
  async function excel(projects, opts = {}) {
    const has = wants(opts);
    const SHEET_PART = { Timeline: 'timeline', BOQ: 'boq', Payments: 'payments', 'Design fee': 'design', Vendors: 'vendors', 'Site updates': 'updates', Drawings: 'drawings' };
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    const X = window.XLSX;
    const D = s => (s ? day(s) : null);
    const recs = p => p.rows.map(r => `${r.date ? `${fmtDate(r.date)}: ` : ''}${Math.round(r.amt)}, balance ${Math.round(r.left)}`).join('; ');
    const inv = p => [p.bill && `No. ${p.bill.no}`, p.inv && p.inv.file && (p.inv.fname || 'Attached')].filter(Boolean).join(', ');
    const ms = projects.map(summary);
    const sheets = {
      Summary: [['Project', 'Type', 'Location', 'Client', 'Project lead', 'Handover', 'Last updated', 'Progress %', 'Contract value (₹)', 'GST %', 'Total with GST (₹)', 'Paid (₹)', 'Balance (₹)', 'Due now (₹)'],
        ...ms.map(m => [m.title, TYPES[m.P.type] || '', m.P.location || '', m.P.client || '', m.P.architect || '', D(m.P.handedOver || m.P.handoverNow || m.P.handover), D(m.P.updated), Math.round(m.overall), Math.round(m.payBase), m.gstPct, Math.round(m.payTotal), Math.round(m.paid), Math.round(m.payTotal - m.paid), Math.round(m.due)])],
      Timeline: [['Project', 'Stage', 'Planned start', 'Planned finish', 'Actual start', 'Actual finish', '% done', 'Status'],
        ...ms.flatMap(m => m.stages.map(s => [m.title, s.name, D(s.ps), D(s.pe), D(s.as), D(s.ae), s.progress, s.status]))],
      BOQ: [['Project', 'Group', 'Sub-group', 'Item', 'Qty', 'Unit', 'Rate (₹)', 'Amount (₹)', '% done'],
        ...ms.flatMap((m, k) => pickedGroups(projects[k], m, opts).flatMap(g => g.items.map(i => [m.title, g.group, i.sub || '', i.name, i.qty, i.unit, i.rate, i.amount, i.done])))],
      Payments: [['Project', 'Milestone', 'Share %', 'Amount before GST (₹)', 'GST (₹)', 'Total (₹)', 'Received (₹)', 'Balance (₹)', 'Due date', 'Received on', 'Status', 'Part payments', 'Invoice', 'Schedule'],
        ...ms.flatMap(m => m.pays.map(p => [m.title, p.milestone, +(+p.pct || 0).toFixed(2), Math.round(p.base), Math.round(p.gst), Math.round(p.amount), Math.round(p.got), Math.round(p.left), D(p.due), D(p.paid), p.status, recs(p), inv(p), { tentative: 'Tentative', final: 'Final' }[m.payState.state] || '']))],
      'Design fee': [['Project', 'Stage', 'Share %', 'Amount before GST (₹)', 'GST (₹)', 'Total (₹)', 'Received (₹)', 'Balance (₹)', 'Due date', 'Received on', 'Status', 'Part payments', 'Invoice'],
        ...ms.flatMap(m => m.design.map(p => [m.title, p.milestone, +(+p.pct || 0).toFixed(2), Math.round(p.base), Math.round(p.gst), Math.round(p.amount), Math.round(p.got), Math.round(p.left), D(p.due), D(p.paid), p.status, recs(p), inv(p)]))],
      Vendors: [['Project', 'Vendor', 'Work', 'Amount before GST (₹)', 'GST %', 'GST (₹)', 'Total (₹)', 'Due date', 'Paid on', 'Status', 'Invoice'],
        ...ms.flatMap(m => m.vendors.map(v => [m.title, v.vendor || '', v.work || '', Math.round(v.base), v.gstPct, Math.round(v.gst), Math.round(v.amount), D(v.due), D(v.paid), v.status, inv(v)]))],
      'Site updates': [['Project', 'Date', 'Stage', 'What happened', 'Photos'],
        ...ms.flatMap(m => m.updates.map(u => [m.title, D(u.date), u.stage || 'General', u.note, (u.photos || []).length]))],
      Drawings: [['Project', 'Drawing', 'Category', 'Revision', 'Date', 'File name', 'Size'],
        ...ms.flatMap(m => m.drawings.map(d => [m.title, d.name, d.cat || '', d.rev || '', D(d.date), d.fname || '', size(d.size)]))]
    };
    const money = { Summary: [8, 9, 10, 11], BOQ: [5, 6], Payments: [3] };
    const wb = X.utils.book_new();
    // a sheet for a part none of these projects has is left out
    const PART = { Timeline: 'timeline', BOQ: 'boq', Vendors: 'vendors', 'Site updates': 'site' }, inUse = n => !PART[n] || projects.some(p => window.portalParts(p)[PART[n]]);
    Object.entries(sheets).filter(([name]) => (!SHEET_PART[name] || has(SHEET_PART[name])) && inUse(name)).forEach(([name, rows]) => {
      const ws = X.utils.aoa_to_sheet(rows, { cellDates: true, dateNF: 'dd-mmm-yyyy' });
      ws['!cols'] = rows[0].map((h, c) => ({ wch: Math.min(60, Math.max(10, ...rows.map(r => String(r[c] instanceof Date ? '00-Mmm-0000' : r[c] ?? '').length + 2))) }));
      (money[name] || []).forEach(c => { for (let r = 1; r < rows.length; r++) { const cell = ws[X.utils.encode_cell({ r, c })]; if (cell) cell.z = '#,##0'; } });
      X.utils.book_append_sheet(wb, ws, name);
    });
    X.writeFile(wb, `${baseName(projects)} - ${opts.label || 'project details'} - ${stamp()}.xlsx`);
  }

  /* ---------- All drawings as one ZIP ---------- */
  // getBlob(drawing) downloads one file; onProgress(done, total) for a progress message
  async function drawingsZip(projects, getBlob, onProgress) {
    const list = projects.flatMap(pr => (pr.drawings || []).filter(d => d.file).map(d => ({ pr, d })));
    if (!list.length) return 0;
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
    const zip = new window.JSZip(), used = new Set();
    let n = 0;
    for (const { pr, d } of list) {
      const folder = projects.length > 1 ? `${fileSafe(summary(pr).title)}/` : '';
      const sub = `${d.is3d ? '3D views/' : ''}${d.cat ? `${fileSafe(d.cat)}/` : ''}`;
      let name = `${folder}${sub}${fileSafe(d.fname || d.name)}`;
      for (let k = 2; used.has(name.toLowerCase()); k++) name = name.replace(/( \(\d+\))?(\.[^./]*)?$/, ` (${k})$2`);
      used.add(name.toLowerCase());
      zip.file(name, await getBlob(d));
      if (onProgress) onProgress(++n, list.length);
    }
    saveBlob(await zip.generateAsync({ type: 'blob' }), `${baseName(projects)} - drawings - ${stamp()}.zip`);
    return list.length;
  }

  // the spreadsheet tool, for reading an uploaded Excel file (the staff page's BOQ upload)
  const xlsx = () => loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js').then(() => window.XLSX);

  window.UASReport = { pdf, invoice, billSums, STATES, workOrder, orderSums, lineAmt, excel, drawingsZip, size, xlsx };
})();

/* Reads the rooms out of an AutoCAD drawing saved as DXF, for the staff page's Rooms tab. Runs in the browser; the
   drawing is not uploaded. readCadRooms(text) -> [{ name, l, w, area, peri, count }], sizes in feet.
   A room is a label with a size, as the studio writes them: BEDROOM / 4267X3657 / 14'X12' (mm is used when both are there).
   If a closed polyline on a layer with "room" in its name goes round exactly one label, its true area and perimeter
   are used (area, peri), so L-shaped rooms come out right. Labels on furniture layers are not rooms. */
(() => {
  const MM = 304.8;
  const PER_FT = { 1: 12, 2: 1, 4: MM, 5: 30.48, 6: 0.3048 }; // $INSUNITS -> drawing units in a foot; not set = mm
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const plain = s => s.replace(/\\U\+([0-9A-F]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\P|\^J|\^M|\\~/g, ' ').replace(/\\[fFHCcTQWApS][^;\\]*;/g, '').replace(/\\[LlOoKkNX]/g, '').replace(/[{}]/g, '')
    .replace(/%%[uo]/gi, '').replace(/\s+/g, ' ').trim();
  // BEDROOM -> Bedroom; a word with no vowels is taken as initials and stays as it is (MD CABIN -> MD Cabin)
  const titled = s => s.replace(/[a-z][a-z'’]*/gi, w => (/[aeiouy]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w));

  function readDxf(text) { // model space texts and closed polylines
    const raw = text.split(/\r\n|\r|\n/), texts = [], polys = [];
    let units = 0, section = '', e = null;
    const end = () => {
      if (e && !e.paper) {
        if (e.type === 'LWPOLYLINE') {
          const p = e.pts, n = p.length, shut = n > 2 && (e.flag & 1 || Math.hypot(p[0].x - p[n - 1].x, p[0].y - p[n - 1].y) < 1e-3);
          if (shut) polys.push(e);
        } else texts.push({ layer: e.layer, x: e.x, y: e.y, text: plain(e.more + e.text) });
      }
      e = null;
    };
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const c = +raw[i], v = raw[i + 1];
      if (c === 0) {
        end();
        const t = v.trim();
        if (t === 'SECTION') section = (raw[i + 3] || '').trim();
        else if (t === 'ENDSEC') section = '';
        else if (section === 'ENTITIES' && (t === 'TEXT' || t === 'MTEXT' || t === 'LWPOLYLINE')) e = { type: t, layer: '', text: '', more: '', pts: [], flag: 0, x: 0, y: 0 };
      } else if (section === 'HEADER' && c === 9 && v.trim() === '$INSUNITS') units = +raw[i + 3];
      else if (e) {
        if (c === 8) e.layer = v.trim();
        else if (c === 67) e.paper = +v === 1;
        else if (e.type === 'LWPOLYLINE') {
          if (c === 10) e.pts.push({ x: +v, y: 0, b: 0 });
          else if (c === 20) e.pts[e.pts.length - 1].y = +v;
          else if (c === 42 && e.pts.length) e.pts[e.pts.length - 1].b = +v;
          else if (c === 70) e.flag = +v;
        } else if (c === 10) e.x = +v;
        else if (c === 20) e.y = +v;
        else if (c === 1) e.text = v;
        else if (c === 3 && e.type === 'MTEXT') e.more += v; // long text comes in pieces
      }
    }
    end();
    return { texts, polys, perFt: PER_FT[units] || MM };
  }

  function measure(p) { // area and perimeter, curved sides (bulges) included
    let area = 0, peri = 0;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], d = Math.hypot(b.x - a.x, b.y - a.y);
      area += (a.x * b.y - b.x * a.y) / 2;
      if (a.b && d) { const t = 4 * Math.atan(a.b), r = d / 2 / Math.sin(t / 2); area += r * r * (t - Math.sin(t)) / 2; peri += Math.abs(r * t); }
      else peri += d;
    });
    return { area: Math.abs(area), peri };
  }
  const inside = (p, x, y) => {
    let hit = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) hit = !hit;
    return hit;
  };

  const FT = `(\\d+)\\s*'\\s*-?\\s*(?:(\\d+(?:\\.\\d+)?)\\s*(?:"|''))?`;
  const inFt = new RegExp(`${FT}\\s*[x×]\\s*${FT}`, 'i');
  function label(t) { // "BEDROOM 4267X3657 14'X12'" -> { name, l, w }
    const s = t.text.replace(/[’′]/g, "'").replace(/[”″]/g, '"');
    const mm = s.match(/(\d{3,5})\s*(?:mm)?\s*[x×]\s*(\d{3,5})(?!\d)/i), ft = mm ? null : s.match(inFt), m = mm || ft;
    const name = (m ? s.slice(0, m.index) : s).replace(/[\s:,(-]+$/, '').trim();
    if (!/[a-z]{2}/i.test(name) || name.length > 40) return null;
    return { name: titled(name), x: t.x, y: t.y, l: mm ? mm[1] / MM : ft ? +ft[1] + (+ft[2] || 0) / 12 : 0, w: mm ? mm[2] / MM : ft ? +ft[3] + (+ft[4] || 0) / 12 : 0 };
  }

  window.readCadRooms = text => {
    if (/^AC10\d\d/.test(text)) throw new Error('This is a DWG file. In AutoCAD choose Save As, pick “DXF” as the file type, and upload that file.');
    if (/^AutoCAD Binary DXF/.test(text)) throw new Error('This is a binary DXF. In AutoCAD choose Save As, pick “DXF” as the file type, and upload that file.');
    if (!/^\s*(0|999)\s*[\r\n]/.test(text)) throw new Error('This isn\'t a DXF file. In AutoCAD choose Save As and pick “DXF” as the file type.');
    const { texts, polys, perFt } = readDxf(text);
    const labels = texts.filter(t => !/furniture/i.test(t.layer)).map(label).filter(Boolean);
    polys.filter(p => /room/i.test(p.layer)).forEach(p => {
      const on = labels.filter(t => inside(p.pts, t.x, t.y)), sized = on.filter(t => t.l), one = sized.length ? sized : on;
      if (one.length !== 1) return;
      const m = measure(p.pts);
      one[0].area = m.area / perFt / perFt; one[0].peri = m.peri / perFt;
    });
    // a plan is often repeated in one file (furniture, ceiling, electrical…): the same name and size is one room,
    // and "Bedroom" is the same room as "Bedroom 03" of that size
    const out = new Map(), base = n => n.replace(/[\s-]*\d+$/, '').toLowerCase(), near = (a, b) => Math.abs(a - b) < 0.02;
    labels.filter(t => t.area || (t.l && t.w)).sort((a, b) => /\d$/.test(b.name) - /\d$/.test(a.name)).forEach(t => {
      const old = [...out.values()].find(o => near(o.l, t.l) && near(o.w, t.w) && (t.l || near(o.area, t.area))
        && (o.name.toLowerCase() === t.name.toLowerCase() || (!/\d$/.test(t.name) && base(o.name) === base(t.name))));
      if (old) { old.count++; if (t.area && !old.area) { old.area = t.area; old.peri = t.peri; } }
      else out.set(t, { name: t.name, l: t.l, w: t.w, area: t.area || 0, peri: t.peri || 0, count: 1 });
    });
    return [...out.values()].map(o => ({ ...o, l: round2(o.l), w: round2(o.w), area: round2(o.area), peri: round2(o.peri) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  };
})();

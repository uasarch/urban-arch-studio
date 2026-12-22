/* Makes the PDF of one vendor's snags, for the site page (site.html), as a file that a phone can share on WhatsApp.
   Each page is drawn as a picture, so any language prints correctly and no other library is needed. Nothing is uploaded.
   window.snagPdf({ project, place, who, date, name, snags: [{ no, title, room, due, late, photos: [address] }] })
   gives { file, missing }: missing = how many photos could not be loaded */
(() => {
  const W = 595.28, H = 841.89, M = 40, END = H - 58, WIDE = W - 2 * M, S = 200 / 72; // A4 in points, drawn at 200 dots per inch
  const HEAD = 'Epilogue, sans-serif', BODY = 'Roboto, sans-serif', INK = '#111', GREY = '#666', LINE = '#ddd', RED = '#b3261e';
  const LOGO = 'assets/uploads/2023/05/Untitled-design-2026-03-09T163347.533.png';
  const getBlob = async src => { const r = await fetch(src); if (!r.ok) throw new Error(`photo ${r.status}`); return r.blob(); };

  function wrap(c, text, width) {
    const out = [];
    for (const para of String(text).split(/\n+/)) {
      let line = '';
      for (let word of para.split(/\s+/).filter(Boolean)) {
        if (line && c.measureText(`${line} ${word}`).width > width) { out.push(line); line = ''; }
        while (c.measureText(word).width > width) { // one very long word
          let n = word.length - 1;
          while (n > 1 && c.measureText(word.slice(0, n)).width > width) n--;
          out.push(word.slice(0, n)); word = word.slice(n);
        }
        line = line ? `${line} ${word}` : word;
      }
      if (line) out.push(line);
    }
    return out;
  }

  // a PDF with one full-page JPEG on each page
  function pack(jpegs, w, h) {
    const enc = new TextEncoder(), parts = [], at = [];
    let size = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
    const obj = (n, body) => { at[n] = size; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    put('%PDF-1.4\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
    jpegs.forEach((j, i) => {
      const n = 3 + i * 3, draw = `q ${W} 0 0 ${H} 0 0 cm /P Do Q`;
      obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
      obj(n + 1, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
      obj(n + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`); put(j); put('\nendstream'); });
    });
    const start = size, n = 3 + jpegs.length * 3;
    put(`xref\n0 ${n}\n0000000000 65535 f \n${at.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
    return parts;
  }

  window.snagPdf = async ({ project, place, who, date, name, snags }) => {
    await Promise.all([`600 20px ${HEAD}`, `500 12px ${BODY}`, `400 10px ${BODY}`].map(f => document.fonts.load(f).catch(() => {})));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
    const c = canvas.getContext('2d');
    c.scale(S, S); c.textBaseline = 'alphabetic';
    const logo = await getBlob(LOGO).then(createImageBitmap).catch(() => null);
    let missing = 0;
    // only each photo's size is read here; it is opened again when its page is drawn, as a phone can't hold them all open
    const pics = await Promise.all(snags.map(s => Promise.all(s.photos.map(async src => {
      try { const blob = await getBlob(src), b = await createImageBitmap(blob), k = b.width / b.height; b.close(); return { blob, k }; }
      catch (x) { console.warn(x); missing++; return null; }
    }))));

    // first decide what goes where: a page is a list of things to draw
    const pages = [[]];
    let y = M;
    const add = fn => pages.at(-1).push(fn);
    const room = need => { if (y + need > END) { pages.push([]); y = M + 8; } };
    const text = (t, x, font, color, up, align) => { const at = y + up; add(() => { c.font = font; c.fillStyle = color; c.textAlign = align || 'left'; c.fillText(t, x, at); }); };
    const rule = color => { const at = y; add(() => { c.fillStyle = color; c.fillRect(M, at, WIDE, .75); }); };
    const lines = (t, font, width) => { c.font = font; return wrap(c, t, width); };

    if (logo) { const w = 150, h = w * logo.height / logo.width; add(() => c.drawImage(logo, M - 8, M - 4, w, h)); }
    else text('Urban Arch Studio', M, `600 13px ${HEAD}`, INK, 10);
    text(date, W - M, `400 9.5px ${BODY}`, GREY, 9, 'right');
    y += 44;
    for (const l of lines(`Snag list: ${who}`, `600 21px ${HEAD}`, WIDE)) { text(l, M, `600 21px ${HEAD}`, INK, 14); y += 27; }
    for (const l of lines([project, place].filter(Boolean).join(', '), `400 11px ${BODY}`, WIDE)) { text(l, M, `400 11px ${BODY}`, GREY, 8); y += 16; }
    const lead = `${snags.length} item${snags.length === 1 ? '' : 's'} to fix. Please send a photo on WhatsApp when each one is done.`;
    y += 2; for (const l of lines(lead, `400 11px ${BODY}`, WIDE)) { text(l, M, `400 11px ${BODY}`, INK, 8); y += 16; }
    y += 10;

    snags.forEach((s, i) => {
      const X = M + 30, title = lines(s.title, `500 12.5px ${BODY}`, W - M - X), good = pics[i].filter(Boolean), tall = good.length === 1 ? 200 : 150;
      const rows = []; // photos side by side, whole, at one height
      let x = Infinity;
      good.forEach(p => {
        const k = Math.min(1, WIDE - 30 < tall * p.k ? (WIDE - 30) / (tall * p.k) : 1), w = tall * p.k * k, h = tall * k;
        if (x + w > W - M + .5) { rows.push([]); x = X; }
        rows.at(-1).push({ p, x, w, h }); x += w + 8;
      });
      const block = 14 + title.length * 17 + 18;
      room(Math.min(block + (rows.length ? tall + 12 : 0), END - M - 10)); // the words stay with the first photos
      rule(LINE); y += 14;
      text(`${s.no}.`, M, `500 12.5px ${BODY}`, INK, 10);
      title.forEach(l => { room(17); text(l, X, `500 12.5px ${BODY}`, INK, 10); y += 17; });
      const due = s.due ? `${s.late ? 'Late, was due' : 'Fix by'} ${s.due}` : '', where = lines(s.room || '', `400 10px ${BODY}`, 300)[0] || '';
      if (where) text(where, X, `400 10px ${BODY}`, GREY, 8);
      if (due) { c.font = `400 10px ${BODY}`; text(due, where ? X + c.measureText(where).width + 14 : X, `500 10px ${BODY}`, s.late ? RED : INK, 8); }
      y += where || due ? 18 : 4;
      rows.forEach(r => {
        room(tall + 8);
        r.forEach(q => { const at = y; add(async () => { const b = await createImageBitmap(q.p.blob); c.drawImage(b, q.x, at, q.w, q.h); b.close(); }); });
        y += Math.max(...r.map(q => q.h)) + 8;
      });
      y += 6;
    });

    const jpegs = [];
    for (let i = 0; i < pages.length; i++) {
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      for (const fn of pages[i]) await fn();
      c.fillStyle = LINE; c.fillRect(M, H - 44, WIDE, .75);
      c.font = `400 8.5px ${BODY}`; c.fillStyle = GREY; c.textAlign = 'left'; c.fillText('Urban Arch Studio  ·  +91 98698 25589  ·  utkarsh@urbanarchstudio.in', M, H - 30);
      c.textAlign = 'right'; c.fillText(`Page ${i + 1} of ${pages.length}`, W - M, H - 30);
      const blob = await new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error('The page could not be drawn.'))), 'image/jpeg', .84));
      jpegs.push(new Uint8Array(await blob.arrayBuffer()));
    }
    const file = new File(pack(jpegs, canvas.width, canvas.height), name, { type: 'application/pdf' });
    canvas.width = canvas.height = 0; // gives the memory back at once on an iPhone
    return { file, missing };
  };
})();

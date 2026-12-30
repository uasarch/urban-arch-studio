// SAMPLE DATA for the client portal prototype. Made up - not a real client or project.
// In the live portal this comes from the private database, and a client only ever receives their own project.
// The admin page (admin.html) edits a copy of this saved in the browser; see portalData() below.
// Client logins are kept apart from projects, so one client can see several projects with one login:
// each project names the login it belongs to (login.username).
// The dates are written as if today were AS_IF: code below the sample moves them all by the same number of days, so the
// demo always looks like a project in progress, with 30% of the days from siteStart to handover gone in the 3BHK and 10% in the garden. Keep it clean when editing: anything unpaid is due after AS_IF, stages
// start and finish on time, and notes don't name a month.
window.PORTAL_SAMPLE = {
  admin: { username: "admin", password: "admin123" },
  clients: [
    { username: "demo", password: "demo123", name: "Sample Client" }
  ],
  projects: [
    {
      id: "sample-3bhk-lalpur",
      sample: true,
      login: { username: "demo" },
      project: {
        title: "3BHK Residence Interiors",
        type: "interior",
        location: "Lalpur, Ranchi",
        client: "Sample Client",
        architect: "Utkarsh Raipat",
        projectStart: "2026-07-01",
        siteStart: "2026-08-26",
        handover: "2027-06-22",
        updated: "2026-11-24"
      },
      // planned and actual dates per stage; progress is % of the stage done
      stages: [
        { name: "Design & approvals",       planned: ["2026-07-01", "2026-08-20"], actual: ["2026-07-01", "2026-08-18"], progress: 100 },
        { name: "Demolition & civil",       planned: ["2026-08-26", "2026-09-20"], actual: ["2026-08-26", "2026-09-18"], progress: 100 },
        { name: "Electrical & plumbing",    planned: ["2026-09-10", "2026-10-15"], actual: ["2026-09-10", "2026-10-14"], progress: 100 },
        { name: "False ceiling",            planned: ["2026-10-10", "2026-11-10"], actual: ["2026-10-10", "2026-11-10"], progress: 100 },
        { name: "Flooring & tiling",        planned: ["2026-11-01", "2026-12-05"], actual: ["2026-11-01", null],         progress: 60 },
        { name: "Carpentry & furniture",    planned: ["2026-11-20", "2027-03-31"], actual: ["2026-11-20", null],         progress: 10 },
        { name: "Painting & polish",        planned: ["2027-03-15", "2027-05-20"], actual: [null, null],                 progress: 0 },
        { name: "Lights, fixtures & handover", planned: ["2027-05-10", "2027-06-22"], actual: [null, null],             progress: 0 }
      ],
      // Bill of quantities: [item, qty, unit, rate (Rs), % executed]
      boq: [
        { group: "Civil works", items: [
          ["Demolition & debris removal", 1, "LS", 45000, 100],
          ["Brickwork, 115 mm walls", 380, "sq ft", 210, 100],
          ["Wall plastering", 1250, "sq ft", 65, 100],
          ["Waterproofing, toilets & balcony", 420, "sq ft", 95, 100]
        ]},
        { group: "Electrical", items: [
          ["Concealed wiring points", 86, "points", 1450, 100],
          ["Distribution board & MCB upgrade", 1, "LS", 38000, 100],
          ["Light fixtures, supply & fixing", 64, "nos", 1850, 0]
        ]},
        { group: "Plumbing & sanitary", items: [
          ["CPVC / UPVC water & drain lines", 1, "LS", 72000, 100],
          ["Sanitaryware & CP fittings", 3, "sets", 58000, 0]
        ]},
        { group: "False ceiling", items: [
          ["Gypsum false ceiling", 1180, "sq ft", 115, 100],
          ["Cove & profile light provisions", 210, "rft", 160, 100]
        ]},
        { group: "Flooring & tiling", items: [
          ["Vitrified tiles 1200 x 600, supply & laying", 1150, "sq ft", 185, 70],
          ["Toilet wall & floor tiles", 640, "sq ft", 145, 50],
          ["Granite kitchen platform", 42, "rft", 1250, 0]
        ]},
        { group: "Carpentry & furniture", items: [
          ["Modular kitchen", 1, "LS", 385000, 15],
          ["Wardrobes, laminate finish", 210, "sq ft", 1650, 10],
          ["TV unit & living storage", 1, "LS", 145000, 0],
          ["Beds with storage", 3, "nos", 62000, 0],
          ["Main & room doors", 6, "nos", 28500, 0]
        ]},
        { group: "Painting & polish", items: [
          ["Wall putty & emulsion paint", 3400, "sq ft", 38, 0],
          ["PU polish on woodwork", 520, "sq ft", 210, 0]
        ]},
        { group: "Handover", items: [
          ["Deep cleaning & snag fixing", 1, "LS", 18000, 0]
        ]}
      ],
      // payment schedule as % of the contract value; paid = date paid
      payments: [
        { milestone: "Booking advance",            pct: 10, due: "2026-07-01", paid: "2026-07-01" },
        { milestone: "Design sign-off",            pct: 10, due: "2026-08-20", paid: "2026-08-20" },
        { milestone: "Civil works complete",       pct: 20, due: "2026-09-25", paid: "2026-09-25" },
        { milestone: "Electrical & plumbing complete", pct: 15, due: "2026-10-25", paid: "2026-10-24" },
        { milestone: "False ceiling complete",     pct: 10, due: "2026-11-20", paid: "2026-11-19" },
        { milestone: "Flooring complete",          pct: 10, due: "2026-12-10", paid: null },
        { milestone: "Carpentry complete",         pct: 15, due: "2027-04-05", paid: null },
        { milestone: "Handover",                   pct: 10, due: "2027-06-22", paid: null }
      ],
      updates: [
        { date: "2026-11-24", stage: "Carpentry & furniture",
          note: "Final measurements for the modular kitchen and wardrobes taken on site. Factory production has started; delivery expected in about six weeks.",
          photos: ["assets/uploads/2025/09/4-15.jpg"] },
        { date: "2026-11-20", stage: "Flooring & tiling",
          note: "Living and dining tiles laid, about 70% of the flooring done. Toilet wall tiling is under way in the master bathroom.",
          photos: ["assets/uploads/2025/09/2-26.jpg", "assets/uploads/2025/09/1-29.jpg"] },
        { date: "2026-11-10", stage: "False ceiling",
          note: "False ceiling finished and checked. Cove lighting channels are ready for fixtures.",
          photos: ["assets/uploads/2025/09/3-19.jpg"] },
        { date: "2026-10-14", stage: "Electrical & plumbing",
          note: "Plumbing pressure test passed. All wiring points tested; distribution board upgraded.",
          photos: ["assets/uploads/2025/09/5-9.jpg"] }
      ],
      // sample drawings have no file behind them
      drawings: [
        { name: "Kitchen elevations", cat: "Interior", rev: "R3", date: "2026-11-18", fname: "Kitchen elevations R3.dwg", size: 3400000 },
        { name: "False ceiling plan", cat: "Interior", rev: "R1", date: "2026-10-02", fname: "False ceiling plan R1.pdf", size: 980000 },
        { name: "Electrical layout", cat: "Electrical", rev: "R1", date: "2026-09-05", fname: "Electrical layout R1.pdf", size: 1240000 },
        { name: "Furniture layout", cat: "Interior", rev: "R2", date: "2026-08-12", fname: "Furniture layout R2.pdf", size: 1843200 }
      ]
    },
    {
      id: "sample-farmhouse-garden",
      sample: true,
      login: { username: "demo" },
      project: {
        title: "Farmhouse Garden",
        type: "landscape",
        location: "Kanke, Ranchi",
        client: "Sample Client",
        architect: "Utkarsh Raipat",
        projectStart: "2026-09-01",
        siteStart: "2026-11-12",
        handover: "2027-03-12",
        updated: "2026-11-22"
      },
      stages: [
        { name: "Site survey & concept",          planned: ["2026-09-01", "2026-09-25"], actual: ["2026-09-01", "2026-09-25"], progress: 100 },
        { name: "Design development",             planned: ["2026-09-26", "2026-11-08"], actual: ["2026-09-26", "2026-11-07"], progress: 100 },
        { name: "Earthwork & grading",            planned: ["2026-11-12", "2026-12-05"], actual: ["2026-11-12", null],         progress: 50 },
        { name: "Hardscape (paving, paths, walls)", planned: ["2026-12-06", "2027-01-15"], actual: [null, null],             progress: 0 },
        { name: "Irrigation & drainage",          planned: ["2027-01-05", "2027-01-28"], actual: [null, null],                 progress: 0 },
        { name: "Softscape (planting & lawn)",    planned: ["2027-01-29", "2027-02-28"], actual: [null, null],                 progress: 0 },
        { name: "Handover & maintenance",         planned: ["2027-03-01", "2027-03-12"], actual: [null, null],                 progress: 0 }
      ],
      boq: [
        { group: "Earthwork", items: [
          ["Site clearing & levelling", 1, "LS", 35000, 100],
          ["Garden soil & compost, supply & spreading", 60, "cu m", 1800, 40]
        ]},
        { group: "Hardscape", items: [
          ["Stone paving, driveway & paths", 2200, "sq ft", 160, 0],
          ["Boundary planter walls", 140, "rft", 950, 0]
        ]},
        { group: "Irrigation", items: [
          ["Drip & sprinkler system", 1, "LS", 85000, 0]
        ]},
        { group: "Softscape", items: [
          ["Lawn grass, supply & laying", 4500, "sq ft", 28, 0],
          ["Trees & shrubs, supply & planting", 180, "nos", 650, 0]
        ]}
      ],
      payments: [
        { milestone: "Booking advance",    pct: 15, due: "2026-09-01", paid: "2026-09-01" },
        { milestone: "Design sign-off",    pct: 15, due: "2026-11-10", paid: "2026-11-09" },
        { milestone: "Hardscape complete", pct: 35, due: "2027-01-18", paid: null },
        { milestone: "Planting complete",  pct: 25, due: "2027-03-02", paid: null },
        { milestone: "Handover",           pct: 10, due: "2027-03-12", paid: null }
      ],
      updates: [
        { date: "2026-11-22", stage: "Earthwork & grading",
          note: "Site cleared and levelled, and the first loads of garden soil spread over the lawn area. Paving stone samples ready for your approval on the next visit.",
          photos: ["project-photos/oak-elegance-landscape/01.jpg"] }
      ],
      drawings: [
        { name: "Landscape master plan", cat: "Landscape", rev: "R2", date: "2026-10-24", fname: "Landscape master plan R2.pdf", size: 2600000 },
        { name: "Irrigation layout", cat: "Plumbing & drainage", rev: "R1", date: "2026-11-05", fname: "Irrigation layout R1.pdf", size: 1100000 }
      ]
    }
  ]
};
// BOQ approvals: the 3BHK's version 1 was approved, then the BOQ was revised and waits for approval again; the garden's
// BOQ is approved as it is. Version 1 is today's BOQ with these differences (only items not started yet).
(() => {
  const [flat, garden] = window.PORTAL_SAMPLE.projects, copy = x => JSON.parse(JSON.stringify(x));
  const approve = (p, boq, at) => { p.approvals = [{ id: `${p.id}-v1`, project_id: p.id, version: 1, boq, gst: null, client_username: "demo", signed_name: "Sample Client", approved_at: at }]; };
  [flat, garden].forEach((p, k) => p.boq.forEach((g, gi) => g.items.forEach((i, n) => { i[5] = `s${k}-${gi}-${n}`; }))); // permanent item ids, so moved items still match
  const v1 = copy(flat.boq), group = n => v1.find(g => g.group === n), item = (g, n) => group(g).items.find(i => i[0] === n);
  item("Electrical", "Light fixtures, supply & fixing")[1] = 52;
  item("Carpentry & furniture", "Beds with storage")[3] = 56000;
  group("Carpentry & furniture").items = group("Carpentry & furniture").items.filter(i => i[0] !== "TV unit & living storage");
  group("Carpentry & furniture").items.push(["Study table & bookshelf", 1, "LS", 48000, 0, "s0-study"]);
  approve(flat, v1, "2026-08-08T11:30:00+05:30");
  approve(garden, copy(garden.boq), "2026-11-06T16:15:00+05:30");
})();
// a selection waiting for the client in the 3BHK
window.PORTAL_SAMPLE.projects[0].selections = [{ id: "s0-floor", round: 1, show: true, room: "Living room", item: "Flooring marble", note: "All three are available in the size we need.", by: "2026-12-04", on: "2026-11-22", opts: [
  { id: "a", name: "White marble, gold veins", note: "Polished", diff: 85000, photo: "assets/portal-sample/marble-gold.jpg" },
  { id: "b", name: "Beige travertine", note: "Honed, filled", diff: 0, photo: "assets/portal-sample/travertine.jpg" },
  { id: "c", name: "White marble, grey veins", note: "Polished", diff: 60000, photo: "assets/portal-sample/marble-grey.jpg" }] }];
// move every date in the sample so that AS_IF becomes today (see the note at the top)
(() => {
  const AS_IF = Date.UTC(2026, 10, 24), now = new Date();
  const by = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - AS_IF;
  const move = (m, y, mo, d) => new Date(Date.UTC(+y, mo - 1, +d) + by).toISOString().slice(0, 10);
  window.PORTAL_SAMPLE = JSON.parse(JSON.stringify(window.PORTAL_SAMPLE).replace(/\b(\d{4})-(\d{2})-(\d{2})(?!\d)/g, move));
})();
// Prototype storage: the admin page saves edits in this browser (localStorage); the portal reads them back.
window.PORTAL_KEY = "uas-portal-data-v1";
// Older saved data kept the username and password on each project; move them into "clients".
window.portalNormalize = d => {
  d.clients = d.clients || [];
  d.projects = d.projects || [];
  const has = u => d.clients.some(c => c.username.toLowerCase() === String(u).toLowerCase());
  d.projects.forEach(p => {
    p.login = p.login || { username: "" };
    if ("password" in p.login) {
      if (p.login.username && !has(p.login.username)) d.clients.push({ username: p.login.username, password: p.login.password, name: (p.project || {}).client || "" });
      p.login = { username: p.login.username };
    }
  });
  return d;
};
window.portalData = () => {
  try {
    const saved = localStorage.getItem(window.PORTAL_KEY);
    if (saved) return window.portalNormalize(JSON.parse(saved));
  } catch (e) { /* storage blocked or bad data: fall back to the sample */ }
  return window.portalNormalize(JSON.parse(JSON.stringify(window.PORTAL_SAMPLE)));
};
window.savePortalData = data => {
  localStorage.setItem(window.PORTAL_KEY, JSON.stringify(data)); // throws if storage is full or blocked
};

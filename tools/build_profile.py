"""Build the studio profile PDF that visitors can download from the About and Contact pages.

Writes  assets/urban-arch-studio-profile.pdf  (A4 landscape) from the website's own content:
  - the About page words below (keep them in step with about.html),
  - the projects in options/option-b/data/projects.js: the pinned ones (Pin 1-9) get a page each
    half, and every project is in the list at the end,
  - the studios' addresses and contact details.
Photos are made smaller for the PDF, so it stays small enough to send by email.

It uses Microsoft Edge to turn the page into a PDF. Run it again after "update projects" to refresh it:
    python tools/build_profile.py
"""
import html
import io
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_project_pages as bp  # noqa: E402  (shared project list and order)

ROOT = bp.ROOT
OUT = ROOT / "assets" / "urban-arch-studio-profile.pdf"
LOGO = ROOT / "assets" / "uploads" / "2023" / "05" / "Untitled-design-2026-03-09T163347.533.png"
EDGE = [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"]
FEATURED = 8  # pinned projects shown large, two to a page

INTRO = ("Urban Arch Studio is a multidisciplinary design practice in Mumbai and Ranchi, working across "
         "architecture, interiors, landscape, urban design and master planning. We began in 2018 with a simple "
         "idea: every project starts with the people who will use it.")
BELIEF = ("We treat every project as a dialogue between context and creativity, client and designer, tradition "
          "and innovation, with a deep respect for scale, proportion, material and light.")
PRINCIPLES = [
    ("Clarity", "Clear plans, clear drawings and clear numbers, so you always know what is being built and what it costs."),
    ("Craftsmanship", "Careful detailing and regular site visits, so the finished space matches the design."),
    ("Collaboration", "Your aspirations and context lead the design. You can follow the whole project in your own client login."),
]
SERVICES = [
    ("architecture", "Architecture", "Homes, bungalows, institutions and commercial buildings, from first sketch to completion on site."),
    ("interior", "Interior Design", "Apartments, offices, clinics, showrooms and restaurants, detailed down to the joinery."),
    ("landscape", "Landscape", "Gardens, courtyards, terraces and the open spaces of larger developments."),
    ("urban", "Urban Design & Planning", "Master plans, townships, campuses and public spaces, grounded in research."),
]
FOUNDERS = [
    ("Utkarsh", "Architect & Co-founder",
     "A graduate of L.S. Raheja School of Architecture, Utkarsh has worked with leading firms in Mumbai across "
     "architecture, interiors and urban design. He is passionate about sustainability and eco-friendly design."),
    ("Sonali", "Architect, Urban Researcher & Co-founder",
     "Sonali holds a Master's in Urban Design from Oxford Brookes University, UK, and a degree in Architecture from "
     "L.S. Raheja School of Architecture. She brings expertise in sustainable design, master planning, high-rise "
     "residential projects and interiors."),
]
STUDIOS = [
    ("Mumbai", "501, Mangal Sandesh, Plot 490, 17th Road, Khar West, Mumbai 400052"),
    ("Ranchi", "3rd Street, Shukla Colony, Hinoo, Ranchi 834002"),
]
PHONES = ["+91 98698 25589", "+91 88792 62505"]
EMAIL = "utkarsh@urbanarchstudio.in"
WEB = "urbanarchstudio.in"

e = html.escape


def small_photo(src, dest, width):
    """A smaller JPEG copy of a site photo for the PDF; returns its file URL."""
    path = ROOT / src.split("?")[0]
    out = dest / (re.sub(r"[^a-z0-9]+", "-", src.split("?")[0].lower()) + f"-{width}.jpg")
    if not out.exists():
        im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        if im.width > width:
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        im.save(out, "JPEG", quality=78, optimize=True, progressive=True)
    return out.as_uri()


def short_text(p, limit=420):
    """The project's first description, cut at a full stop near the limit."""
    texts = p.get("texts") or {}
    t = next(iter(texts.values()), "") if texts else ""
    t = re.sub(r"\s+", " ", t).strip() or bp.description(p)
    if len(t) <= limit:
        return t
    cut = t[:limit]
    stop = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    return cut[:stop + 1] if stop > 120 else cut.rsplit(" ", 1)[0] + "…"


def facts(p):
    rows = [("Type", p.get("type")), ("Location", p.get("location")), ("Year", p.get("year")),
            ("Area", p.get("area")), ("Status", p.get("status")), ("Scope", p.get("scope"))]
    if p.get("client") and p["client"].lower() != "private":
        rows.insert(0, ("Client", p["client"]))
    return "".join(f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>" for k, v in rows if v)


CSS = """
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 400 10.5pt/1.55 Roboto, "Segoe UI", sans-serif; color: #4a4f52; }
h1, h2, h3, .num, .eyebrow, dt { font-family: Epilogue, Roboto, sans-serif; color: #010c11; font-weight: 500; }
.page { width: 297mm; height: 210mm; position: relative; overflow: hidden; page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
.pad { padding: 18mm 20mm; }
.eyebrow { font-size: 8pt; letter-spacing: .16em; text-transform: uppercase; color: #7a7e80; margin-bottom: 6mm; }
.foot { position: absolute; left: 20mm; right: 20mm; bottom: 10mm; display: flex; justify-content: space-between; font-size: 7.5pt; color: #7a7e80; letter-spacing: .04em; }

/* cover */
.cover { display: grid; grid-template-columns: 1.6fr 1fr; background: #161515; color: #e5e1e0; }
.cover .ph { background-size: cover; background-position: center; }
.cover .side { padding: 20mm 16mm; display: flex; flex-direction: column; }
.cover .logo { width: 100%; filter: invert(1); margin-bottom: auto; }
.cover h1 { color: #fff; font-size: 30pt; line-height: 1.05; font-weight: 400; margin-bottom: 6mm; }
.cover p { font-size: 10pt; color: #c9c5c1; }
.cover .where { margin-top: 10mm; font-size: 8.5pt; letter-spacing: .14em; text-transform: uppercase; color: #8f8b87; }

/* about */
.about { display: grid; grid-template-columns: 1.1fr 1fr; gap: 16mm; }
.about h2 { font-size: 24pt; line-height: 1.12; font-weight: 400; margin-bottom: 8mm; }
.about .lead { font-size: 12pt; color: #010c11; margin-bottom: 6mm; }
.nums { display: flex; gap: 12mm; margin-top: 12mm; border-top: 1px solid #e2dedc; padding-top: 6mm; }
.nums .num { font-size: 26pt; font-weight: 400; line-height: 1; }
.nums span { font-size: 8.5pt; color: #7a7e80; }
.princ { display: grid; gap: 7mm; align-content: start; padding-top: 14mm; }
.princ h3 { font-size: 13pt; margin-bottom: 1.5mm; }

/* services and founders */
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 16mm; }
.svc { display: grid; gap: 6mm; }
.svc div { border-top: 1px solid #e2dedc; padding-top: 4mm; display: grid; grid-template-columns: 1fr auto; gap: 1mm 8mm; }
.svc h3 { font-size: 13pt; }
.svc b { font-family: Epilogue, sans-serif; font-weight: 400; color: #7a7e80; font-size: 9pt; text-align: right; }
.svc p { grid-column: 1 / -1; }
.people { display: grid; gap: 9mm; align-content: start; }
.people h3 { font-size: 15pt; }
.people .role { font-size: 8.5pt; letter-spacing: .08em; text-transform: uppercase; color: #7a7e80; margin: 1mm 0 3mm; }
.split h2 { font-size: 20pt; font-weight: 400; margin-bottom: 8mm; }

/* featured projects: two to a page */
.two { display: grid; grid-template-rows: 1fr 1fr; height: 100%; }
.proj { display: grid; grid-template-columns: 158mm 1fr; min-height: 0; }
.proj + .proj { border-top: 1px solid #e2dedc; }
.proj .ph { background-size: cover; background-position: center; }
.proj .txt { padding: 9mm 14mm 9mm 12mm; display: flex; flex-direction: column; min-height: 0; }
.proj .cat { font-size: 7.5pt; letter-spacing: .14em; text-transform: uppercase; color: #7a7e80; margin-bottom: 2mm; }
.proj h3 { font-size: 15pt; line-height: 1.15; margin-bottom: 3mm; }
.proj p { font-size: 9pt; line-height: 1.5; margin-bottom: 3mm; }
.proj dl { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5mm 6mm; margin-top: auto; font-size: 8pt; }
.proj dt { font-size: 7pt; letter-spacing: .1em; text-transform: uppercase; color: #7a7e80; font-weight: 400; }
.proj dd { color: #010c11; }

/* all projects list */
.list h2 { font-size: 20pt; font-weight: 400; margin-bottom: 5mm; }
.list .eyebrow { margin-bottom: 4mm; }
.cols { column-count: 3; column-gap: 10mm; font-size: 7.8pt; line-height: 1.3; }
.cols h4 { font: 500 8pt Epilogue, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #010c11; margin: 0 0 2mm; break-after: avoid; }
.cols .grp { margin-bottom: 4mm; }
.cols .grp div { display: flex; justify-content: space-between; gap: 4mm; padding: .35mm 0; border-bottom: 1px solid #efecea; break-inside: avoid; }
.cols .grp div span:last-child { color: #7a7e80; white-space: nowrap; }

/* contact */
.contact { background: #161515; color: #c9c5c1; display: grid; grid-template-columns: 1fr 1fr; }
.contact .pad { display: flex; flex-direction: column; }
.contact h2 { color: #fff; font-size: 28pt; font-weight: 400; line-height: 1.1; margin-bottom: 10mm; }
.contact h3 { color: #fff; font-size: 12pt; margin-bottom: 1.5mm; }
.contact .studio { margin-bottom: 7mm; }
.contact .ways { margin-top: auto; font-size: 11pt; color: #fff; display: grid; gap: 2mm; }
.contact .ph { background-size: cover; background-position: center; }
.contact .logo { width: 70mm; filter: invert(1); margin-bottom: 12mm; }
"""


def page_foot(n):
    return f'<div class="foot"><span>URBAN ARCH STUDIO · STUDIO PROFILE</span><span>{n:02d}</span></div>'


def build():
    projects = bp.site_order(bp.load_projects())
    featured = [p for p in projects if p.get("pin")][:FEATURED]
    if len(featured) < FEATURED:
        featured += [p for p in projects if p not in featured][:FEATURED - len(featured)]
    tmp = Path(tempfile.mkdtemp(prefix="uas-profile-"))
    try:
        cover = small_photo(featured[0]["images"][0], tmp, 2000)
        first = featured[0]["images"]
        last = small_photo(first[1] if len(first) > 1 else first[0], tmp, 1400)  # a photo not used elsewhere
        logo = LOGO.as_uri()
        counts = {k: sum(1 for p in projects if p["category"] == k) for k, _, _ in SERVICES}
        pages, n = [], 1

        pages.append(f"""<section class="page cover">
  <div class="ph" style="background-image:url('{cover}')"></div>
  <div class="side">
    <img class="logo" src="{logo}" alt="Urban Arch Studio">
    <h1>Studio profile</h1>
    <p>Architecture · Interiors · Landscape · Urban Design · Master Planning</p>
    <p class="where">Mumbai · Ranchi · since 2018</p>
  </div>
</section>""")

        n += 1
        pages.append(f"""<section class="page pad about">
  <div>
    <p class="eyebrow">About the studio</p>
    <h2>Designing places since 2018.</h2>
    <p class="lead">{e(INTRO)}</p>
    <p>{e(BELIEF)}</p>
    <div class="nums">
      <div><div class="num">2018</div><span>Founded</span></div>
      <div><div class="num">{len(projects)}</div><span>Projects</span></div>
      <div><div class="num">2</div><span>Studios, Mumbai &amp; Ranchi</span></div>
    </div>
  </div>
  <div class="princ">
    <p class="eyebrow">How we think</p>
    {"".join(f"<div><h3>{e(h)}</h3><p>{e(t)}</p></div>" for h, t in PRINCIPLES)}
  </div>
  {page_foot(n)}
</section>""")

        n += 1
        pages.append(f"""<section class="page pad split">
  <div>
    <p class="eyebrow">What we do</p>
    <h2>Four disciplines, one studio.</h2>
    <div class="svc">{"".join(f"<div><h3>{e(l)}</h3><b>{counts[k]} projects</b><p>{e(t)}</p></div>" for k, l, t in SERVICES)}</div>
  </div>
  <div class="people">
    <p class="eyebrow">The founders</p>
    {"".join(f'<div><h3>{e(nm)}</h3><p class="role">{e(r)}</p><p>{e(t)}</p></div>' for nm, r, t in FOUNDERS)}
  </div>
  {page_foot(n)}
</section>""")

        for i in range(0, len(featured), 2):
            n += 1
            blocks = []
            for p in featured[i:i + 2]:
                ph = small_photo(p["images"][0], tmp, 1400)
                blocks.append(f"""<article class="proj">
    <div class="ph" style="background-image:url('{ph}')"></div>
    <div class="txt">
      <p class="cat">{e(bp.LABELS.get(p["category"], ""))}{" · " + e(p["sector"]) if p.get("sector") else ""}</p>
      <h3>{e(p["title"])}</h3>
      <p>{e(short_text(p))}</p>
      <dl>{facts(p)}</dl>
    </div>
  </article>""")
            pages.append(f'<section class="page"><div class="two">{"".join(blocks)}</div></section>')

        n += 1
        groups = []
        for k, label, _ in SERVICES:
            rows = [p for p in projects if p["category"] == k]
            if rows:
                groups.append(f'<div class="grp"><h4>{e(label)}</h4>' + "".join(
                    f"<div><span>{e(p['title'])}</span><span>{e(p.get('location', '').split(',')[0])}"
                    f"{' · ' + str(bp.start_year(p)) if bp.start_year(p) else ''}</span></div>" for p in rows) + "</div>")
        pages.append(f"""<section class="page pad list">
  <p class="eyebrow">Selected work</p>
  <h2>All projects</h2>
  <div class="cols">{"".join(groups)}</div>
  {page_foot(n)}
</section>""")

        pages.append(f"""<section class="page contact">
  <div class="pad">
    <img class="logo" src="{logo}" alt="">
    <h2>Let's design your space.</h2>
    {"".join(f'<div class="studio"><h3>{e(c)}</h3><p>{e(a)}</p></div>' for c, a in STUDIOS)}
    <div class="ways">{"".join(f"<span>{e(x)}</span>" for x in PHONES)}<span>{e(EMAIL)}</span><span>{e(WEB)}</span></div>
  </div>
  <div class="ph" style="background-image:url('{last}')"></div>
</section>""")

        doc = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Urban Arch Studio, studio profile</title>
<link href="https://fonts.googleapis.com/css2?family=Epilogue:wght@400;500&family=Roboto:wght@400;500&display=swap" rel="stylesheet">
<style>{CSS}</style></head><body>{"".join(pages)}</body></html>"""
        src = tmp / "profile.html"
        src.write_text(doc, encoding="utf-8")

        edge = next((x for x in EDGE if Path(x).exists()), None)
        if not edge:
            sys.exit("Microsoft Edge wasn't found, so the PDF can't be made.")
        pdf = tmp / "profile.pdf"
        subprocess.run([edge, "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                        "--no-pdf-header-footer", "--virtual-time-budget=15000",
                        f"--print-to-pdf={pdf}", src.as_uri()], check=False, capture_output=True, timeout=180)
        if not pdf.exists() or pdf.stat().st_size < 10000:
            sys.exit("Edge didn't make the PDF. Try again, or close Edge windows that may be stuck.")
        shutil.copyfile(pdf, OUT)
        print(f"Studio profile: {OUT.relative_to(ROOT)} ({len(pages)} pages, {OUT.stat().st_size / 1e6:.1f} MB)")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    build()

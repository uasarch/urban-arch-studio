"""Build one web page per project, so search engines can find and list every project.

For every project in options/option-b/data/projects.js this writes
  projects/<project>/index.html     ->  https://urbanarchstudio.in/projects/<project>/
with its own title, description, photos and share picture, and it rewrites sitemap.xml.
<project> is the same name the Projects page uses in its links (projects.html#p=<project>).

The header and footer are copied from projects.html, so a change there reaches every project
page the next time this runs. update_project_photos.py runs this at the end, so there is
nothing extra to do: "update projects" keeps these pages up to date.

Usage (from the website folder):  python tools/build_project_pages.py
"""
import datetime
import hashlib
import html
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "options" / "option-b" / "data" / "projects.js"
OUT = ROOT / "projects"
SITEMAP = ROOT / "sitemap.xml"
STATE = ROOT / "tools" / "sitemap-state.json"  # each page's content fingerprint and date, for sitemap.xml
SITE = "https://urbanarchstudio.in"
MARK = "<!-- built by tools/build_project_pages.py -->"
HOME_STAGES = "reve-your-serene-abode"  # the project whose stages show on the home page
MAIN_PAGES = ["/", "/projects.html", "/about.html", "/contact.html"]
LABELS = {"architecture": "Architecture", "interior": "Interior Design", "landscape": "Landscape",
          "urban": "Urban Design & Planning"}
DETAILS = [("Client", "client"), ("Type", "type"), ("Year", "year"), ("Area", "area"),
           ("Location", "location"), ("Status", "status"), ("Scope", "scope")]

esc = lambda s: html.escape(str(s or ""), quote=True)


def slug(text):
    s = str(text).lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def load_projects():
    text = DATA.read_text(encoding="utf-8")
    projects = json.loads(text[text.index("["):text.rindex("]") + 1])
    seen = set()  # same naming as work.js and script.js, so links match
    for p in projects:
        pid = slug(p["title"])
        if pid in seen:
            pid += "-" + p["category"]
        seen.add(pid)
        p["id"] = pid
        # paths in projects.js are written for options/option-b/; make them site-root paths
        p["images"] = [re.sub(r"^(\.\./)+", "", u) for u in p.get("images", [])]
        for x in p.get("stages", {}).get("items", []):
            for k in ("src", "small"):
                if k in x:
                    x[k] = re.sub(r"^(\.\./)+", "", x[k])
        for x in p.get("beforeAfter", []) + p.get("renders", []):
            for k in ("before", "after", "render", "beforeSmall", "afterSmall", "renderSmall", "night", "nightSmall"):
                if k in x:
                    x[k] = re.sub(r"^(\.\./)+", "", x[k])
        p["thumbs"] = [re.sub(r"^(\.\./)+", "", u) for u in p.get("thumbs", [])]
    return projects


def start_year(p):
    m = re.search(r"\d{4}", str(p.get("year", "")))
    return int(m.group()) if m else 0


def end_year(p):
    if re.search(r"ongoing", str(p.get("year", "")), re.I):
        return 9999
    ys = re.findall(r"\d{4}", str(p.get("year", "")))
    return int(ys[-1]) if ys else 0


def site_order(projects):
    """The Projects page order: pinned first, then newest first."""
    pin = lambda p: int(p["pin"]) if str(p.get("pin", "")).isdigit() and int(p["pin"]) > 0 else 10 ** 9
    idx = sorted(range(len(projects)), key=lambda i: (pin(projects[i]), -start_year(projects[i]),
                                                       -end_year(projects[i]), i))
    return [projects[i] for i in idx]


def lower_words(s):
    """'Residential Apartment' -> 'residential apartment'; keeps '2BHK', 'G+3' and the like."""
    return " ".join(w if re.search(r"[0-9]", w) or (w.isupper() and len(w) > 1) else w.lower()
                    for w in str(s or "").split())


def squash(s):
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def sentence(s):
    s = str(s).strip()
    return s if s.endswith((".", "!", "?")) else s + "."


def page_title(p):
    what = p.get("type") or LABELS.get(p["category"], "")
    place = p.get("location", "")
    bits = p["title"]
    title_words = {squash(w) for w in re.split(r"[\s,]+", p["title"])}
    type_words = [squash(w) for w in what.split() if len(w) > 3 or re.search(r"[0-9]", w)]
    type_added = bool(what) and squash(what) not in squash(p["title"]) and not any(w in title_words for w in type_words)
    if type_added:
        bits += f", {what}"
    if place and squash(place.split(",")[0]) not in squash(p["title"]):
        bits += f" in {place}"
    if not type_added:  # e.g. "2BHK Residence, Versova | Interior Design | Urban Arch Studio"
        bits += f" | {LABELS.get(p['category'], '')}"
    return f"{bits} | Urban Arch Studio"


def description(p):
    label = LABELS.get(p["category"], "design")
    kind = lower_words(p.get("type")) or label.lower()
    status = (p.get("status") or "").lower()
    if status == "architecture competition":
        lead = f"{p['title']} is an architecture competition entry"
    elif status in ("completed", "ongoing", "proposed"):
        a = "an" if status[0] in "aeiou" else "a"
        lead = f"{p['title']} is {a} {status} {kind} project"
    else:
        lead = f"{p['title']} is a {kind} project"
    lead += f" by Urban Arch Studio"
    if p.get("location"):
        lead += f" in {p['location']}"
    if p.get("year"):
        lead += f" ({p['year']})"
    parts = [lead + "."]
    if p.get("area"):
        parts.append(sentence(f"Area: {p['area']}"))
    if p.get("scope"):
        parts.append(sentence(f"Scope: {p['scope']}"))
    parts.append("Designed by Urban Arch Studio, architects and interior designers in Mumbai and Ranchi.")
    return " ".join(parts)


def meta_description(p):
    """For search results: the project's first text slide (about 160 characters), else the summary."""
    texts = p.get("texts") or {}
    first = texts[min(texts, key=int)] if texts else ""
    text = " ".join(first.split())
    if not text:
        return description(p)
    if len(text) <= 160:
        return text
    cut = text[:157].rsplit(" ", 1)[0].rstrip(",;:-–—")
    return cut + "…"


def text_html(text):
    """A text slide: paragraphs; a short line with no full stop is a heading, "• " starts a list item
    (the same rules as work.js)."""
    out = []
    for x in (x.strip() for x in re.split(r"\n\s*\n", str(text or ""))):
        if not x:
            continue
        if re.match(r"^[•·▪]\s", x):
            out.append(f'<p class="st-li">{esc(re.sub(r"^[•·▪]\s+", "", x))}</p>')
        elif re.match(r"^[o–-]\s", x):
            out.append(f'<p class="st-li st-sub">{esc(re.sub(r"^[o–-]\s+", "", x))}</p>')
        elif len(x) <= 60 and not re.search(r"[.!?:,;]$", x):
            out.append(f'<p class="st-h">{esc(x)}</p>')
        else:
            out.append(f"<p>{esc(x)}</p>")
    return "".join(out)


def alt_text(p, n):
    where = f", {p['location']}" if p.get("location") else ""
    return f"{p['title']}{where}: photo {n + 1}"


BA_CSS = '<link rel="stylesheet" href="before-after.css?v=8">'
BA_JS = '<script src="before-after.js?v=10"></script>'


def photo_src(big, small, w, wait=False):
    """The photo of a slider or stage: phones get the small copy. wait: before-after.js fetches it when needed."""
    d = "data-" if wait else ""
    if not small:
        return f'{d}src="{esc(big)}"'
    return f'{d}src="{esc(big)}" {d}srcset="{esc(small)} 960w, {esc(big)} {w}w" {d}sizes="(max-width: 600px) 300px, 1080px"'


def slider(p, x, lazy=False, caption=None, names=("Before", "After")):
    """One before / after slider (the same HTML as before-after.js writes on the Projects page)."""
    load = ' loading="lazy"' if lazy else ""
    if x.get("render"):
        return slider_two(p, x, load, caption)
    a, b = names
    shows = "before photo" if a == "Before" else a.lower()
    return (f'<figure class="ba-fig{" ba-wide" if x["w"] > x["h"] * 1.15 else ""}">'
            f'<div class="ba" style="aspect-ratio:{x["w"]}/{x["h"]}">'
            f'<img {photo_src(x["after"], x.get("afterSmall"), x["w"])} alt="{esc(x["name"])} {"photo" if b == "Reality" else b.lower()}, {esc(p["title"])}"{load}>'
            f'<span class="ba-b"><img {photo_src(x["before"], x.get("beforeSmall"), x["w"])} alt="{esc(x["name"])} {a.lower()}, {esc(p["title"])}"{load}></span>'
            f'<span class="ba-tag b">{a}</span><span class="ba-tag a">{b}</span>'
            f'<span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span>'
            f'<input class="ba-range" type="range" min="0" max="100" value="50"'
            f' aria-label="{esc(x["name"])}: how much of the {shows} shows"></div>'
            f'<figcaption><span>{caption or esc(x["name"])}</span>'
            f'<span class="ba-btns"><button type="button" class="ba-btn" data-to="100">{a}</button><button type="button" class="ba-btn" data-to="0">{b}</button></span>'
            f'</figcaption></figure>')


def night(p, x):
    """The after photo at night, and its button (the same HTML as before-after.js writes): (photo, button)."""
    if not x.get("night"):
        return "", ""
    return (f'<img class="ba-night" {photo_src(x["night"], x.get("nightSmall"), x["w"])} alt="" loading="lazy">',
            f'<button type="button" class="ba-nb" aria-pressed="false" aria-label="{esc(x["name"])}: night view"><i class="fa-solid fa-moon" aria-hidden="true"></i><span>Night view</span></button>')


def slider_two(p, x, load="", caption=None):
    """Before, render and after in one picture, with two handles (the same HTML as before-after.js writes)."""
    name, title = esc(x["name"]), esc(p["title"])
    line = '<span class="ba-line"><i class="fa-solid fa-left-right" aria-hidden="true"></i></span>'
    return (f'<figure class="ba-fig{" ba-wide" if x["w"] > x["h"] * 1.15 else ""}">'
            f'<div class="ba ba-two" style="aspect-ratio:{x["w"]}/{x["h"]}">'
            f'<img {photo_src(x["after"], x.get("afterSmall"), x["w"])} alt="{name} after, {title}"{load}>{night(p, x)[0]}'
            f'<span class="ba-b ba-r"><img {photo_src(x["render"], x.get("renderSmall"), x["w"])} alt="{name} render, {title}"{load}></span>'
            f'<span class="ba-b"><img {photo_src(x["before"], x.get("beforeSmall"), x["w"])} alt="{name} before, {title}"{load}></span>'
            f'<span class="ba-tag b">Before</span><span class="ba-mid"><span class="ba-tag">Render</span></span><span class="ba-tag a">After</span>'
            f'{line}{line}'
            f'<input class="ba-range" type="range" min="0" max="100" value="33" aria-label="{name}: line between the before photo and the render">'
            f'<input class="ba-range" type="range" min="0" max="100" value="67" aria-label="{name}: line between the render and the after photo">{night(p, x)[1]}</div>'
            f'<figcaption><span>{caption or name}</span>'
            f'<span class="ba-btns"><button type="button" class="ba-btn" data-to="100,100">Before</button><button type="button" class="ba-btn" data-to="0,100">Render</button>'
            f'<button type="button" class="ba-btn" data-to="0,0">After</button></span></figcaption></figure>')


def stage_view(p, later=False):
    """The stages of the work seen from one spot (the same HTML as before-after.js writes on the Projects page).
    later: only the first photo loads with the page, before-after.js gets the others when they are needed."""
    s = p["stages"]
    n = len(s["items"])
    imgs = "".join(f'<img{" class=" + chr(34) + "on" + chr(34) if i == 0 else ""} {photo_src(x["src"], x.get("small"), s["w"], later and i > 0)}'
                   f' alt="{esc(x["name"])}, {esc(x["date"])}, {esc(p["title"])}" loading="lazy">'
                   for i, x in enumerate(s["items"]))
    steps = "".join(f'<li><button type="button" class="st-step{" on" if i == 0 else ""}"'
                    f'{" aria-current=" + chr(34) + "step" + chr(34) if i == 0 else ""}>'
                    f'<b>{esc(x["name"])}</b><span>{esc(x["date"])}</span></button></li>'
                    for i, x in enumerate(s["items"]))
    first = s["items"][0]
    return (f'<div class="st"><div class="st-view" style="aspect-ratio:{s["w"]}/{s["h"]}">{imgs}'
            f'<span class="ba-tag b st-now">{esc(first["name"])}, {esc(first["date"])}</span></div>'
            f'<ol class="st-steps" style="--n:{n}">{steps}</ol>'
            f'<div class="st-ctl"><p class="st-cap" aria-live="polite"><b>{esc(first["name"])}</b><span>{esc(first["date"])}, 1 of {n}</span></p>'
            f'<button type="button" class="st-go" data-by="-1" aria-label="Previous stage" aria-disabled="true"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>'
            f'<button type="button" class="st-go" data-by="1" aria-label="Next stage"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div></div>')


def before_after(p):
    figs = "\n".join("          " + slider(p, x) for x in p["beforeAfter"])
    return (f'        <section class="ba-set" id="before-after"><h2 class="ba-title">Before and after</h2>'
            f'<div class="ba-grid">\n{figs}\n        </div></section>')


def renders(p):
    """The 3D render of a view and a photo of the finished place."""
    figs = "\n".join("          " + slider(p, x, names=("Render", "Reality")) for x in p["renders"])
    return (f'        <section class="ba-set" id="renders"><h2 class="ba-title">Render vs reality</h2>'
            f'<div class="ba-grid">\n{figs}\n        </div></section>')


def stages(p):
    return (f'        <section class="ba-set st-set" id="stages"><h2 class="ba-title">How it was built</h2>'
            f'{stage_view(p)}</section>')


def abs_url(path):
    return f"{SITE}/{path}"


def chrome():
    """Header and footer from projects.html (the Projects tab stays highlighted)."""
    src = (ROOT / "projects.html").read_text(encoding="utf-8")
    header = re.search(r"<header class=\"nav\">.*?</header>", src, re.S).group()
    footer = re.search(r"<footer class=\"footer\">.*?</footer>", src, re.S).group()
    css = re.search(r'href="styles\.css\?v=[^"]+"', src).group()
    js = re.search(r'src="script\.js\?v=[^"]+"', src).group()
    return header, footer, css, js


PLANS = Path(__file__).parent / "plans"  # <project id>.json: a floor plan to tap, and where each photo was taken


def plan(p):
    """The floor plan with the photos of each room (plan-view.js), first in the photo column; "" without a plan."""
    f = PLANS / f"{p['id']}.json"
    if not f.is_file():
        return ""
    d = json.loads(f.read_text(encoding="utf-8"))
    at = {Path(src.split("?")[0]).stem: n for n, src in enumerate(p["images"])}
    shots = []
    for s in d["shots"]:
        extra = next((x for x in p.get("planPhotos", []) if s["photo"] == f"plan/{x['name']}"), None)
        if extra:  # a photo from the project's plan folder: shown here and nowhere else
            src, small, w, h = extra["src"], extra.get("small"), extra["w"], extra["h"]
        elif isinstance(s["photo"], str):  # the finished photo of a slider, by its file name
            b = next((b for b in p.get("beforeAfter", []) + p.get("renders", []) if re.search(rf"/{re.escape(s['photo'])}(-after)?\.", b["after"])), None)
            if not b:
                continue
            src, small, w, h = b["after"], b.get("afterSmall"), b["w"], b["h"]
        else:
            n = at.get(f"{s['photo']:02d}")
            if n is None:  # a photo that was removed
                continue
            src, small = p["images"][n], ((p.get("thumbs") or [])[n:n + 1] or [None])[0]
            m = re.match(r"(\d+)x(\d+)", (p.get("sizes") or [""] * 99)[n])
            w, h = (int(m[1]), int(m[2])) if m else (0, 0)
        x = {k: s[k] for k in ("room", "name", "floor", "x", "y", "a") if k in s} | {"src": src}
        if small and w:
            x["set"] = f"{small} {min(w, round(960 * w / max(w, h)))}w, {src} {w}w"
        shots.append(x)
    placed = {s["photo"] for s in d["shots"]}
    for x in p.get("planPhotos", []):
        if f"plan/{x['name']}" not in placed:
            print(f"  {p['title']}: the plan photo '{x['name']}' has no place on the plan yet, so it is not shown.")
    data = json.dumps(shots, ensure_ascii=False).replace("<", "\\u003c")
    drawing, tall = d.get("svg"), ""
    if d.get("floors"):  # a home with more than one floor: a button for each, and one drawing shown at a time
        tall = " pv-tall"
        first = next(s["floor"] for s in shots if s["room"] == d["start"])
        drawing = ('<div class="pv-floors" role="group" aria-label="Floor">' + "".join(
            f'<button type="button" data-floor="{f["key"]}" aria-pressed="{"true" if f["key"] == first else "false"}">{esc(f["name"])}</button>'
            for f in d["floors"]) + "</div>" + "".join(
            f'<div class="pv-level" data-level="{f["key"]}"{"" if f["key"] == first else " hidden"}>{f["svg"]}</div>' for f in d["floors"]))
    return (f'        <section class="pv{tall}" id="plan" data-start="{esc(d["start"])}"><h2>{esc(d.get("title", "Walk through the home"))}</h2>'
            f'<p class="pv-hint">Tap a room on the plan to see it. The marker shows where each photo was taken from.</p>'
            f'<div class="pv-grid"><div>{drawing}</div><div><div class="pv-photo"></div><div class="pv-bar"><p aria-live="polite"><b></b><small></small></p>'
            f'<button type="button" data-step="-1" aria-label="Previous photo"><i class="fa-solid fa-arrow-left"></i></button>'
            f'<button type="button" data-step="1" aria-label="Next photo"><i class="fa-solid fa-arrow-right"></i></button></div></div></div>'
            f'<script type="application/json">{data}</script></section>')


def render(p, prev_p, next_p, chrome_parts):
    header, footer, css_attr, js_attr = chrome_parts
    url = f"{SITE}/projects/{p['id']}/"
    title = page_title(p)
    desc = meta_description(p)
    summary = description(p)
    cover = abs_url(p["images"][0]) if p["images"] else f"{SITE}/assets/og-image.jpg"
    label = LABELS.get(p["category"], "")
    cat_line = label + (f" · {p['sector']}" if p.get("sector") else "")
    rows = "".join(f"<div><dt>{l}</dt><dd>{esc(p[k])}</dd></div>" for l, k in DETAILS if p.get(k))
    sizes = p.get("sizes") or []

    def size_attrs(n):
        m = re.match(r"^(\d+)x(\d+)$", sizes[n]) if n < len(sizes) else None
        return f' width="{m.group(1)}" height="{m.group(2)}"' if m else ""

    figures = [
        f'        <figure><img src="{esc(src)}" alt="{esc(alt_text(p, n))}"{size_attrs(n)}'
        f' loading="{"eager" if n < 2 else "lazy"}" decoding="async"></figure>'
        for n, src in enumerate(p["images"])]
    texts = p.get("texts") or {}
    for pos in sorted(texts, key=int):  # a text slide for place 5 is the 5th slide, as on the Projects page
        figures.insert(min(int(pos) - 1, len(figures)),
                       f'        <figure class="pp-text"><div class="slide-text">{text_html(texts[pos])}</div></figure>')
    ba_css = ba_js = ""
    extras = [f(p) for key, f in (("stages", stages), ("beforeAfter", before_after), ("renders", renders)) if p.get(key)]
    if extras:  # after the cover photo
        figures[1:1] = extras
        ba_css = "\n  " + BA_CSS
        ba_js = "\n  " + BA_JS
    walk = plan(p)
    if walk:  # above the photos
        figures.insert(0, walk)
        ba_css += '\n  <link rel="stylesheet" href="plan-view.css?v=8">'
        ba_js += '\n  <script src="plan-view.js?v=2"></script>'
    photos = "\n".join(figures)
    ld = [{
        "@context": "https://schema.org", "@type": "CreativeWork", "name": p["title"],
        "headline": p["title"], "description": desc, "url": url,
        "image": [abs_url(i) for i in p["images"][:6]],
        "genre": label, "creator": {"@id": f"{SITE}/#studio", "@type": "ProfessionalService",
                                    "name": "Urban Arch Studio", "url": f"{SITE}/"},
        **({"dateCreated": str(start_year(p))} if start_year(p) else {}),
        **({"locationCreated": {"@type": "Place", "name": p["location"]}} if p.get("location") else {}),
    }, {
        "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "Projects", "item": f"{SITE}/projects.html"},
            {"@type": "ListItem", "position": 3, "name": p["title"], "item": url}]}]
    ld_html = "".join(f'  <script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>\n'
                      for x in ld)

    return f"""<!doctype html>
{MARK}
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="../../">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Urban Arch Studio">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(desc)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{esc(cover)}">
  <meta property="og:locale" content="en_IN">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@UrbanArchStudio">
{ld_html}  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Epilogue:wght@300;400;500;600&family=Roboto:wght@300;400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
  <script>try{{var t=localStorage.getItem('uas-theme');if(t)document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
  <link rel="stylesheet" {css_attr}>
  <link rel="stylesheet" href="project-page.css?v=3">{ba_css}
  <link rel="icon" href="assets/favicon.svg?v=2" type="image/svg+xml">
  <script src="/analytics.js?v=5"></script>
  <script src="/whatsapp.js?v=2" defer></script>
  <script src="/phone-bar.js?v=3" defer></script>
</head>
<body>

  {header}

  <main class="pp">
    <div class="pp-inner">
      <aside class="pp-info">
        <p class="pp-crumbs"><a href="index.html">Home</a> / <a href="projects.html">Projects</a></p>
        <p class="pp-cat">{esc(cat_line)}</p>
        <h1>{esc(p['title'])}</h1>
        <p class="pp-lead">{esc(summary)}</p>
        <dl>{rows}</dl>
        <p class="pp-cta"><a href="contact.html">Start a project with us <i class="fa-solid fa-arrow-right"></i></a></p>
      </aside>
      <div class="pp-photos">
{photos}
      </div>
    </div>
    <nav class="pp-more" aria-label="More projects">
      <a class="pp-prev" href="projects/{prev_p['id']}/"><span>Previous project</span>{esc(prev_p['title'])}</a>
      <a class="pp-all" href="projects.html">All projects</a>
      <a class="pp-next" href="projects/{next_p['id']}/"><span>Next project</span>{esc(next_p['title'])}</a>
    </nav>
  </main>

  {footer}

  <script {js_attr}></script>{ba_js}
</body>
</html>
"""


def write_project_links(order):
    """Ordinary links to every project inside the grid of projects.html, so search engines find them
    without running work.js. work.js replaces them with the photo cards as soon as it runs."""
    f = ROOT / "projects.html"
    raw = f.read_bytes().decode("utf-8")
    links = "\n".join(
        f'          <a class="pj" href="projects/{p["id"]}/"><h3><span>{esc(p["title"])}</span></h3>'
        f'<p>{esc(" · ".join(x for x in (p.get("location"), str(start_year(p) or "")) if x))}</p></a>' for p in order)
    start, end = "<!-- project links: built by tools/build_project_pages.py -->", "<!-- /project links -->"
    block = f"{start}\n{links}\n        {end}"
    text, n = re.subn(re.escape(start) + ".*?" + re.escape(end), lambda m: block, raw.replace("\r\n", "\n"), flags=re.S)
    if n != 1:
        sys.exit("projects.html: the 'project links' marks are missing, so the links were not updated.")
    if "\r\n" in raw:
        text = text.replace("\n", "\r\n")
    if text != raw:
        f.write_bytes(text.encode("utf-8"))


def write_home_stages(projects):
    """The stages of one project in "How we work" on the home page (HOME_STAGES)."""
    p = next((p for p in projects if p["id"] == HOME_STAGES and p.get("stages")), None)
    block = ""
    if p:
        first, last = p["stages"]["items"][0]["date"][-4:], p["stages"]["items"][-1]["date"][-4:]
        block = f"""
        <div class="tr-home reveal">
          <h2 class="tr-title">From empty land to finished bungalow</h2>
          <p class="tr-sub">Reve in Karjat, Maharashtra, from {first} to {last}. Drag across the photo or tap a stage.</p>
          <div class="ba-set st-set">{stage_view(p, later=True)}</div>
          <p class="tr-links"><a href="projects/{p['id']}/">See the full project</a><a href="before-after/">More before and after photos</a></p>
        </div>"""
    f = ROOT / "index.html"
    raw = f.read_bytes().decode("utf-8")
    start, end = "<!-- home stages: built by tools/build_project_pages.py -->", "<!-- /home stages -->"
    text, n = re.subn(re.escape(start) + ".*?" + re.escape(end), lambda m: f"{start}{block}\n        {end}",
                      raw.replace("\r\n", "\n"), flags=re.S)
    if n != 1:
        sys.exit("index.html: the 'home stages' marks are missing, so the stages were not updated.")
    if "\r\n" in raw:
        text = text.replace("\n", "\r\n")
    if text != raw:
        f.write_bytes(text.encode("utf-8"))


def photo_list(name):
    """{folder: [photo names]} from one of the photo lists in tools/ (menu-photos.txt, login-photos.txt)."""
    chosen = {}
    for line in (ROOT / "tools" / name).read_text(encoding="utf-8-sig").splitlines():
        if ":" in line and not line.lstrip().startswith("#"):
            folder, names = line.split(":", 1)
            chosen[folder.strip()] = [n.strip().lower() for n in names.split(",") if n.strip()]
    return chosen


def write_login_photos(order):
    """The photo beside the client login (portal.html): projects without a Pin, chosen in tools/login-photos.txt."""
    by_folder = {p.get("folder"): p for p in order}
    photos = []
    for folder, names in photo_list("login-photos.txt").items():
        p = by_folder.get(folder)
        if not p or p.get("pin"):
            print(f"Client login: {folder} is {'pinned' if p else 'not a project'} now, so its photo is left out (tools/login-photos.txt).")
            continue
        files = {src.split("?")[0].rsplit("/", 1)[-1].lower(): k for k, src in enumerate(p["images"])}
        for name in names:
            if name in files:
                k = files[name]
                photos.append([p["images"][k], (p.get("thumbs") or p["images"])[k]])  # for computers, for phones
            else:
                print(f"Client login: {folder} has no photo {name} (see tools/login-photos.txt).")
    if not photos:
        sys.exit("tools/login-photos.txt: no photo left for the client login page.")
    f = ROOT / "portal.html"
    raw = f.read_bytes().decode("utf-8")
    data = ",\n".join("          " + json.dumps(x, ensure_ascii=False) for x in photos)
    text, n = re.subn(r"(?ms)^(        const photos = \[)$.*?^(        \];)$", lambda m: f"{m[1]}\n{data}\n{m[2]}", raw.replace("\r\n", "\n"))
    if n != 1:
        sys.exit("portal.html: the 'const photos' list is missing, so the login photos were not updated.")
    if "\r\n" in raw:
        text = text.replace("\n", "\r\n")
    if text != raw:
        f.write_bytes(text.encode("utf-8"))


def write_menu_photos(order):
    """The photos at the top of the phone menu (phone-bar.js): pinned projects only, chosen in tools/menu-photos.txt.
    One photo of each project in turn, so two openings of the menu don't show the same project."""
    chosen = photo_list("menu-photos.txt")
    rows = []
    for p in order:
        if not p.get("pin"):
            continue
        if not chosen.get(p.get("folder")):
            print(f"Phone menu: {p['title']} is pinned but has no photos in tools/menu-photos.txt, so it is not shown there.")
            continue
        files = {src.split("?")[0].rsplit("/", 1)[-1].lower(): k for k, src in enumerate(p["images"])}
        small = p.get("thumbs") or p["images"]
        row = []
        for name in chosen[p["folder"]]:
            if name not in files:
                print(f"Phone menu: {p['folder']} has no photo {name} (see tools/menu-photos.txt).")
                continue
            src = small[files[name]]
            row.append({"title": p["title"], "place": p.get("location", ""), "href": f"/projects/{p['id']}/",
                        "photo": src if src.startswith("http") else "/" + src})
        rows.append(row)
    photos = [row[k] for k in range(max(map(len, rows), default=0)) for row in rows if k < len(row)]
    data = "[" + "".join("\n    " + json.dumps(x, ensure_ascii=False) + "," for x in photos)[:-1] + "\n  ]" if photos else "[]"
    f = ROOT / "phone-bar.js"
    raw = f.read_bytes().decode("utf-8")
    text, n = re.subn(r"(?ms)^  const photos = \[.*?\];$", lambda m: f"  const photos = {data};", raw.replace("\r\n", "\n"))
    if n != 1:
        sys.exit("phone-bar.js: the 'const photos' list is missing, so the menu photos were not updated.")
    if "\r\n" in raw:
        text = text.replace("\n", "\r\n")
    if text != raw:
        f.write_bytes(text.encode("utf-8"))


def page_file(path):
    """The file behind a site path: "/" -> index.html, "/a/" -> a/index.html, "/x.html" -> x.html."""
    return ROOT / (path.strip("/") + "/index.html" if path.endswith("/") and path != "/" else path.strip("/") or "index.html")


def content_hash(file):
    """A fingerprint of the page's own content (<main>), so a change to the menu, the footer or a
    script version does not count as a change of the page."""
    if not file.exists():
        return ""
    text = file.read_text(encoding="utf-8")
    m = re.search(r"<main\b.*?</main>", text, re.S)
    body = m.group() if m else text
    head = " ".join(re.findall(r"<title>.*?</title>|<meta name=\"description\"[^>]*>", text, re.S))
    return hashlib.sha1((head + body).encode("utf-8")).hexdigest()[:16]


def write_sitemap(ids, changed=(), extra=()):
    """sitemap.xml with every public page. A page's date (lastmod) is the day its content last
    changed: tools/sitemap-state.json remembers each page's content fingerprint and date."""
    old = {}
    if SITEMAP.exists():
        for loc, mod in re.findall(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]+)</lastmod>", SITEMAP.read_text(encoding="utf-8")):
            old[loc] = mod
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    first_run = not state
    today = datetime.date.today().isoformat()
    paths = list(MAIN_PAGES)
    dates = {}
    try:  # the Urban Voices blog (tools/build_blog.py), if it has posts
        import build_blog
        for path, date in build_blog.blog_urls():
            paths.append(path)
            dates[path] = date
    except ImportError:
        pass
    paths += [path for path, _ in extra]  # the service pages (tools/build_service_pages.py)
    paths += [f"/projects/{pid}/" for pid in ids]
    new_state, lines = {}, ['<?xml version="1.0" encoding="UTF-8"?>',
                            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path in paths:
        loc = SITE + path
        h = content_hash(page_file(path))
        prev = state.get(path)
        if prev and prev["hash"] == h:
            mod = prev["date"]
        elif first_run and loc in old:
            mod = old[loc]  # start from the dates already in the sitemap
        else:
            mod = today
        if dates.get(path) and dates[path] > mod:  # a blog post dated later than its last change
            mod = dates[path]
        new_state[path] = {"hash": h, "date": mod}
        lines.append(f"  <url><loc>{loc}</loc><lastmod>{mod}</lastmod></url>")
    lines.append("</urlset>")
    text = "\n".join(lines) + "\n"
    if not SITEMAP.exists() or SITEMAP.read_text(encoding="utf-8") != text:
        SITEMAP.write_text(text, encoding="utf-8", newline="\n")
    state_text = json.dumps(new_state, indent=1, sort_keys=True) + "\n"
    if not STATE.exists() or STATE.read_text(encoding="utf-8") != state_text:
        STATE.write_text(state_text, encoding="utf-8", newline="\n")


def build():
    projects = load_projects()
    order = site_order(projects)
    parts = chrome()
    OUT.mkdir(exist_ok=True)
    changed, written = set(), set()
    for k, p in enumerate(order):
        page = render(p, order[k - 1], order[(k + 1) % len(order)], parts)
        f = OUT / p["id"] / "index.html"
        written.add(p["id"])
        if not f.exists() or f.read_text(encoding="utf-8") != page:
            f.parent.mkdir(exist_ok=True)
            f.write_text(page, encoding="utf-8", newline="\n")
            changed.add(p["id"])
    removed = []
    for d in OUT.iterdir():  # pages of deleted projects (only folders this tool made)
        idx = d / "index.html"
        if d.is_dir() and d.name not in written and idx.exists() and MARK in idx.read_text(encoding="utf-8"):
            shutil.rmtree(d)
            removed.append(d.name)
    sys.dont_write_bytecode = True  # no __pycache__ folder in the website
    import build_service_pages  # service pages show these projects; they go in the sitemap too
    services = build_service_pages.build(order, parts)
    import build_before_after  # the page with every slider and set of stages
    services += build_before_after.build(order, parts)
    write_project_links(order)
    write_home_stages(order)
    write_menu_photos(order)
    write_login_photos(order)
    write_sitemap([p["id"] for p in order], changed, services)
    print(f"Project pages: {len(order)} ({len(changed)} new or updated, {len(removed)} removed).")


if __name__ == "__main__":
    build()

"""Build the service pages: one page for each thing people search for, such as "interior designers in Mumbai".

It writes
  services/index.html              https://urbanarchstudio.in/services/              (all services)
  services/<service>/index.html    https://urbanarchstudio.in/services/<service>/    (one service)

The text of each page is written below in PAGES. The projects on each page come from the project list
(options/option-b/data/projects.js), so a new project appears on the right page by itself, and so do
the place names in "Where we work". Header and footer are copied from projects.html.

build_project_pages.py runs this at its end and puts these pages in sitemap.xml, so "update projects"
keeps them up to date. It can also be run on its own:  python tools/build_service_pages.py
"""
import html
import json
import re
import shutil
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "services"
SITE = "https://urbanarchstudio.in"
MARK = "<!-- built by tools/build_service_pages.py -->"
CSS = "services.css?v=1"
MAX_PROJECTS = 12

esc = lambda s: html.escape(str(s or ""), quote=True)

MUMBAI = {"name": "Mumbai studio", "address": "501, Mangal Sandesh, Plot 490, 17th Road, Khar West, Mumbai 400052"}
RANCHI = {"name": "Ranchi studio", "address": "3rd Street, Shukla Colony, Hinoo, Ranchi 834002"}

# Each page: what it is about, its text, and which projects it shows.
# "show" picks projects by category and region (the info.txt fields).
# "change" (optional) shows one project's first before / after slider ("slider") or its "stages".
PAGES = [
    {
        "slug": "interior-designers-in-mumbai",
        "change": ("3bhk-residence-mulund-west", "slider"),
        "nav": "Interior design, Mumbai",
        "h1": "Interior designers in Mumbai",
        "title": "Interior Designers in Mumbai | Urban Arch Studio",
        "desc": "Interior design studio in Khar West, Mumbai. Homes from 1BHK to 4BHK, clinics, offices and showrooms across Mumbai, Thane and Navi Mumbai.",
        "eyebrow": "Interior design · Mumbai",
        "lead": "Our Mumbai studio is in Khar West. From here we design homes, clinics, offices and shops across "
                "the city, from Lower Parel and Kemps Corner to Andheri, Mulund, Thane and Navi Mumbai.",
        "service": "Interior design", "area": ["Mumbai", "Thane", "Navi Mumbai"], "office": MUMBAI,
        "show": {"category": ["interior"], "region": ["Mumbai"]},
        "what": [
            ("Homes", "Flats from 1BHK to 4BHK, new or being renovated. Most Mumbai homes are compact, so we plan "
                      "storage, daylight and movement first, and choose finishes after."),
            ("Clinics", "Dental clinics, a physiotherapy centre and a homoeopathic clinic: rooms that work for "
                        "doctors and feel calm for patients."),
            ("Offices and shops", "Workplaces, consulting rooms and retail showrooms, planned around how the "
                                  "people inside actually work."),
        ],
        "read": ("urban-voices/small-flats-feel-bigger/", "Small flats that feel bigger: design ideas for compact homes"),
        "faq": [
            ("Do you design clinics and offices, or only homes?",
             "Both. Along with flats, our Mumbai work includes dental clinics, a physiotherapy centre, a "
             "homoeopathic clinic, an office and a showroom. You can see them in the projects on this page."),
        ],
    },
    {
        "slug": "architects-in-ranchi",
        "change": ("bungalow-extension", "stages"),
        "nav": "Architecture, Ranchi",
        "h1": "Architects in Ranchi",
        "title": "Architects in Ranchi | Urban Arch Studio",
        "desc": "Architecture practice in Hinoo, Ranchi. Apartment buildings, bungalows, facades and community buildings in Ranchi and across Jharkhand.",
        "eyebrow": "Architecture · Ranchi and Jharkhand",
        "lead": "Our Ranchi studio is in Hinoo. We design apartment buildings and bungalows across the city, "
                "and community buildings for a new township near Khunti.",
        "service": "Architecture", "area": ["Ranchi", "Jharkhand"], "office": RANCHI,
        "show": {"category": ["architecture"], "region": ["Ranchi", "Rest of Jharkhand"]},
        "what": [
            ("Apartment buildings", "Apartment buildings in Tupudana, Morabadi, Kathal More, North Office Para "
                                    "and other parts of Ranchi, planned for cross ventilation, daylight and parking."),
            ("Bungalows", "New bungalows and extensions to existing homes, designed for the family and the site."),
            ("Facades and community buildings", "A new facade and roof terrace for a mixed-use building in Chutia, "
                                                "and a community centre and a temple for Rameshwaram Village near Khunti."),
        ],
        "read": ("urban-voices/cooling-homes-without-ac/", "Cooling homes without AC: lessons from the way India used to build"),
        "faq": [
            ("Do you work outside Ranchi?",
             "Yes. Along with Ranchi, we have designed buildings in Khunti and other parts of Jharkhand, and in "
             "other states."),
        ],
    },
    {
        "slug": "interior-designers-in-ranchi",
        "change": ("bedroom-hinoo", "stages"),
        "nav": "Interior design, Ranchi",
        "h1": "Interior designers in Ranchi",
        "title": "Interior Designers in Ranchi | Urban Arch Studio",
        "desc": "Interior design in Ranchi and Jharkhand: 2BHK and 3BHK homes, bungalows, offices, a restaurant and residential lobbies. Studio in Hinoo, Ranchi.",
        "eyebrow": "Interior design · Ranchi and Jharkhand",
        "lead": "From our studio in Hinoo we design interiors for homes, offices, shops and restaurants in Ranchi, "
                "and for homes in Jamshedpur, Bokaro and Deoghar.",
        "service": "Interior design", "area": ["Ranchi", "Jharkhand"], "office": RANCHI,
        "show": {"category": ["interior"], "region": ["Ranchi", "Rest of Jharkhand"]},
        "what": [
            ("Homes", "2BHK and 3BHK flats, single rooms and bungalow interiors, planned around the way the "
                      "family lives."),
            ("Restaurants, shops and offices", "A restaurant on Airport Road, a pharmacy and offices, where the "
                                               "layout has to work for staff as well as visitors."),
            ("Lobbies and shared spaces", "Entrance lobbies for residential buildings, designed together with "
                                          "the building and its landscape."),
        ],
        "read": ("urban-voices/small-flats-feel-bigger/", "Small flats that feel bigger: design ideas for compact homes"),
        "faq": [
            ("Do you also design the building?",
             "Yes. We are architects as well as interior designers, so we can design the building, its interiors "
             "and its landscape together. See our page on architects in Ranchi."),
        ],
    },
    {
        "slug": "landscape-design",
        "nav": "Landscape design",
        "h1": "Landscape design",
        "title": "Landscape Architects in Ranchi | Urban Arch Studio",
        "desc": "Landscape design for residential projects in Ranchi, a farmhouse in Telangana, and gates for a college and a school. Studios in Ranchi and Mumbai.",
        "eyebrow": "Landscape design",
        "lead": "We design the outdoor spaces around buildings: gardens for residential buildings, a farmhouse "
                "landscape, and entrance gates for a college and a school in Ranchi.",
        "service": "Landscape design", "area": ["Ranchi", "Jharkhand", "India"], "office": RANCHI,
        "show": {"category": ["landscape"]},
        "what": [
            ("Residential landscapes", "Gardens, play areas, pools, jogging tracks and seating courts for "
                                       "residential projects in Kathal More, Ranchi, planned together with the buildings."),
            ("Farmhouses", "A planting plan for a farmhouse of about 2.5 acres in Telangana, with fruit, flowering "
                           "and shade trees grouped around the house."),
            ("Gates and entrances", "Entrance gates for a college and a school in Ranchi: the first thing people "
                                    "see of the campus."),
        ],
        "read": ("urban-voices/ranchi-lakes-public-space/", "Ranchi's lakes: from city backyards to the city's front porch"),
        "faq": [
            ("Can you design the landscape for a building someone else designed?",
             "Yes. Tell us about the building and the site, and send us the drawings you have."),
        ],
    },
    {
        "slug": "urban-design-and-master-planning",
        "nav": "Urban design and planning",
        "h1": "Urban design and master planning",
        "title": "Master Planning in Jharkhand | Urban Arch Studio",
        "desc": "Plotted developments near Khunti, Jharkhand, including Rameshwaram Village: roads, plots, green spaces, a community centre and a temple.",
        "eyebrow": "Urban design and master planning",
        "lead": "We plan plotted developments near Khunti in Jharkhand: the roads, plots, open spaces and the "
                "buildings that everyone shares.",
        "service": "Urban design and master planning", "area": ["Jharkhand", "India"], "office": RANCHI,
        "show": {"category": ["urban"]},
        "what": [
            ("Plotted developments", "Rameshwaram Village (about 24 acres), Rameshwaram Vatika (about 11 acres) and "
                                     "Rameshwaram Gardens (about 5.25 acres) near Khunti: tree-lined roads, residential "
                                     "plots and green open spaces."),
            ("Shared buildings", "At Rameshwaram Village we also designed the community centre and the temple, "
                                 "so the place has a centre from the start."),
            ("Research-led planning", "Sonali, one of our founders, is an urban researcher with a Master's in "
                                      "Urban Design from Oxford Brookes University."),
        ],
        "read": ("urban-voices/walkable-mumbai-streets/", None),
        "faq": [
            ("Can you plan a development on land we already own?",
             "Yes. Send us the land details and any survey you have, and we will tell you how we would start."),
        ],
    },
]

# Questions every service page answers (after the page's own question).
COMMON_FAQ = [
    ("Where have you worked?", "{places}"),
    ("Can I follow my project online?",
     "Yes. Every client gets their own login on our website, with the project timeline, site progress photos, "
     "drawings, the bill of quantities and the payment schedule in one place."),
    ("How do I start?",
     "Call us on +91 98698 25589 or +91 88792 62505, or fill in the form on our contact page. Tell us what you "
     "have in mind and where, and we will get back to you."),
]

HOW_WE_WORK = [
    ("Clarity", "Clear plans, clear drawings and clear numbers, so you always know what is being built and what it costs."),
    ("Craftsmanship", "Careful detailing and regular site visits, so the finished space matches the design."),
    ("Collaboration", "Your aspirations and context lead the design. You can follow the whole project in your own client login."),
]


def picks(page, projects):
    show = page["show"]
    return [p for p in projects
            if p["category"] in show["category"] and ("region" not in show or p.get("region") in show["region"])]


def places(ps):
    """Place names from the projects' locations, most projects first: 'Goregaon West, Mulund West and Thane'."""
    count = {}
    for p in ps:
        loc = str(p.get("location") or "")
        name = loc.split(",")[0].strip()
        if not name or name.lower() in ("mumbai", "ranchi"):
            continue
        count[name] = count.get(name, 0) + 1
    names = sorted(count, key=lambda n: -count[n])
    return names


def join(names):
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def blog_title(path):
    """The title of a published Urban Voices post, or None if the post is not published."""
    f = ROOT / path / "index.html"
    if not f.exists():
        return None
    m = re.search(r"<h1[^>]*>(.*?)</h1>", f.read_text(encoding="utf-8"), re.S)
    return html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip() if m else None


def change_block(page, projects):
    """One before / after slider or set of stages, with the project's name and place."""
    pid, kind = page.get("change") or ("", "")
    p = next((p for p in projects if p["id"] == pid), None)
    if not p or not p.get("stages" if kind == "stages" else "beforeAfter"):
        return ""
    import build_project_pages as pages
    if kind == "stages":
        title, box = "How it was built", f'<div class="ba-set st-set">{pages.stage_view(p)}</div>'
    else:
        x = p["beforeAfter"][0]
        title, box = "Before and after", f'<div class="ba-set"><div class="ba-grid">{pages.slider(p, x, lazy=True)}</div></div>'
    where = ", ".join(x for x in (p["title"], p.get("location"))
                      if x and not (x is p.get("location") and x.split(",")[0].lower() in p["title"].lower()))
    return f"""    <section class="section sv-block">
      <div class="container sv-split">
        <div class="tr-info"><h2>{title}</h2><p>{esc(where)}</p><a href="projects/{p["id"]}/">See the project</a></div>
        <div>
          {box}
          <p class="tr-links"><a href="before-after/">More before and after photos</a></p>
        </div>
      </div>
    </section>

"""


def card(p, eager=False):
    meta = " · ".join(x for x in (p.get("type"), p.get("location"), p.get("status")) if x)
    src = (p.get("thumbs") or p.get("images") or [""])[0]  # the small copy (thumbs/) when there is one
    img = (f'<img src="{esc(src)}" alt="{esc(p["title"])}" loading="{"eager" if eager else "lazy"}" decoding="async">'
           if src else "")
    return (f'        <a class="sv-card" href="projects/{p["id"]}/">\n'
            f'          <div class="sv-media">{img}</div>\n'
            f'          <h3>{esc(p["title"])}</h3>\n'
            f'          <p>{esc(meta)}</p>\n'
            f'        </a>')


def head(title, desc, url, image, ld, base):
    ld_html = "".join(f'  <script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>\n' for x in ld)
    return f"""<!doctype html>
{MARK}
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="{base}">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Urban Arch Studio">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(desc)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{esc(image)}">
  <meta property="og:locale" content="en_IN">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@UrbanArchStudio">
{ld_html}"""


def head_end(css_attr):
    return f"""  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Epilogue:wght@300;400;500;600&family=Roboto:wght@300;400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
  <script>try{{var t=localStorage.getItem('uas-theme');if(t)document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
  <link rel="stylesheet" {css_attr}>
  <link rel="stylesheet" href="{CSS}">
  <link rel="icon" href="assets/favicon.svg?v=2" type="image/svg+xml">
  <script src="/analytics.js?v=5"></script>
  <script src="/whatsapp.js?v=2" defer></script>
  <script src="/phone-bar.js?v=2" defer></script>
</head>
<body>
"""


def breadcrumbs(*items):
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(items)]}


def render_page(page, projects, chrome_parts):
    header, footer, css_attr, js_attr = chrome_parts
    header = header.replace(' class="active"', "")
    url = f"{SITE}/services/{page['slug']}/"
    ps = picks(page, projects)
    shown = ps[:MAX_PROJECTS]
    where = places(ps)
    image = f"{SITE}/{shown[0]['images'][0]}" if shown and shown[0].get("images") else f"{SITE}/assets/og-image.jpg"

    faq = list(page["faq"])
    for q, a in COMMON_FAQ:
        if a == "{places}":
            if not where:
                continue
            a = (f"Our {page['service'].lower()} projects so far are in {join(where[:12])}. "
                 f"We are happy to talk about projects in other places too.")
        faq.append((q, a))

    office = page["office"]
    ld = [
        {"@context": "https://schema.org", "@type": "Service", "name": page["h1"], "serviceType": page["service"],
         "description": page["desc"], "url": url,
         "provider": {"@type": "ProfessionalService", "@id": f"{SITE}/#studio", "name": "Urban Arch Studio",
                      "url": f"{SITE}/"},
         "areaServed": [{"@type": "Place", "name": a} for a in page["area"]]},
        breadcrumbs(("Home", f"{SITE}/"), ("Services", f"{SITE}/services/"), (page["h1"], url)),
        {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]},
    ]

    what = "\n".join(f'          <li><h3>{esc(t)}</h3><p>{esc(d)}</p></li>' for t, d in page["what"])
    how = "\n".join(f'          <li><h3>{esc(t)}</h3><p>{esc(d)}</p></li>' for t, d in HOW_WE_WORK)
    cards = "\n".join(card(p, i < 3) for i, p in enumerate(shown))
    more = (f'\n      <p class="sv-all"><a href="projects.html#{page["show"]["category"][0]}">All {len(ps)} '
            f'projects <i class="fa-solid fa-arrow-right"></i></a></p>' if len(ps) > len(shown) else "")
    faq_html = "\n".join(f'        <details class="sv-q"><summary>{esc(q)}<i class="fa-solid fa-plus" aria-hidden="true"></i></summary>'
                         f'<p>{esc(a)}</p></details>' for q, a in faq)
    read_path, _ = page["read"]
    read_title = blog_title(read_path)
    read = (f'\n        <p class="sv-read">From our journal: <a href="{read_path}">{esc(read_title)}</a></p>'
            if read_title else "")
    others = "\n".join(f'        <li><a href="services/{o["slug"]}/">{esc(o["h1"])}</a></li>'
                       for o in PAGES if o is not page)
    count_line = f"{len(ps)} project{'s' if len(ps) != 1 else ''}"

    change = change_block(page, projects)
    ba_js, end = "", head_end(css_attr)
    if change:
        import build_project_pages as pages
        ba_js = "\n  " + pages.BA_JS
        end = end.replace('  <link rel="icon"', f'  {pages.BA_CSS}\n  <link rel="icon"', 1)
    body = f"""
  {header}

  <main class="sv">
    <section class="page-head plain">
      <div class="container">
        <p class="crumbs"><a href="index.html">Home</a> / <a href="services/">Services</a> / {esc(page['h1'])}</p>
        <p class="eyebrow">{esc(page['eyebrow'])}</p>
        <h1>{esc(page['h1'])}</h1>
        <p class="sv-lead">{esc(page['lead'])}</p>
        <p class="sv-facts">Founded in 2018 by architects Utkarsh and Sonali · Studios in Mumbai and Ranchi · {count_line} on this page</p>
      </div>
    </section>

    <section class="section sv-block">
      <div class="container sv-split">
        <h2>What we design</h2>
        <ul class="sv-list">
{what}
        </ul>
      </div>
    </section>

{change}    <section class="section sv-block">
      <div class="container sv-head">
        <h2>Our work</h2>
      </div>
      <div class="container sv-grid">
{cards}
      </div>{more}
    </section>

    <section class="section sv-block">
      <div class="container sv-split">
        <h2>How we work</h2>
        <ul class="sv-list">
{how}
        </ul>
      </div>
    </section>

    <section class="section sv-block">
      <div class="container sv-split">
        <h2>Questions</h2>
        <div class="sv-faq">
{faq_html}{read}
        </div>
      </div>
    </section>

    <section class="section sv-block">
      <div class="container sv-split">
        <h2>Talk to us</h2>
        <div class="sv-contact">
          <p>{esc(office['name'].capitalize())}: {esc(office['address'])}</p>
          <p><a href="tel:+919869825589">+91 98698 25589</a> · <a href="tel:+918879262505">+91 88792 62505</a></p>
          <a class="btn" href="contact.html">Start a project</a>
        </div>
      </div>
    </section>

    <nav class="section sv-block sv-others" aria-label="Other services">
      <div class="container sv-split">
        <h2>Other services</h2>
        <ul>
{others}
        </ul>
      </div>
    </nav>
  </main>

  {footer}

  <script {js_attr}></script>{ba_js}
</body>
</html>
"""
    return head(page["title"], page["desc"], url, image, ld, "../../") + end + body


def render_index(projects, chrome_parts):
    header, footer, css_attr, js_attr = chrome_parts
    header = header.replace(' class="active"', "")
    url = f"{SITE}/services/"
    title = "Services | Urban Arch Studio, Mumbai and Ranchi"
    desc = "Architecture, interior design, landscape and master planning from Urban Arch Studio's studios in Mumbai and Ranchi."
    items = []
    for i, page in enumerate(PAGES):
        ps = picks(page, projects)
        cover = next((p for p in ps if p.get("images")), None)
        img = (f'<img src="{esc((cover.get("thumbs") or cover["images"])[0])}" alt="{esc(page["h1"])}" loading="{"eager" if i < 3 else "lazy"}" decoding="async">'
               if cover else "")
        items.append(f'        <a class="sv-card" href="services/{page["slug"]}/">\n'
                     f'          <div class="sv-media">{img}</div>\n'
                     f'          <h3>{esc(page["h1"])}</h3>\n'
                     f'          <p>{esc(page["lead"])}</p>\n'
                     f'        </a>')
    ld = [breadcrumbs(("Home", f"{SITE}/"), ("Services", url)),
          {"@context": "https://schema.org", "@type": "ItemList", "itemListElement": [
              {"@type": "ListItem", "position": i + 1, "name": p["h1"], "url": f"{SITE}/services/{p['slug']}/"}
              for i, p in enumerate(PAGES)]}]
    cards = "\n".join(items)
    body = f"""
  {header}

  <main class="sv">
    <section class="page-head plain">
      <div class="container">
        <p class="crumbs"><a href="index.html">Home</a> / Services</p>
        <h1>Services</h1>
        <p class="sv-lead">We design buildings, interiors, landscapes and plotted developments from our studios in Mumbai and Ranchi.</p>
      </div>
    </section>
    <section class="section sv-block">
      <div class="container sv-grid">
{cards}
      </div>
    </section>
  </main>

  {footer}

  <script {js_attr}></script>
</body>
</html>
"""
    return head(title, desc, url, f"{SITE}/assets/og-image.jpg", ld, "../") + head_end(css_attr) + body


def write(f, text):
    if f.exists() and f.read_text(encoding="utf-8") == text:
        return False
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, encoding="utf-8", newline="\n")
    return True


def build(projects=None, chrome_parts=None):
    """Writes the pages; returns [(site path, changed?)] for the sitemap."""
    import build_project_pages as bp
    if projects is None:
        projects = bp.site_order(bp.load_projects())
    if chrome_parts is None:
        chrome_parts = bp.chrome()
    out = [("/services/", write(OUT / "index.html", render_index(projects, chrome_parts)))]
    for page in PAGES:
        changed = write(OUT / page["slug"] / "index.html", render_page(page, projects, chrome_parts))
        out.append((f"/services/{page['slug']}/", changed))
    keep = {p["slug"] for p in PAGES}
    for d in OUT.iterdir():  # pages of services taken out of PAGES (only folders this tool made)
        idx = d / "index.html"
        if d.is_dir() and d.name not in keep and idx.exists() and MARK in idx.read_text(encoding="utf-8"):
            shutil.rmtree(d)
    print(f"Service pages: {len(PAGES)} ({sum(c for _, c in out)} new or updated).")
    return out


if __name__ == "__main__":
    import build_project_pages
    build_project_pages.build()  # runs build() above and rewrites sitemap.xml with these pages in it

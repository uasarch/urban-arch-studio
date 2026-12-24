"""Build the "Before and after" page: every slider and every set of stages, with links to the projects.

It writes before-after/index.html (https://urbanarchstudio.in/before-after/). The photos come from
project-photos/<project>/before-after/ and /stages/, so a new pair or stage shows here by itself.
build_project_pages.py runs this at its end and puts the page in sitemap.xml.
"""
import re

import build_project_pages as pages
import build_service_pages as services

SITE = pages.SITE
MARK = "<!-- built by tools/build_before_after.py -->"
KINDS = [("homes", "Homes"), ("clinics", "Clinics and offices"), ("buildings", "Buildings")]
INTRO = "The same rooms and buildings before the work and after it. Drag across a photo to see the change."
esc = pages.esc


def kind(p):
    if p["category"] == "architecture":
        return "buildings"
    return "clinics" if re.search("clinic|office", p.get("type") or "", re.I) else "homes"


def item(p):
    parts = []
    if p.get("stages"):
        parts.append(f'          <div class="ba-set st-set">{pages.stage_view(p)}</div>')
    if p.get("beforeAfter"):
        figs = "\n".join("            " + pages.slider(p, x, lazy=True) for x in p["beforeAfter"])
        parts.append(f'          <div class="ba-set"><div class="ba-grid">\n{figs}\n          </div></div>')
    meta = " · ".join(x for x in (p.get("type"), p.get("location"), p.get("area")) if x)
    body = "\n".join(parts)
    return f"""      <article class="tr-item" data-kind="{kind(p)}">
        <div class="tr-info">
          <h2>{esc(p["title"])}</h2>
          <p>{esc(meta)}</p>
          <a href="projects/{p["id"]}/">See the project</a>
        </div>
        <div class="tr-photos">
{body}
        </div>
      </article>"""


def build(projects, chrome_parts):
    """Returns [(path, changed)] for the sitemap."""
    header, footer, css_attr, js_attr = chrome_parts
    header = header.replace(' class="active"', "")
    show = [p for p in projects if p.get("stages") or p.get("beforeAfter")]
    if not show:
        return []
    url = f"{SITE}/before-after/"
    title = "Before and After: Homes, Clinics and Buildings | Urban Arch Studio"
    desc = ("Before and after photos of homes, clinics and buildings by Urban Arch Studio in Mumbai and Ranchi, "
            "with the stages of the work on site.")
    first = next((p for p in show if p.get("beforeAfter")), None)
    image = f"{SITE}/{first['beforeAfter'][0]['after']}" if first else f"{SITE}/assets/og-image.jpg"
    ld = [services.breadcrumbs(("Home", f"{SITE}/"), ("Projects", f"{SITE}/projects.html"), ("Before and after", url))]
    have = {kind(p) for p in show}
    buttons = "".join(f'<button type="button" class="filter{" active" if k == "all" else ""}" data-tr="{k}"'
                      f' aria-pressed="{"true" if k == "all" else "false"}">{label}</button>'
                      for k, label in [("all", "All")] + [x for x in KINDS if x[0] in have])
    items = "\n".join(item(p) for p in show)
    css = services.head_end(css_attr).replace('  <link rel="icon"', f'  {pages.BA_CSS}\n  <link rel="icon"', 1)
    page = services.head(title, desc, url, image, ld, "../").replace(services.MARK, MARK) + css + f"""
  {header}

  <main class="sv">
    <section class="page-head plain">
      <div class="container">
        <p class="crumbs"><a href="index.html">Home</a> / <a href="projects.html">Projects</a> / Before and after</p>
        <h1>Before and after</h1>
        <p class="sv-lead">{INTRO}</p>
      </div>
    </section>

    <section class="tr-page">
      <div class="container">
        <div class="filters tr-filters" role="group" aria-label="Show">{buttons}</div>
{items}
        <p class="tr-links"><a href="projects.html">All projects</a><a href="contact.html">Start a project</a></p>
      </div>
    </section>
  </main>

  {footer}

  <script {js_attr}></script>
  {pages.BA_JS}
</body>
</html>
"""
    f = pages.ROOT / "before-after" / "index.html"
    changed = not f.exists() or f.read_text(encoding="utf-8") != page
    if changed:
        f.parent.mkdir(exist_ok=True)
        f.write_text(page, encoding="utf-8", newline="\n")
    return [("/before-after/", changed)]

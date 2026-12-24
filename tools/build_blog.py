"""Build the Urban Voices blog from the folders in blog-posts/.

Each folder in blog-posts/ is one post:
  blog-posts/<post>/post.txt        the post: details at the top, then a line "---", then the text
  blog-posts/<post>/01.jpg, 02.jpg  its photos; 01 is the cover (optional)

It writes
  urban-voices/index.html           https://urbanarchstudio.in/urban-voices/   (all posts, newest first)
  urban-voices/<post>/index.html    one page per post
and adds an "Urban Voices" tab to the site's menu while there is at least one published post.
Folders starting with "_" (like _example) and posts with "Draft: yes" are not published.
At the end it rebuilds the project pages and the sitemap (tools/build_project_pages.py).

The blog goes live only once LAUNCH_AT posts are ready. Until then a normal run hides it (no pages,
no menu tab), so another "push it" cannot publish it early. To look at it on this computer first:
  python tools/build_blog.py --preview     (build it anyway; run without --preview before pushing)

Usage (from the website folder):  python tools/build_blog.py
"""
import datetime
import html
import json
import re
import shutil
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # no __pycache__ folder in the website
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_project_pages  # noqa: E402  (shared header/footer, and it writes the sitemap)

ROOT = Path(__file__).resolve().parent.parent
POSTS = ROOT / "blog-posts"
OUT = ROOT / "urban-voices"
ORIGINALS = ROOT.parent / "blog-photos-originals"
SITE = "https://urbanarchstudio.in"
MARK = "<!-- built by tools/build_blog.py -->"
NAV_PAGES = ["index.html", "projects.html", "about.html", "contact.html", "portal.html", "admin.html"]
NAV_LINK = '<a href="urban-voices/">Urban Voices</a>'
IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".webp"}
MAX_SIDE, MAX_BYTES = 2400, 1_200_000
TYPES = {"article": "Article", "we liked this": "We liked this"}
LAUNCH_AT = 4  # the user decided to launch Urban Voices with 4 posts (2026-12-02)
INTRO = ("Ideas on architecture, interiors, landscape and the cities we design for, "
         "from the Urban Arch Studio team, and the work by others that we liked.")

esc = lambda s: html.escape(str(s or ""), quote=True)


def slug(text):
    s = str(text).lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


# ---------- reading posts ----------

def read_post(folder, problems):
    path = folder / "post.txt"
    raw = path.read_text(encoding="utf-8-sig")
    head, sep, body = raw.partition("\n---")
    if not sep:
        problems.append(f"{folder.name}: post.txt needs a line '---' between the details and the text")
        return None
    body = body.split("\n", 1)[1] if "\n" in body else ""
    p = {"folder": folder.name}
    for n, line in enumerate(head.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            problems.append(f"{folder.name}/post.txt line {n}: no colon, ignored")
            continue
        k, v = (x.strip() for x in line.split(":", 1))
        p[k.lower()] = v
    if p.get("draft", "").lower() in ("yes", "y", "true", "1"):
        return None
    if not p.get("title"):
        problems.append(f"{folder.name}: needs a Title, skipped")
        return None
    try:
        p["date_obj"] = datetime.date.fromisoformat(p.get("date", ""))
    except ValueError:
        problems.append(f"{folder.name}: Date '{p.get('date', '')}' should look like 2026-12-02, skipped")
        return None
    t = TYPES.get(p.get("type", "article").lower())
    if not t:
        problems.append(f"{folder.name}: Type should be Article or We liked this; Article used")
        t = "Article"
    p["type"] = t
    if t == "We liked this" and not p.get("link"):
        problems.append(f"{folder.name}: a 'We liked this' post needs a Link to the original")
    p["id"] = slug(p.get("address") or folder.name)
    p["tags"] = [x.strip() for x in p.get("tags", "").split(",") if x.strip()]
    p["photos"] = sorted((f for f in folder.iterdir() if f.suffix.lower() in IMAGE_TYPES),
                         key=lambda f: [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", f.stem)])
    p["body"] = body.strip()
    return p


def shrink_photos(folder):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return
    for f in list(folder.iterdir()):
        if f.suffix.lower() not in IMAGE_TYPES:
            continue
        with Image.open(f) as im:
            if max(im.size) <= MAX_SIDE and f.stat().st_size <= MAX_BYTES and f.suffix.lower() != ".png":
                continue
            backup = ORIGINALS / folder.name / f.name
            backup.parent.mkdir(parents=True, exist_ok=True)
            if not backup.exists():
                shutil.copy2(f, backup)
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((MAX_SIDE, MAX_SIDE))
            out = f.with_suffix(".jpg")
            im.save(out, "JPEG", quality=82, optimize=True, progressive=True)
        if out != f:
            f.unlink()


# ---------- the text: a few simple rules ----------

def inline(text):
    """**bold**, [words](https://link) and bare https:// links."""
    out, pos = [], 0
    pattern = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)|(https?://[^\s<>()]+[^\s<>().,;:!?'\"])|\*\*(.+?)\*\*")
    for m in pattern.finditer(text):
        out.append(esc(text[pos:m.start()]))
        if m.group(1):
            out.append(f'<a href="{esc(m.group(2))}" target="_blank" rel="noopener">{esc(m.group(1))}</a>')
        elif m.group(3):
            out.append(f'<a href="{esc(m.group(3))}" target="_blank" rel="noopener">{esc(m.group(3))}</a>')
        else:
            out.append(f"<strong>{esc(m.group(4))}</strong>")
        pos = m.end()
    out.append(esc(text[pos:]))
    return "".join(out)


def youtube_id(url):
    m = re.search(r"(?:youtu\.be/|youtube\.com/(?:watch\?v=|shorts/|embed/))([\w-]{11})", url)
    return m.group(1) if m else None


def body_html(p, problems):
    photos = {int(re.match(r"\d+", f.stem).group()): f for f in p["photos"] if re.match(r"\d+", f.stem)}
    blocks, out = re.split(r"\n\s*\n", p["body"]), []
    for block in blocks:
        lines = [l.rstrip() for l in block.strip().splitlines() if l.strip()]
        if not lines:
            continue
        first = lines[0].strip()
        m_photo = re.fullmatch(r"photo\s*(\d+)\s*(?::\s*(.*))?", first, re.I)
        m_slider = re.fullmatch(r"slider\s*:\s*([\w-]+)(?:\s+(\d+))?\s*(?::\s*(.*))?", first, re.I)
        m_video = re.fullmatch(r"video\s*:\s*(\S+)", first, re.I)
        if m_photo and len(lines) == 1:
            n, cap = int(m_photo.group(1)), (m_photo.group(2) or "").strip()
            f = photos.get(n)
            if not f:
                problems.append(f"{p['folder']}: 'Photo {n}' but there is no photo {n:02d}")
                continue
            alt = cap or f"{p['title']}: photo {n}"
            out.append(f'<figure class="bp-fig"><img src="blog-posts/{esc(p["folder"])}/{esc(f.name)}" alt="{esc(alt)}" loading="lazy" decoding="async">'
                       + (f"<figcaption>{inline(cap)}</figcaption>" if cap else "") + "</figure>")
        elif m_slider and len(lines) == 1:  # a project's before / after slider
            pid, n, cap = m_slider.group(1).lower(), int(m_slider.group(2) or 1), (m_slider.group(3) or "").strip()
            proj = next((x for x in build_project_pages.load_projects() if x["id"] == pid), None)
            pairs = (proj or {}).get("beforeAfter") or []
            if not 1 <= n <= len(pairs):
                problems.append(f"{p['folder']}: 'Slider: {pid} {n}' but that project has no such before and after photos")
                continue
            out.append(f'<div class="ba-set"><div class="ba-grid">{build_project_pages.slider(proj, pairs[n - 1], True, inline(cap))}</div></div>')
        elif m_video and len(lines) == 1:
            url, vid = m_video.group(1), youtube_id(m_video.group(1))
            if vid:
                out.append(f'<div class="bp-video"><iframe src="https://www.youtube-nocookie.com/embed/{vid}" title="Video" loading="lazy" allowfullscreen '
                           'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"></iframe></div>')
            else:
                out.append(f'<p><a class="bp-linkcard" href="{esc(url)}" target="_blank" rel="noopener">Watch the video <i class="fa-solid fa-arrow-up-right-from-square"></i></a></p>')
        elif first.startswith("## "):
            out.append(f"<h2>{inline(first[3:].strip())}</h2>")
            if len(lines) > 1:
                out.append(f"<p>{inline(' '.join(l.strip() for l in lines[1:]))}</p>")
        elif all(re.match(r"^\s*[-•]\s", l) for l in lines):
            items = "".join(f"<li>{inline(re.sub(r'^\s*[-•]\s+', '', l))}</li>" for l in lines)
            out.append(f"<ul>{items}</ul>")
        elif first.startswith(">"):
            out.append(f"<blockquote><p>{inline(' '.join(l.lstrip('> ').strip() for l in lines))}</p></blockquote>")
        else:
            out.append(f"<p>{inline(' '.join(l.strip() for l in lines))}</p>")
    return "\n".join(out)


def plain_text(p):
    t = re.sub(r"(?im)^\s*(photo\s*\d+.*|video\s*:.*|slider\s*:.*)$", "", p["body"])
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)
    return " ".join(re.sub(r"[#>*•]|^-\s", " ", t).split())


def summary(p):
    s = p.get("summary") or plain_text(p)
    s = " ".join(s.split())
    return s if len(s) <= 160 else s[:157].rsplit(" ", 1)[0].rstrip(",;:-–—") + "…"


def nice_date(d):
    return f"{d.day} {d.strftime('%B %Y')}"


def minutes(p):
    return max(1, round(len(plain_text(p).split()) / 200))


# ---------- pages ----------

def head_html(title, desc, url, image, og_type, ld, depth, extra_css=""):
    header, footer, css_attr, js_attr = build_project_pages.chrome()
    base = "../" * depth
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
  <meta property="og:type" content="{og_type}">
  <meta property="og:site_name" content="Urban Arch Studio">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(desc)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{esc(image)}">
  <meta property="og:locale" content="en_IN">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@UrbanArchStudio">
{ld_html}  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Epilogue:wght@300;400;500;600&family=Roboto:wght@300;400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
  <script>try{{var t=localStorage.getItem('uas-theme');if(t)document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
  <link rel="stylesheet" {css_attr}>
  <link rel="stylesheet" href="blog.css?v=1">
  <link rel="icon" href="assets/favicon.svg?v=2" type="image/svg+xml">
  <script src="/analytics.js?v=5"></script>
  <script src="/whatsapp.js?v=2" defer></script>
  <script src="/phone-bar.js?v=2" defer></script>
</head>
<body>

  {blog_header(header)}
""", footer, js_attr


def blog_header(header):
    """The site header with the Urban Voices tab highlighted instead of Projects."""
    header = header.replace('class="active"', "")
    if NAV_LINK not in header:
        header = header.replace('<a href="contact.html">', NAV_LINK + '\n      <a href="contact.html">', 1)
    return header.replace(NAV_LINK, '<a href="urban-voices/" class="active">Urban Voices</a>')


def cover_of(p):
    return f"blog-posts/{p['folder']}/{p['photos'][0].name}" if p["photos"] else None


def card(p, big=False):
    cov = cover_of(p)
    img = (f'<div class="bv-media"><img src="{esc(cov)}" alt="{esc(p["title"])}" loading="{"eager" if big else "lazy"}"></div>'
           if cov else '<div class="bv-media bv-noimg"><span>Urban Voices</span></div>')
    return f"""      <a class="bv-card{' bv-big' if big else ''}" href="urban-voices/{p['id']}/">
        {img}
        <div class="bv-text">
          <p class="bv-meta">{esc(p['type'])} · {nice_date(p['date_obj'])}</p>
          <h2>{esc(p['title'])}</h2>
          <p class="bv-sum">{esc(summary(p))}</p>
        </div>
      </a>"""


def render_index(posts):
    url = f"{SITE}/urban-voices/"
    title = "Urban Voices | Ideas on Architecture & Urban Design | Urban Arch Studio"
    image = f"{SITE}/{cover_of(posts[0])}" if posts and cover_of(posts[0]) else f"{SITE}/assets/og-image.jpg"
    ld = [{"@context": "https://schema.org", "@type": "Blog", "name": "Urban Voices", "url": url,
           "description": INTRO, "publisher": {"@id": f"{SITE}/#studio", "@type": "ProfessionalService", "name": "Urban Arch Studio"},
           "blogPost": [{"@type": "BlogPosting", "headline": p["title"], "url": f"{url}{p['id']}/",
                         "datePublished": p["date_obj"].isoformat()} for p in posts]}]
    top, footer, js_attr = head_html(title, INTRO, url, image, "website", ld, 1)
    cards = "\n".join(card(p, big=(k == 0)) for k, p in enumerate(posts))
    return top + f"""
  <main class="bv">
    <section class="page-head plain">
      <div class="container">
        <p class="crumbs"><a href="index.html">Home</a> / Urban Voices</p>
        <h1>Urban Voices</h1>
        <p class="bv-intro">{esc(INTRO)}</p>
      </div>
    </section>
    <section class="section">
      <div class="container bv-grid">
{cards}
      </div>
    </section>
  </main>

  {footer}

  <script {js_attr}></script>
</body>
</html>
"""


def render_post(p, prev_p, next_p, problems):
    url = f"{SITE}/urban-voices/{p['id']}/"
    desc = summary(p)
    cov = cover_of(p)
    image = f"{SITE}/{cov}" if cov else f"{SITE}/assets/og-image.jpg"
    author = p.get("author") or "Urban Arch Studio"
    ld = [{"@context": "https://schema.org", "@type": "BlogPosting", "headline": p["title"], "description": desc,
           "url": url, "mainEntityOfPage": url, "image": [image], "datePublished": p["date_obj"].isoformat(),
           "author": {"@type": "Organization" if author == "Urban Arch Studio" else "Person", "name": author},
           "publisher": {"@id": f"{SITE}/#studio", "@type": "ProfessionalService", "name": "Urban Arch Studio",
                         "logo": {"@type": "ImageObject", "url": f"{SITE}/assets/icon-512.png"}},
           **({"keywords": ", ".join(p["tags"])} if p["tags"] else {})},
          {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
              {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{SITE}/"},
              {"@type": "ListItem", "position": 2, "name": "Urban Voices", "item": f"{SITE}/urban-voices/"},
              {"@type": "ListItem", "position": 3, "name": p["title"], "item": url}]}]
    top, footer, js_attr = head_html(f"{p['title']} | Urban Voices | Urban Arch Studio", desc, url, image, "article", ld, 2)
    cover = (f'<figure class="bp-cover"><img src="{esc(cov)}" alt="{esc(p["title"])}" decoding="async"></figure>' if cov else "")
    source = ""
    if p["type"] == "We liked this" and p.get("link"):
        by = f" by {esc(p['source'])}" if p.get("source") else ""
        source = (f'<a class="bp-source" href="{esc(p["link"])}" target="_blank" rel="noopener">'
                  f'<span>The original{by}</span>Read or watch it on its own site <i class="fa-solid fa-arrow-up-right-from-square"></i></a>')
    tags = "".join(f"<li>{esc(t)}</li>" for t in p["tags"])
    share_url = url
    share = (f'<a href="https://www.linkedin.com/sharing/share-offsite/?url={share_url}" target="_blank" rel="noopener" aria-label="Share on LinkedIn"><i class="fa-brands fa-linkedin-in"></i></a>'
             f'<a href="https://wa.me/?text={html.escape(p["title"] + " " + share_url, quote=True)}" target="_blank" rel="noopener" aria-label="Share on WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>'
             f'<a href="https://x.com/intent/post?url={share_url}" target="_blank" rel="noopener" aria-label="Share on X"><i class="fa-brands fa-x-twitter"></i></a>')
    nav = ""
    if prev_p or next_p:
        nav = '<nav class="bp-more" aria-label="More posts">' + \
              (f'<a class="bp-prev" href="urban-voices/{prev_p["id"]}/"><span>Newer</span>{esc(prev_p["title"])}</a>' if prev_p else "<span></span>") + \
              '<a class="bp-all" href="urban-voices/">All posts</a>' + \
              (f'<a class="bp-next" href="urban-voices/{next_p["id"]}/"><span>Older</span>{esc(next_p["title"])}</a>' if next_p else "<span></span>") + "</nav>"
    body, ba_js = body_html(p, problems), ""
    if 'class="ba"' in body:
        top = top.replace('  <link rel="icon"', f"  {build_project_pages.BA_CSS}\n" + '  <link rel="icon"', 1)
        ba_js = "\n  " + build_project_pages.BA_JS
    return top + f"""
  <main class="bp">
    <article class="bp-article">
      <header class="bp-head">
        <p class="crumbs"><a href="index.html">Home</a> / <a href="urban-voices/">Urban Voices</a></p>
        <p class="bp-meta">{esc(p['type'])} · <time datetime="{p['date_obj'].isoformat()}">{nice_date(p['date_obj'])}</time> · {minutes(p)} min read</p>
        <h1>{esc(p['title'])}</h1>
        {f'<p class="bp-lead">{esc(p["summary"])}</p>' if p.get("summary") else ""}
        <p class="bp-author">By {esc(author)}</p>
      </header>
      {cover}
      <div class="bp-body">
{body}
        {source}
      </div>
      <footer class="bp-foot">
        {f'<ul class="bp-tags">{tags}</ul>' if tags else ""}
        <div class="bp-share"><span>Share</span>{share}</div>
        <p class="bp-cta"><a href="contact.html">Talk to us about your project <i class="fa-solid fa-arrow-right"></i></a></p>
      </footer>
    </article>
    {nav}
  </main>

  {footer}

  <script {js_attr}></script>{ba_js}
</body>
</html>
"""


# ---------- the menu tab ----------

def set_nav(show):
    """Add or remove the Urban Voices tab in the menu of the main pages."""
    changed = []
    for name in NAV_PAGES:
        f = ROOT / name
        if not f.exists():
            continue
        s = f.read_text(encoding="utf-8")
        new = s
        if show and NAV_LINK not in s and 'href="urban-voices/"' not in s:
            new = re.sub(r'(\n(\s*)<a href="contact\.html"[^>]*>Contact Us</a>)',
                         lambda m: f"\n{m.group(2)}{NAV_LINK}{m.group(1)}", s, count=1)
        if not show:
            new = re.sub(r'\n\s*<a href="urban-voices/"[^>]*>Urban Voices</a>', "", s)
        if new != s:
            f.write_text(new, encoding="utf-8")
            changed.append(name)
    return changed


def build():
    problems = []
    posts = []
    if POSTS.exists():
        for d in sorted(POSTS.iterdir()):
            if d.is_dir() and not d.name.startswith((".", "_")) and (d / "post.txt").exists():
                shrink_photos(d)
                p = read_post(d, problems)
                if p:
                    posts.append(p)
    ids = [p["id"] for p in posts]
    for dup in {i for i in ids if ids.count(i) > 1}:
        problems.append(f"two posts share the address '{dup}'; give one an 'Address:' line")
    posts.sort(key=lambda p: (p["date_obj"], p["folder"]), reverse=True)
    ready = len(posts)
    preview = "--preview" in sys.argv
    if ready < LAUNCH_AT and not preview:
        posts = []  # not launched yet: keep the blog off the site

    written = set()
    if posts:
        OUT.mkdir(exist_ok=True)
        pages = {OUT / "index.html": render_index(posts)}
        for k, p in enumerate(posts):
            prev_p = posts[k - 1] if k > 0 else None
            next_p = posts[k + 1] if k + 1 < len(posts) else None
            pages[OUT / p["id"] / "index.html"] = render_post(p, prev_p, next_p, problems)
        for f, page in pages.items():
            written.add(f.parent)
            f.parent.mkdir(exist_ok=True)
            if not f.exists() or f.read_text(encoding="utf-8") != page:
                f.write_text(page, encoding="utf-8", newline="\n")
    # pages of deleted or unpublished posts (only what this tool made)
    if OUT.exists():
        for d in [*OUT.iterdir(), OUT]:
            idx = d / "index.html" if d.is_dir() else None
            if idx and d not in written and idx.exists() and MARK in idx.read_text(encoding="utf-8"):
                idx.unlink() if d == OUT else shutil.rmtree(d)
        if OUT.exists() and not any(OUT.iterdir()):
            OUT.rmdir()

    nav = set_nav(bool(posts))
    if ready < LAUNCH_AT:
        state = "PREVIEW ONLY, run again without --preview before pushing" if preview else "hidden until launch"
        print(f"Urban Voices: {ready} of {LAUNCH_AT} posts ready; {state}.")
    else:
        print(f"Urban Voices: {len(posts)} published post(s).")
    if nav:
        print("  Menu tab " + ("added" if posts else "removed") + ".")
    for t in problems:
        print("  Check:", t)
    build_project_pages.build()  # project pages copy the menu; the sitemap lists the posts
    return posts


def blog_urls():
    """For the sitemap: the blog's addresses and dates, newest first."""
    out = []
    if not OUT.exists() or not (OUT / "index.html").exists():
        return out
    out.append(("/urban-voices/", None))
    for d in OUT.iterdir():
        idx = d / "index.html"
        if d.is_dir() and idx.exists():
            m = re.search(r'<time datetime="([\d-]+)"', idx.read_text(encoding="utf-8"))
            out.append((f"/urban-voices/{d.name}/", m.group(1) if m else None))
    return out


if __name__ == "__main__":
    build()

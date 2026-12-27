"""Build the Option B project list from the folders in project-photos/.

Each folder in project-photos/ is one project:
  project-photos/<folder>/info.txt         the project's text (title, location, year, ...)
  project-photos/<folder>/01.jpg, 02.jpg   its photos, shown in file-name order; 01 is the cover
  project-photos/<folder>/before-after/    pairs for the before / after slider (optional), named after
                                           the room: 1-living-room-before.jpg + 1-living-room-after.jpg;
                                           with 1-living-room-render.jpg too, it gets two handles;
                                           with 1-living-room-night.jpg, a button for the night view
  project-photos/<folder>/renders/         pairs of a 3D render and a photo of the same view (optional):
                                           1-work-area-render.jpg + 1-work-area-photo.jpg
  project-photos/<folder>/stages/          one view as it was built (optional), in order, named
                                           number-year-month-stage: 1-2021-03-empty-land.jpg
  project-photos/<folder>/plan/            photos that are only shown in the floor plan (optional), named
                                           after the room: kitchen-1.jpg; tools/plans/ says where they go

* A new folder (with an info.txt) adds a new project; deleting a folder removes that project.
* A project whose folder has no photos keeps the photos it already had on the site.
* Editing info.txt (even the title) updates that project; the folder name is what links them,
  so don't rename a folder that has no photos of its own yet.

Usage (from the website folder):
  python tools/update_project_photos.py            update the site from the folders
  python tools/update_project_photos.py --export   write info.txt into every folder from the
                                                   current project list (creates missing folders)
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = ROOT / "project-photos"
SITE = ROOT / "options" / "option-b"
DATA = SITE / "data" / "projects.js"
PREFIX = "../../project-photos"          # how the Option B pages reach project-photos/
IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".webp", ".avif"}
# Big photos are resized to web size; the untouched original is kept outside the website folder
ORIGINALS = ROOT.parent / "project-photos-originals"
MAX_SIDE = 2400                # pixels on the longest side
MAX_BYTES = 1_200_000          # anything larger than this is re-saved
# Small copies of every photo for the project cards, the List view and the Gallery, so those pages
# don't download full-size photos. The full photo is still used when a project is opened.
THUMBS = ROOT / "thumbs"
THUMB_SIDE = 960               # pixels on the longest side
THUMB_QUALITY = 78
PAIRS = "before-after"         # the folder in a project with the before / after pairs
RENDERS = "renders"            # the folder in a project with the render / photo pairs
PLAN = "plan"                  # the folder in a project with photos only the floor plan shows
STAGES = "stages"              # the folder in a project with one view at each stage of the work

# info.txt label -> field in projects.js, in the order they are written
FIELDS = [
    ("Title", "title"), ("Category", "category"), ("Sector", "sector"), ("Client", "client"),
    ("Type", "type"), ("Year", "year"), ("Area", "area"), ("Location", "location"),
    ("Region", "region"), ("Status", "status"), ("Scope", "scope"), ("Featured", "featured"),
    ("Pin", "pin"), ("Text photos", "text"), ("Description", "description"),
]
CATEGORIES = {"architecture": "Architecture", "interior": "Interior Design", "landscape": "Landscape",
              "urban": "Urban Design & Planning"}
ALLOWED = {
    "sector": ["Residential", "Commercial", "Public & Institutional"],
    "region": ["Ranchi", "Mumbai", "Rest of Jharkhand", "Rest of India", "International"],
    "status": ["Completed", "Ongoing", "Proposed", "Architecture Competition"],
}
HEADER = """# Project details for the Urban Arch Studio website.
# Change the text after each colon, then upload. Lines starting with # are ignored.
#   Category: Architecture | Interior Design | Landscape | Urban Design & Planning
#   Sector:   Residential | Commercial | Public & Institutional
#   Region:   Ranchi | Mumbai | Rest of Jharkhand | Rest of India | International
#   Status:   Completed | Ongoing | Proposed | Architecture Competition
#   Year:     e.g. 2021, 2018 - 2021, or 2024 - Ongoing
#   Featured: not used any more (the home page shows the projects with Pin 1 to 6)
#   Pin:      1 to 9 = show it first on the Projects page, in that order (empty = newest first);
#             Pin 1 to 6 are also the "Recent projects" on the home page
#   Text photos: numbers of the photos that are only text (e.g. 2 or 24, 25), left out of the Gallery view
#   Description: a few sentences about the project, shown as a text slide in place 2.
#             Write it on one line; start another "Description:" line for a new paragraph.
#   Text 5:   a text slide in place 5 (any number); repeat the line for more paragraphs.
#             A short line with no full stop becomes a heading; start a line with "• " for a list.
"""
DATA_HEADER = """// Project list for the Option B pages. It is built from the folders in project-photos/
// by tools/update_project_photos.py, so change project-photos/<project>/info.txt instead of this file.
// category: architecture | interior | landscape | urban
// sector:   Residential | Commercial | Public & Institutional
// region:   Ranchi | Mumbai | Rest of Jharkhand | Rest of India | International
// status:   Completed | Ongoing | Proposed | Architecture Competition
// year:     the first 4-digit year is used for the Year filter
"""


def slug(text):
    s = str(text).lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def natural_key(name):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def load_data():
    text = DATA.read_text(encoding="utf-8")
    return json.loads(text[text.index("["):text.rindex("]") + 1])


def save_data(projects):
    body = json.dumps(projects, indent=2, ensure_ascii=False)
    DATA.write_text(DATA_HEADER + "window.PROJECTS = " + body + ";\n", encoding="utf-8")
    # make browsers fetch the new list: version the script link by its content
    ver = hashlib.sha1(body.encode("utf-8")).hexdigest()[:8]
    # the main site (Option C, top-level pages) shares this list (it loads options/option-b/data/projects.js)
    for page in [*SITE.glob("*.html"), *ROOT.glob("*.html")]:
        html = page.read_text(encoding="utf-8")
        new = re.sub(r"data/projects\.js(\?v=[\w-]+)?\"", f'data/projects.js?v={ver}"', html)
        if new != html:
            page.write_text(new, encoding="utf-8")


def assign_folders(projects):
    """Give every project a folder name (once); a repeated title gets its category added."""
    used = {p["folder"] for p in projects if p.get("folder")}
    for p in projects:
        if p.get("folder"):
            continue
        name = slug(p["title"])
        if name in used:
            name += "-" + p["category"]
        p["folder"] = name
        used.add(name)


def write_info(folder, p):
    lines = [HEADER]
    for label, key in FIELDS:
        value = p.get(key, "")
        if key == "category":
            value = CATEGORIES.get(value, value)
        if key == "featured":
            value = "yes" if value else "no"
        if key == "pin":
            value = value or ""
        if key == "text":
            value = ", ".join(str(n) for n in value) if value else ""
        if key == "description":
            texts = p.get("texts") or {}
            for pos in sorted(texts, key=int):
                name = "Description" if pos == "2" else f"Text {pos}"
                lines += [f"{name}: {para}" for para in texts[pos].split("\n\n")]
            continue
        lines.append(f"{label}: {value}")
    (folder / "info.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def read_info(path, problems):
    info = {}
    labels = {label.lower(): key for label, key in FIELDS}
    for n, raw in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            problems.append(f"{path.parent.name}/info.txt line {n}: no colon, ignored")
            continue
        label, value = (s.strip() for s in line.split(":", 1))
        m = re.fullmatch(r"text\s*(\d+)", label, re.I)
        if m and int(m.group(1)) > 0:  # "Text 5:" = a text slide in place 5
            pos = str(int(m.group(1)))
            texts = info.setdefault("_texts", {})
            if value:
                texts[pos] = texts[pos] + "\n\n" + value if texts.get(pos) else value
            continue
        key = labels.get(label.lower())
        if not key:
            problems.append(f"{path.parent.name}/info.txt line {n}: unknown label '{label}', ignored")
            continue
        if key == "description" and info.get("description"):
            if value:
                info[key] += "\n\n" + value  # each further Description line is a new paragraph
            continue
        info[key] = value
    # tidy and check values
    if "category" in info:
        v = info["category"].lower()
        cat = next((k for k, name in CATEGORIES.items() if v in (k, name.lower()) or v.startswith(k)), None)
        if cat:
            info["category"] = cat
        else:
            problems.append(f"{path.parent.name}: Category '{info['category']}' should be Architecture, Interior Design, Landscape or Urban Design & Planning")
    for key, allowed in ALLOWED.items():
        if info.get(key):
            match = next((a for a in allowed if a.lower() == info[key].lower()), None)
            if match:
                info[key] = match
            else:
                problems.append(f"{path.parent.name}: {key.title()} '{info[key]}' is not one of: {', '.join(allowed)}")
    if "featured" in info:
        if info["featured"].lower() in ("yes", "y", "true", "1"):
            info["featured"] = True
        else:
            info.pop("featured")
            info["_unfeature"] = True
    if "pin" in info:
        if info["pin"].isdigit() and int(info["pin"]) > 0:
            info["pin"] = int(info["pin"])
        else:
            if info["pin"]:
                problems.append(f"{path.parent.name}: Pin '{info['pin']}' should be a number like 1, 2, 3 (or empty)")
            info.pop("pin")
            info["_unpin"] = True
    if "text" in info:
        nums = [int(n) for n in re.findall(r"\d+", info["text"]) if int(n) > 0]
        if nums:
            info["text"] = sorted(set(nums))
        else:
            info.pop("text")
            info["_untext"] = True
    # Description is the text slide in place 2
    texts = info.pop("_texts", {})
    desc = info.pop("description", "")
    if desc:
        if "2" in texts:
            problems.append(f"{path.parent.name}: has both Description and Text 2; Text 2 is used")
        else:
            texts["2"] = desc
    info["texts"] = {k: texts[k] for k in sorted(texts, key=int)}
    return info


def shrink_photos():
    """Resize big photos to web size in place; the original is copied to ORIGINALS first.
    PNGs become JPGs (much smaller). Needs Pillow: python -m pip install pillow"""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        print("Pillow is not installed, so big photos were not shrunk (python -m pip install pillow).")
        return []
    done = []
    for f in sorted([*PHOTOS.glob("*/*"), *PHOTOS.glob(f"*/{PAIRS}/*"), *PHOTOS.glob(f"*/{STAGES}/*"), *PHOTOS.glob(f"*/{PLAN}/*")]):
        if not f.is_file() or f.suffix.lower() not in IMAGE_TYPES:
            continue
        with Image.open(f) as im:
            big = max(im.size) > MAX_SIDE or f.stat().st_size > MAX_BYTES or f.suffix.lower() == ".png"
            if not big:
                continue
            backup = ORIGINALS / f.relative_to(PHOTOS)
            backup.parent.mkdir(parents=True, exist_ok=True)
            if not backup.exists():
                shutil.copy2(f, backup)
            im = ImageOps.exif_transpose(im)
            im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
                bg = Image.new("RGB", im.size, "white")
                bg.paste(im, mask=im.split()[-1])
                im = bg
            elif im.mode != "RGB":
                im = im.convert("RGB")
            out = f.with_suffix(".jpg")
            if out != f and out.exists():
                out = f.with_name(f.stem + "-png.jpg")
            before = f.stat().st_size
            im.save(out, "JPEG", quality=82, optimize=True, progressive=True)
        if out != f:
            f.unlink()
        done.append((f.relative_to(PHOTOS).as_posix(), before, out.stat().st_size))
    return done


def photos_in(folder):
    files = [f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in IMAGE_TYPES]
    # ?v= is a fingerprint of the photo, so a photo replaced under the same name gets a new
    # link and browsers fetch it instead of showing the copy they saved earlier
    return [f"{PREFIX}/{quote(folder.name)}/{quote(f.name)}?v={hashlib.sha1(f.read_bytes()).hexdigest()[:8]}"
            for f in sorted(files, key=lambda f: natural_key(f.name))]


def pairs_in(folder, problems, sub=PAIRS, first="before", second="after"):
    """The before / after pairs (or, from the renders folder, render / photo): [{name, before, after, w, h}], in file-name order. The name is the file
    name without its number; the size is that of the after photo, and the before photo is fitted to it.
    A before / after pair can also have a render of the same view, and the after photo at night: {render, night}."""
    d = folder / sub
    third = "|render|night" if first == "before" else ""
    found = {}
    for f in sorted(d.iterdir(), key=lambda f: natural_key(f.name)) if d.is_dir() else []:
        if not f.is_file() or f.suffix.lower() not in IMAGE_TYPES:
            continue
        m = re.fullmatch(rf"(.*?)[\s_-]*({first}|{second}{third})", f.stem, re.I)
        if m:
            found.setdefault(m.group(1).lower(), {})[m.group(2).lower()] = f
        else:
            problems.append(f"{folder.name}/{sub}/{f.name}: the name should end in '{first}' or '{second}', ignored")
    out = []
    for key, pair in found.items():
        if first not in pair or second not in pair:
            problems.append(f"{folder.name}/{sub}: '{key}' has only one photo of the pair, ignored")
            continue
        link = lambda f: (f"{PREFIX}/{quote(folder.name)}/{sub}/{quote(f.name)}"
                          f"?v={hashlib.sha1(f.read_bytes()).hexdigest()[:8]}")
        size = photo_sizes([link(pair[second])])
        w, h = (int(n) for n in size[0].split("x")) if size else jpeg_size(pair[second]) or (4, 3)
        name = re.sub(r"[\s_-]+", " ", re.sub(r"^\d+[\s_-]*", "", key)).strip().capitalize() or "Before and after"
        name = re.sub(r"\btv\b", "TV", name, flags=re.I)
        # room names the user chose; a file name has no apostrophe: 6-daughters-bedroom-after.jpg
        name = re.sub(r"\b(master|daughter|son)(s?) bedroom\b", lambda m: m[1].capitalize() + ("'s" if m[2] else "") + " Bedroom", name, flags=re.I)
        out.append({"name": name, "before": link(pair[first]), "after": link(pair[second]), "w": w, "h": h})
        if third and "render" in pair:
            out[-1]["render"] = link(pair["render"])
        if third and "night" in pair:
            out[-1]["night"] = link(pair["night"])
    return out


def plan_photos_in(folder):
    """The photos only the floor plan shows: [{name, src, w, h}]. The name is the file name, as used in tools/plans/."""
    d, out = folder / PLAN, []
    for f in sorted(d.iterdir(), key=lambda f: natural_key(f.name)) if d.is_dir() else []:
        if f.is_file() and f.suffix.lower() in IMAGE_TYPES:
            src = f"{PREFIX}/{quote(folder.name)}/{PLAN}/{quote(f.name)}?v={hashlib.sha1(f.read_bytes()).hexdigest()[:8]}"
            size = photo_sizes([src])
            w, h = (int(n) for n in size[0].split("x")) if size else jpeg_size(f) or (4, 3)
            out.append({"name": f.stem, "src": src, "w": w, "h": h})
    return out


def stages_in(folder, problems):
    """One view at each stage of the work: {w, h, items: [{name, date, src}]}, in file-name order.
    The size is that of the last photo, and the others are fitted to it."""
    d = folder / STAGES
    items, last = [], None
    for f in sorted(d.iterdir(), key=lambda f: natural_key(f.name)) if d.is_dir() else []:
        if not f.is_file() or f.suffix.lower() not in IMAGE_TYPES:
            continue
        m = re.fullmatch(r"\d+[\s_-]+(\d{4})-(0[1-9]|1[0-2])[\s_-]+(.+)", f.stem)
        if not m:
            problems.append(f"{folder.name}/{STAGES}/{f.name}: the name should be like '1-2021-03-empty-land', ignored")
            continue
        month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()[int(m.group(2)) - 1]
        items.append({"name": re.sub(r"[\s_-]+", " ", m.group(3)).strip().capitalize(), "date": f"{month} {m.group(1)}",
                      "src": f"{PREFIX}/{quote(folder.name)}/{STAGES}/{quote(f.name)}"
                             f"?v={hashlib.sha1(f.read_bytes()).hexdigest()[:8]}"})
        last = f
    if len(items) < 2:
        if items:
            problems.append(f"{folder.name}/{STAGES}: needs at least two photos, ignored")
        return None
    size = photo_sizes([items[-1]["src"]])
    w, h = (int(n) for n in size[0].split("x")) if size else jpeg_size(last) or (4, 3)
    return {"w": w, "h": h, "items": items}


def jpeg_size(path):
    """(width, height) read from a JPEG's own header, for GitHub's automatic run, which has no Pillow.
    None if it isn't a JPEG."""
    b = path.read_bytes()
    i = 2
    while b[:2] == b"\xff\xd8" and i + 9 < len(b) and b[i] == 0xFF:
        if 0xC0 <= b[i + 1] <= 0xCF and b[i + 1] not in (0xC4, 0xC8, 0xCC):
            return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
        i += 2 + int.from_bytes(b[i + 2:i + 4], "big")
    return None


def photo_sizes(images):
    """Width x height of each photo (as the browser shows it), so the pages can lay photos
    out before they load. Needs Pillow; without it the sizes are simply left out."""
    try:
        from PIL import Image
    except ImportError:
        return None
    sizes = []
    for src in images:
        path = (SITE / src.split("?", 1)[0]).resolve()
        try:
            with Image.open(path) as im:
                w, h = im.size
                try:
                    if im.getexif().get(0x0112, 1) in (5, 6, 7, 8):  # rotated by EXIF
                        w, h = h, w
                except Exception:
                    pass
        except Exception:
            return None
        sizes.append(f"{w}x{h}")
    return sizes


def export():
    projects = load_data()
    assign_folders(projects)
    PHOTOS.mkdir(exist_ok=True)
    for p in projects:
        d = PHOTOS / p["folder"]
        d.mkdir(exist_ok=True)
        write_info(d, p)
        stale = d / ".gitkeep"
        if stale.exists():
            stale.unlink()
    save_data(projects)
    print(f"Wrote info.txt for {len(projects)} projects.")


KNOWN_SMALL = {}               # photo link -> link of its small copy, from the current project list


def remember_small(projects):
    for p in projects:
        pairs = p.get("beforeAfter", []) + p.get("renders", [])
        links = list(zip(p.get("images", []), p.get("thumbs", [])))
        links += [(x[k], x.get(k + "Small")) for x in pairs for k in ("before", "after", "render", "night") if k in x]
        links += [(x["src"], x.get("small")) for x in p.get("stages", {}).get("items", []) + p.get("planPhotos", [])]
        KNOWN_SMALL.update({big: small for big, small in links if small})


def thumbs_for(images):
    """A small copy of each photo in thumbs/ (same path as the photo), made again when the photo
    changes. Returns their links, written like the photo links. Without Pillow (GitHub's automatic run)
    the copies made earlier are kept, and it returns None if one of the photos is new or changed."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        kept = [KNOWN_SMALL.get(src) for src in images]  # the ?v= in the link changes with the photo
        return kept if all(kept) else None
    from urllib.parse import unquote
    out = []
    for src in images:
        path, _, query = src.partition("?")
        photo = (SITE / unquote(path)).resolve()
        try:
            rel = photo.relative_to(ROOT)
        except ValueError:
            return None
        name = rel.as_posix() if photo.suffix.lower() in (".jpg", ".jpeg") else rel.as_posix() + ".jpg"
        thumb = THUMBS / name
        if not photo.exists():
            return None
        if not thumb.exists() or thumb.stat().st_mtime < photo.stat().st_mtime:
            thumb.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(photo) as im:
                im = ImageOps.exif_transpose(im)
                im.thumbnail((THUMB_SIDE, THUMB_SIDE), Image.LANCZOS)
                if im.mode in ("RGBA", "LA", "P"):
                    im = im.convert("RGBA")
                    bg = Image.new("RGB", im.size, "white")
                    bg.paste(im, mask=im.split()[-1])
                    im = bg
                elif im.mode != "RGB":
                    im = im.convert("RGB")
                im.save(thumb, "JPEG", quality=THUMB_QUALITY, optimize=True, progressive=True)
        out.append("../../thumbs/" + quote(name) + (f"?{query}" if query else ""))
    return out


def remove_old_thumbs(projects):
    """Delete small copies whose photo is no longer on the site."""
    from urllib.parse import unquote
    links = [t for p in projects for t in p.get("thumbs", [])]
    links += [x[k] for p in projects for x in p.get("beforeAfter", []) + p.get("renders", []) for k in ("beforeSmall", "afterSmall", "renderSmall", "nightSmall") if k in x]
    links += [x["small"] for p in projects for x in p.get("stages", {}).get("items", []) + p.get("planPhotos", []) if "small" in x]
    keep = {unquote(t.split("?", 1)[0])[len("../../thumbs/"):] for t in links}
    gone = 0
    for t in THUMBS.rglob("*") if THUMBS.exists() else []:
        if t.is_file() and t.relative_to(THUMBS).as_posix() not in keep:
            t.unlink()
            gone += 1
    for d in sorted((d for d in THUMBS.rglob("*") if d.is_dir()), key=lambda d: -len(d.parts)):
        if not any(d.iterdir()):
            d.rmdir()
    return gone


def update():
    shrunk = shrink_photos()
    if shrunk:
        mb = lambda n: f"{n / 1e6:.1f} MB"
        print(f"Shrunk {len(shrunk)} photos to web size (originals kept in {ORIGINALS}):")
        for name, a, b in shrunk:
            print(f"  {name}: {mb(a)} -> {mb(b)}")
    videos = [f"{f.parent.name}/{f.name}" for f in PHOTOS.glob("*/*") if f.suffix.lower() in (".mp4", ".mov", ".m4v")]
    if videos:
        print("Videos are not uploaded (too big for GitHub) and are not shown on the site:", ", ".join(videos))
    old = load_data()
    remember_small(old)
    assign_folders(old)
    by_folder = {p["folder"]: p for p in old}
    problems, added, changed, removed = [], [], [], []
    result = []

    folders = sorted((d for d in PHOTOS.iterdir() if d.is_dir() and not d.name.startswith(".")), key=lambda d: d.name)
    present = {d.name for d in folders}
    # keep the existing order for known projects, then add new ones
    order = [p["folder"] for p in old if p["folder"] in present] + [d.name for d in folders if d.name not in by_folder]

    for name in order:
        d = PHOTOS / name
        info_file = d / "info.txt"
        before = by_folder.get(name)
        p = dict(before) if before else {"folder": name}
        if info_file.exists():
            info = read_info(info_file, problems)
            if info.pop("_unfeature", False):
                p.pop("featured", None)
            if info.pop("_unpin", False):
                p.pop("pin", None)
            if info.pop("_untext", False):
                p.pop("text", None)
            p.pop("description", None)
            if not info.get("texts"):
                info.pop("texts", None)
                p.pop("texts", None)
            p.update(info)  # an empty value clears that detail on the site
        elif not before:
            problems.append(f"{name}: new folder has no info.txt, skipped")
            continue
        pics = photos_in(d)
        if pics:
            p["images"] = pics
        missing = [k for k in ("title", "category") if not p.get(k)]
        if missing:
            problems.append(f"{name}: needs {' and '.join(missing)} in info.txt, skipped")
            continue
        if not p.get("images"):
            problems.append(f"{name}: has no photos yet, so it won't look right on the site")
            p["images"] = []
        for key in ("sector", "client", "type", "year", "area", "location", "region", "status", "scope"):
            p.setdefault(key, "")
        # keep a tidy field order
        ordered = {key: p[key] for _, key in FIELDS if key in p}
        if p.get("texts"):
            ordered["texts"] = p["texts"]
        ordered["images"] = p["images"]
        sizes = photo_sizes(p["images"])
        if sizes:
            ordered["sizes"] = sizes
        elif p.get("sizes") and len(p["sizes"]) == len(p["images"]):
            ordered["sizes"] = p["sizes"]
        thumbs = thumbs_for(p["images"])
        if thumbs:
            ordered["thumbs"] = thumbs
        elif p.get("thumbs") and len(p["thumbs"]) == len(p["images"]):
            ordered["thumbs"] = p["thumbs"]
        for key, pairs in (("beforeAfter", pairs_in(d, problems)),
                           ("renders", pairs_in(d, problems, RENDERS, "render", "photo"))):
            if not pairs:
                continue
            for x in pairs:  # small copies for phones
                keys = [k for k in ("before", "after", "render", "night") if k in x]
                for k, small in zip(keys, thumbs_for([x[k] for k in keys]) or []):
                    x[k + "Small"] = small
            ordered[key] = pairs
        stages = stages_in(d, problems)
        if stages:
            for x, small in zip(stages["items"], thumbs_for([x["src"] for x in stages["items"]]) or []):
                x["small"] = small
            ordered["stages"] = stages
        extra = plan_photos_in(d)
        if extra:
            for x, small in zip(extra, thumbs_for([x["src"] for x in extra]) or []):
                x["small"] = small
            ordered["planPhotos"] = extra
        ordered["folder"] = name
        result.append(ordered)
        if not before:
            added.append(ordered["title"])
        elif ordered != before:
            changed.append(ordered["title"])

    for p in old:
        if p["folder"] not in present:
            removed.append(p["title"])

    if result != old:
        save_data(result)
    remove_old_thumbs(result)
    print(f"{len(result)} projects. Added {len(added)}, updated {len(changed)}, removed {len(removed)}.")
    for label, items in (("Added", added), ("Updated", changed), ("Removed (folder deleted)", removed)):
        for t in items:
            print(f"  {label}: {t}")
    if problems:
        print("Please check:")
        for msg in problems:
            print("  -", msg)


if __name__ == "__main__":
    if "--export" in sys.argv:
        export()
    else:
        update()
        # the landing page slideshow (slideshow-photos/) is updated in the same run
        sys.dont_write_bytecode = True  # no __pycache__ folder in the website
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import update_slideshow
        update_slideshow.update()
        # the Urban Voices blog (blog-posts/), then one page per project for search engines
        # (projects/<project>/) and sitemap.xml; build_blog runs build_project_pages at its end
        import build_blog
        build_blog.build()

# 005 — Menu labels in sentence case, the same on every page

**Blocking status:** none.
**Canon:** public-2026.11.06-1. Rules ST-5 (soft, judgement) and US-010 (every occurrence).

## Problem

The main menu reads "Contact Us" and "Client Login" in Title Case, while the rest of the site uses sentence case ("Start a project with us", "Get in touch", "Studio staff login"). One page already says "Client login", so the label is inconsistent across pages.

Occurrences (from `grep -rhoE '<a href="(contact|portal)\.html"[^>]*>[^<]+'`): about 93 "Contact Us", 89 "Client Login" and 1 "Client login". They are on the root pages, `projects/*/index.html` (generated) and `urban-voices/` (generated).

## Target

- "Contact Us" becomes "Contact us" and "Client Login" becomes "Client login", on every page.
- "Urban Voices" stays: it is the name of the blog.
- The `contact.html` button `class="btn btn-light reveal">Contact Us` also becomes "Contact us".

## Steps

1. In the root `.html` files (not `options/`), replace `>Contact Us<` with `>Contact us<` and `>Client Login<` with `>Client login<`.
2. `tools/build_blog.py:385` matches `Contact Us` in a regex. Change that pattern to `Contact us`, or make it case-insensitive with `(?i)`, so the blog build still finds the link.
3. Regenerate: `python tools/build_project_pages.py` (it copies the header from `projects.html`) and `python tools/build_blog.py`.
4. `grep -rn "Contact Us\|Client Login" --include=*.html . | grep -v options/` must return nothing.

## Scope bounds

Only these two labels. Don't recase "Urban Voices", page titles, `<title>` or meta tags. Leave `options/` unchanged.

## Verification

Open `index.html`, one project page and one Urban Voices article. The menu reads "Contact us" and "Client login", and the active underline still shows on the current page. Check that `git diff --stat` touches only HTML files and `tools/build_blog.py`.

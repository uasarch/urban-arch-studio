# 006 — Footer headings skip a level

**Blocking status:** none.
**Canon:** detector J-6 (unslop detector 1.0.3). It has no canon binding and is reported as a detector finding.

## Problem

The footer uses `<h3>Contact us</h3>` and `<h3>Follow us</h3>`. On `projects.html` (`<h1>Projects</h1>` at line 53, with no `<h2>` in the static markup) and on all ~70 generated `projects/*/index.html` pages, the outline jumps from h1 to h3.

## Target

On every page, the footer headings become `<h2 class="footer-h">Contact us</h2>` and `<h2 class="footer-h">Follow us</h2>`. They keep their current look: find the footer heading rule with `grep -n "\.footer h3" styles.css` and change that selector to `.footer .footer-h`.

## Steps

1. Change the selector in `styles.css` as above. If the global `h1, h2, h3` rule (`styles.css:47`) and the `h2` size rule (`styles.css:49`) would now apply, also set `font-size` and `line-height` on `.footer .footer-h` to the computed values the `h3` has today (read them in DevTools first).
2. In every root `.html` page and in `urban-voices/` sources, replace the two footer `<h3>` lines with the `<h2 class="footer-h">` versions.
3. Regenerate: `python tools/build_project_pages.py` and `python tools/build_blog.py`.
4. Bump the `styles.css?v=` query everywhere, as in plan 002, step 3.

## Scope bounds

Only the two footer headings. Not `options/`.

## Verification

The footer looks pixel-identical in light and dark mode. On `projects.html` and one project page, DevTools Accessibility shows h1 → h2, with no h3 directly after the h1.

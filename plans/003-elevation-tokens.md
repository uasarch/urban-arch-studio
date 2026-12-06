# 003 — One elevation scale for shadows

**Blocking status:** `TOUCHES-DS` (adds shadow tokens to `:root` in `styles.css`). Not REQUIRES-APPROVAL.
**Canon:** public-2026.11.06-1. Rules DEC-4 and KR-5 (hard, judgement); detector E-8 and E-3.

## Problem

Every layer writes its own shadow, so there are seven different hand-made values for three real layer depths:

| Where | Element (real layer?) | Current |
|---|---|---|
| `styles.css:113` | `.founder`: a resting card that **no page uses** (grep finds no `class="founder`) | `0 20px 40px -30px rgba(0,0,0,.35)` |
| `styles.css:181` | `.pj:hover .pj-media`, a hover lift (yes) | `0 18px 40px -18px rgba(0,0,0,.45)` |
| `styles.css:518` | `.wk:hover .wk-media`, a hover lift (yes) | `0 24px 50px -24px rgba(0,0,0,.5)` |
| `styles.css:578` | `.person:hover figure`, a hover lift (yes) | `0 24px 50px -24px rgba(0,0,0,.45)` |
| `work.css:58` | `.wk-switch`, the fixed view switch at the bottom of the Projects page (yes) | `0 0 0 1px var(--line), 0 10px 30px -12px rgba(0,0,0,.3)` |
| `portal.css:123` | `.pt-tip` tooltip (yes) | `0 8px 24px -10px rgba(0,0,0,.4)` |
| `portal.css:178` | `.ask-fab` floating button (yes) | `0 12px 30px -12px rgba(0,0,0,.5)` |
| `portal.css:180` | `.ask` chat panel (yes) | `border: 1px …` **and** `0 24px 60px -20px rgba(0,0,0,.45)` |
| `portal.css:281` | `.pt-dl` download menu (yes) | `border: 1px …` **and** `0 24px 60px -20px rgba(0,0,0,.45)` |
| `admin.css:118` | `.ad-toast` (yes) | `0 12px 30px -12px rgba(0,0,0,.5)` |

E-3: `.ask` and `.pt-dl` carry both a hairline border and a wide shadow.

## Target

Add to the first `:root` block in `styles.css`:

```css
  --shadow-1: 0 8px 24px -10px rgba(0,0,0,.4);   /* small: tooltips, floating buttons, toasts */
  --shadow-2: 0 24px 50px -24px rgba(0,0,0,.45); /* medium: hover-lifted cards and images */
  --shadow-3: 0 24px 60px -20px rgba(0,0,0,.45); /* large: panels and menus over the page */
```

Map each value to a token:
- `.pt-tip`, `.ask-fab` and `.ad-toast` use `var(--shadow-1)`.
- `styles.css:181`, `:518` and `:578` use `var(--shadow-2)`.
- `styles.css:113` `.founder`: leave it as it is. The rule is unused; deleting it is a separate cleanup, the same kind as plan 008.
- `.ask` and `.pt-dl` use `var(--shadow-3)`. In **light mode only**, remove their 1px border. Dark mode keeps the border, because a shadow does not show on a dark page. Write it as a dark-scoped rule inside `portal.css` that follows its existing pattern at `portal.css:7–9` (`:root[data-theme="dark"] .portal-page …` and the `prefers-color-scheme` twin).
- `work.css:58` `.wk-switch`: it floats over photos and over a white page, so keep the ring: `box-shadow: 0 0 0 1px var(--line), var(--shadow-1);`.

## Repo conventions

The theme tokens live in `styles.css:1–34`, and dark overrides are repeated in the `[data-theme="dark"]` and `prefers-color-scheme` blocks. `portal.css:3–9` shows the scoped-override pattern.

## Steps

1. Open each line in the table and confirm the selector matches. Line numbers may have moved, so search for the selector.
2. Add the three tokens.
3. Replace each `box-shadow` value as mapped.
4. Light-mode border removal for `.ask` and `.pt-dl`, as described.
5. Bump the `?v=` query of every CSS file you changed on every page that links it.

## Scope bounds

- Do not touch the focus rings (`portal.css:115`, `:118`), the `pt-flash` keyframes (`portal.css:228`), `.nav.scrolled` (`styles.css:64`, a sticky layer whose value is already deliberate) or `.end-btn:hover` (`styles.css:589`, an inset ring used as a state border).
- No changes in `options/`, `portal-report.js` (a standalone print document) or JS.

## Verification

- `grep -nE "box-shadow: 0 [0-9]+px [0-9]+px" *.css` lists only the exceptions named above.
- Portal (log in as `demo` / `demo123`): open the assistant and the download menu in light and dark mode. The edges must be clearly visible in both.
- `projects.html` and `index.html`: hover project cards. The lift should look the same as before or very close.

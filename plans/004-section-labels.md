# 004 — Small label above every section

**Blocking status:** `REQUIRES-APPROVAL`. It changes what visitors see on the two main pages, and only the owner can choose. Not TOUCHES-DS.
**Canon:** public-2026.11.06-1. Rule DEC-7 (hard, judgement); detector C-4.

## Decision needed before Step 1

Every section on `index.html` and `about.html` starts with a small `.hs-label` line. Ten sections have one:

| Page | Label | Heading right after it |
|---|---|---|
| index | About us | none (the label is the only heading) |
| index | Selected work | "Recent projects" |
| index | What we do | none |
| index | How we work | none |
| index | The people | "The founders" |
| about | About the studio | "Designing places since 2018." |
| about | What we believe | none |
| about | How we think | "Three things guide every project." |
| about | The people | "The founders" |
| about | Visit us | "Our studios." |

DEC-7 accepts one deliberate kicker that belongs to the brand. A label on every section by default is a finding. Pairs like "The people / The founders" say the same thing twice.

- **Route A: keep the labels as a system (no change).** Choose this if the small label is part of the studio's look that you want. Plan 004 then closes as "accepted".
- **Route B: labels only where they are the heading.** Remove the five labels that sit above a real heading (the rows with a heading). Turn the five label-only ones into real headings, `<h2 class="hs-label">`, so screen readers find the sections and the look stays the same. Tradeoff: the pages lose some of their rhythm, but nothing is said twice.

Default if not decided: Route A. Nothing changes.

## Steps (Route B only)

1. `index.html` and `about.html`: delete each `<p class="hs-label reveal">…</p>` line that is directly followed by an `<h1>` or `<h2>` (the five rows with a heading).
2. Change the other five from `<p class="hs-label reveal">X</p>` to `<h2 class="hs-label reveal">X</h2>`.
3. In `styles.css`, find the `.hs-label` rule (`grep -n "\.hs-label" styles.css`). Make sure an `h2.hs-label` looks identical to the `<p>`: add `font-family`, `font-size`, `line-height`, `letter-spacing` and `color` values that override the global `h1, h2, h3` rule at `styles.css:47`, but only if they are not already set there.
4. Check the spacing above the headings that lost their label. If the gap looks too large, leave it, take a screenshot and note it in the plan README.

## Scope bounds

Only `index.html`, `about.html` and the `.hs-label` rule. Not `contact.html` or `portal.html` (their `.eyebrow` labels are single uses), and not `options/`.

## Verification

Before and after screenshots of both pages at 1440 px and 390 px wide, light and dark. The five converted labels must look pixel-identical. Check the heading outline in DevTools Accessibility (h1 → h2, with no gaps).

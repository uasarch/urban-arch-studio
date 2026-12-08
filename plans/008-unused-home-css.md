# 008 — Remove unused placeholder styles from home.css

**Blocking status:** none.
**Canon:** public-2026.11.06-1. Rule XP-33 (hard, judgement): placeholder scaffolding should not stay ready to ship. It is also housekeeping.

## Problem

The 2026 home and About redesign (commit db28c32) left styles that no page uses any more. They include a dashed "to do" look for placeholder quotes and team cards (`.voice.todo`, `.todo-tag`, `.ab-todo`, `.team-card`). If someone pastes old markup back, that look would ship as-is.

A grep over the root `*.html`, `*.js` and `urban-voices/` finds **no** use of: `.how-list`, `.how-note`, `.voices-grid`, `.where-grid`, `.where-studios`, `.where-regions`, `.hs-since`, `.ab-list`, `.ab-todo`, `.team-grid`, `.team-card`.

**Keep**, even though they are unused today:
- The whole client-quote block: `.voice`, `.voice.todo`, `.todo-tag`, `.quote-box`, `.quote-mark`, `.quotes …`, `.quote-dots`. The owner decided on 2026-12-06 to keep these styles and the rotation code in `home.js` until real client quotes arrive. Before that section goes live, the `.todo` / `.todo-tag` placeholder look must not appear with real quotes.
- `.people-more`, `.end-contact`, `.sec`, `.sec-title`, `.how-icons`, which are in use.

## Target

Delete from `home.css` the rules whose selectors are only the unused classes above, including their lines inside the two `@media (max-width: 1000px)` and `(max-width: 760px)` blocks. Where a media rule lists several selectors (for example `.ab-facts, .team-grid`), remove only the unused one.

## Steps

1. Re-run the check for each class: `grep -rl -e "<class>" *.html *.js urban-voices/` must print nothing before you delete it.
2. Delete the rules.
3. Bump `home.css?v=1` to `?v=2` in `index.html` and `about.html`.

## Scope bounds

Only `home.css`, plus the `?v=` query in the two pages. Do not touch any client-quote rule listed under Keep, or `home.js`.

## Verification

`index.html` and `about.html` look identical before and after at 1440 px and 390 px. No console errors.

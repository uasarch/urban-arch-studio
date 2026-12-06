# 007 — Font smoothing set once for the whole page

**Blocking status:** none. Low priority: it is only visible on macOS and iOS.
**Canon:** public-2026.11.06-1. Rule KR-8 (soft, judgement).

## Problem

`styles.css:39` `body { … -webkit-font-smoothing: antialiased; }` thins all text on macOS, including dark Roboto body text on white, where the default subpixel rendering reads better.

## Target

- Remove `-webkit-font-smoothing: antialiased;` from `body`.
- Keep it where light text sits on a dark background:
  `.hero, .band, .end, .footer, .ct-dark, :root[data-theme="dark"] body { -webkit-font-smoothing: antialiased; }`
  and, inside the existing `@media (prefers-color-scheme: dark)` block (`styles.css:27`), add `:root:not([data-theme="light"]) body { -webkit-font-smoothing: antialiased; }`.

## Steps

1. Edit `styles.css:39`.
2. Add the rule above after the `body` rule, and the dark-media line inside the existing media block.
3. Bump `styles.css?v=` (see plan 002, step 3; do it once if both plans run together).

## Scope bounds

Only `styles.css`. No font or weight changes.

## Verification

On a Mac in Safari, compare body text before and after in light mode. It should look slightly fuller, and the white hero, band and footer text should be unchanged. Windows shows no difference.

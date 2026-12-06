# 001 — Button feedback: short durations, press state, no `transition: all`

**Blocking status:** `TOUCHES-DS` (adds one duration token to `:root` in `styles.css`). Not REQUIRES-APPROVAL.
**Canon:** public-2026.11.06-1 (checksum 2ff9cedd…ab78f). Rules KR-16 (hard, judgement), KR-10 (hard, judgement); detector G-4 and G-6 (unslop detector 1.0.3).

## Problem

1. KR-16: direct feedback on controls runs at 200–250 ms instead of 100–160 ms.
   - `styles.css:57` `.btn { … transition: background .25s, color .25s, transform .25s; }`
   - `styles.css:68` `.theme-toggle { … transition: border-color .2s, background .2s; }`
   - `styles.css:86` `.hero-btn { … transition: background .2s; … }`
2. G-4: `styles.css:130` `.filter { … transition: all .2s; }`. This animates every property.
3. KR-10: no button has a pressed state. The only `:active` rule is on project cards (`styles.css:176`).
4. G-6: `styles.css:73` `.nav-links a::after { … width: 0; … transition: width .25s; }` animates `width`, which triggers layout on every frame.

## Target

- New token in the first `:root` block of `styles.css`, after `--on-ink: #ffffff;`: `--dur-fast: 150ms;`
- `.btn`: `transition: background var(--dur-fast), color var(--dur-fast), transform var(--dur-fast);`
- `.theme-toggle`: `transition: border-color var(--dur-fast), background var(--dur-fast);`
- `.hero-btn`: `transition: background var(--dur-fast), transform var(--dur-fast);`
- `.filter`: `transition: background var(--dur-fast), color var(--dur-fast), border-color var(--dur-fast);`
- Press states (new rules, placed directly after each component's `:hover` rule):
  - `.btn:active { transform: scale(.96); }`
  - `.theme-toggle:active, .filter:active { transform: scale(.96); }`. Also add `transform var(--dur-fast)` to both transition lists.
  - `.hero-btn:active { transform: translateY(-50%) scale(.96); }`. The button is vertically centred with `translateY(-50%)`, which must be kept.
- Nav underline: `.nav-links a::after { … width: 100%; transform: scaleX(0); transform-origin: left; transition: transform .25s var(--ease-out); }` and `.nav-links a:hover::after, .nav-links a.active::after { transform: scaleX(1); }` (remove `width: 100%` from that hover rule).

`--ease-out` is defined at `styles.css:170`, after line 73. Custom properties resolve at use time, so the reference works.

## Repo conventions

Tokens live in the `:root` block at the top of `styles.css` (`--radius`, `--nav-h`). Motion already uses a token at `styles.css:170` (`--ease-out`). Follow that pattern.

## Steps

1. In `styles.css`, add `--dur-fast: 150ms;` to the first `:root { … }` block (lines 1–19).
2. Edit the four `transition` declarations listed above to exactly the target values.
3. Add the `:active` rules listed above.
4. Replace the nav underline `width` animation with the `transform: scaleX` version.

## Scope bounds

- Do NOT touch `.end-btn`: `script.js` (`.magnetic`, around line 627) sets an inline `transform` on it, which would override `:active`.
- Do NOT change the long ambient motions (hero fade 1.2s, photo wall 90s, image zoom `.8s`/`1s`, `.pd` panel). They are intentional, not feedback.
- Do NOT touch `options/`.
- Leave the `.hero-dots span` width transition (`styles.css:91`) alone. Those dots are hidden on the live hero (`styles.css:470`).

## Verification

- Requirement → evidence: on `index.html`, hover and press "Get in touch" in the nav, the theme switch and the hero arrows. The arrows must stay vertically centred while pressed.
- On `projects.html`, click a filter chip. Only the colours should animate, and the chip should not grow or shift.
- Nav underline: it should grow from the left on hover and stay under the active page in both light and dark mode.
- DS: `grep -n "dur-fast" styles.css` shows the token and 4 or more uses. `grep -n "transition: all" *.css` returns nothing.
- Not covered: portal and admin buttons (`.ad-btn`, `.pt-*`). They are a separate pass if wanted.

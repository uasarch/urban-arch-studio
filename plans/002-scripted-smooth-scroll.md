# 002 — Smooth scrolling in JavaScript, not on `html`

**Blocking status:** none (`TOUCHES-DS`: no; REQUIRES-APPROVAL: no).
**Canon:** public-2026.11.06-1. Rule KR-18 (hard, judgement).

## Problem

`styles.css:38`: `html { scroll-behavior: smooth; scroll-padding-top: var(--nav-h); }`

Several scripts scroll the page from code, and that global rule changes what they do:
- `work.js:391`, `portal.js:437` and `admin.js:66` call `window.scrollTo(0, 0)` when the view changes. With the global rule this becomes a slow smooth scroll to the top instead of a jump. In embedded viewers it can fail to move the page at all.
- Other calls already pass an explicit `behavior` (`script.js:257/294/316`, `work.js:471/671/708/730`) and are not affected.

## Target

- `styles.css:38` becomes `html { scroll-padding-top: var(--nav-h); }`, with `scroll-behavior` removed.
- Same-page anchor links (for example the hero "Scroll" link `href="#story"` on `index.html`) get a smooth scroll from JavaScript that checks it arrived. This goes near the top of `script.js`, after the footer-year line:

```js
// Same-page links: smooth scroll from code; if the page did not move after 400 ms, jump
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.getAttribute('href').length < 2) return;
  const target = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
  if (!target) return;
  e.preventDefault();
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = window.scrollY;
  target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  history.pushState(null, '', a.getAttribute('href'));
  if (!calm) setTimeout(() => { if (window.scrollY === before) target.scrollIntoView({ block: 'start' }); }, 400);
});
```

`scroll-padding-top` stays, so `scrollIntoView` still clears the sticky nav.

## Repo conventions

`script.js:316` already uses `scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' })`. The snippet follows the same reduced-motion pattern.

## Steps

1. Edit `styles.css:38` as above.
2. Insert the snippet in `script.js` after the `// Footer year` line.
3. Bump the cache-busting query on every page that loads them: `styles.css?v=37` becomes `?v=38` and `script.js?v=34` becomes `?v=35`. Use `grep -rl "styles.css?v=37"` to find every page, including `projects/*/index.html` and `urban-voices/`. Also update the same strings in `projects.html`, because `tools/build_project_pages.py` copies from it.

## Scope bounds

- Do not touch hash links whose value is a key like `#p=<project>` or `#architecture`. `fromHash` (`script.js:452`, `work.js:812`) handles those, and there is no element with that id, so the snippet returns early. Keep that early return.
- Do not touch `options/`.

## Verification

- `index.html`: click "Scroll" in the hero. The page glides to "About us", and the label is not hidden under the nav.
- `projects.html`: switch Grid → List → Gallery. The page jumps to the top instead of gliding. Open a project with `#p=…` and check it still opens.
- `portal.html` (demo login) and `admin.html`: switching views jumps to the top.
- Reduced motion on (OS setting): anchor clicks jump instantly.

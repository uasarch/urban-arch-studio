# unslop fix plans

Audit date: 2026-12-06. Canon **public-2026.11.06-1**, index checksum `2ff9cedd3abd8868acb8ea7c4fffa3b32cd6ed6971788ad3aca4a1a8d19ab78f`, fetched from the remote endpoint with checksums verified. Topics: process, interface, copy. Detector: unslop 1.0.3. No canon rule has a detector binding, so every canon rule was checked by judgement. Detector-only items are labelled as such.

Scope: the live site at the repo root and its generated pages (`projects/`, `urban-voices/`). `options/` (old drafts) is out of scope.

## Waiting on the owner

| Plan | Decision |
|---|---|
| 004 | Keep the small label above every section (Route A, default), or keep it only where it is the heading (Route B) |

## Execution order

Design-system plans run first.

| # | Plan | Flags | Status | Commit |
|---|---|---|---|---|
| 001 | Button feedback: durations, press state, no `transition: all` | TOUCHES-DS | open | |
| 003 | One elevation scale for shadows | TOUCHES-DS | open | |
| 002 | Smooth scrolling in JS, not on `html` | — | open | |
| 005 | Menu labels in sentence case, everywhere | — | open | |
| 006 | Footer headings skip a level | — | open | |
| 007 | Font smoothing only on light-on-dark text | — | open | |
| 008 | Remove unused placeholder styles from home.css | — | open | |
| 004 | Section labels | REQUIRES-APPROVAL | waiting | |

Plans 001, 002, 003, 006 and 007 all bump `styles.css?v=`. When you run several together, bump it once.

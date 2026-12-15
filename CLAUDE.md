# Working on this site

This repository is the Chiquita Canyon "How Chiquita Canyon has responded" page.
`main` is deployed about a minute after each push to Cloudflare Workers. The live
address is https://chiquitacanyonresponse.com/ (chiquitacanyonfacts.com and the
www addresses redirect there; the Worker also answers at
https://chiquita-canyon-response.flexpoint.workers.dev/). The old Netlify copy
(https://chiquita-canyon-response.netlify.app/) also deploys `main` until it's
deleted (see README).

## How changes go live
- The owner wants finished changes committed and pushed straight to `main`
  (no branches or pull requests, no asking first). Pushing to `main` publishes
  the change; there is no separate approval step.
- Before pushing, open the page in a browser (see "Preview" below) at desktop and
  phone widths and check the change looks right and nothing else moved.
- Write commit messages in plain English that say what changed on the page
  (for example "Update hotline number" or "Add December 10 test results").
- After pushing, tell the person what changed and that it will be live in about
  a minute.

## Facts and wording
- This page makes public statements about air quality and health. Never invent,
  round, re-word or "improve" a figure, date, claim or quote. Change wording only
  when the person asks, using their words.
- When a figure changes, update it everywhere it appears: the key figures at the
  top, the section that discusses it, chart labels, hover tooltips (`data-tip`
  attributes), the charts drawn from it, the share-image `og:image:alt` text, and
  `og-image.png` if the figure is on it. Search the file for the old value.
- If a request is unclear or would change what the page claims, ask before
  changing it.

## Time-limited content
- The hotel accommodations section (`#hotels`) covers December 12 to 25, 2026.
  After the program ends, remove it and the "see the details" sentence that
  links to it in the Community support note, unless the client says otherwise.

## Design
- Keep the existing design, colors, fonts and animations unless asked to change
  them. Fonts are self-hosted in `fonts/` (Source Serif 4 and Public Sans).
- Everything (HTML, CSS, JavaScript) is in `index.html`. Some charts are
  proportional to the numbers: the readings bar (`.stack`, flex values), the
  benzene bar (`.benz .fill` width = reading / 10 ppb), the relief bars (`.money`,
  widths relative to $23.5M), the 260 crew dots, the 96 day
  squares and the 10-segment odor survey bar (generated in the script at the end
  of the file). Keep them in step with the numbers.
- New images: WebP, no more than about twice their displayed size, `loading="lazy"`
  below the first screen.

## Admin
- `/admin/` lets the client edit the page by chatting with Claude (see README).
  It edits a `draft` branch and publishes by moving `main`. Don't delete the
  `draft` branch, and keep `admin/`, `worker/` (Cloudflare) and `netlify/`
  working when editing.
- The admin's instructions to Claude are in `worker/lib/agent.mjs` and
  `netlify/lib/agent.mjs`. If the rules above change (facts, proportional
  charts), update them in both.
- New files at the top level are served publicly unless listed in
  `.assetsignore` (Cloudflare) and blocked in `netlify.toml`. Response headers
  are in `_headers`.

## Preview
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## Search engines and sharing
- The site is live and indexable. `/admin/` and `/api/` stay out of search
  (`robots.txt`, `_headers`, and the admin page's own robots tag).
- `og:url`, `og:image` and the canonical link point to
  https://chiquitacanyonresponse.com/. If the main domain ever changes, update them.

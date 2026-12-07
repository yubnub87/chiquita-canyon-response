# Chiquita Canyon response page

A single static page (`index.html`) with its self-hosted fonts in `fonts/`
(Source Serif 4 and Public Sans, SIL Open Font License; licences included).
Styles and scripts are inline in `index.html`. No build step.

## Preview locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## Deploy
Netlify builds from `main` and publishes the repository root (see `netlify.toml`).

## Before launch
- Remove the "Draft for review" bar at the top of `index.html`.
- Remove `<meta name="robots" content="noindex, nofollow">` from `index.html`.
- Remove the `X-Robots-Tag` header block from `netlify.toml`.

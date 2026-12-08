# Chiquita Canyon response page

A single static page (`index.html`) with its self-hosted fonts in `fonts/`
(Source Serif 4 and Public Sans, SIL Open Font License; licences included).
Styles and scripts are inline in `index.html`. No build step for the page.

Hosted on Cloudflare Workers (free plan). Cloudflare deploys `main` with
`npx wrangler deploy` (see `wrangler.jsonc`) about a minute after each push.

## Preview locally
Page only:
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

Page and admin, as Cloudflare runs them (needs a `.dev.vars` file with the
settings below; it's ignored by git):
```bash
npm install
npx wrangler dev
```

## Files
- `index.html`, `fonts/`, favicons, `og-image.png`: the website.
- `_headers`: response headers (noindex while in draft, font caching, admin protection).
- `.assetsignore`: repository files that aren't served.
- `admin/index.html`: the admin page.
- `worker/`: server code for the admin (`/api/admin/*`).
- `wrangler.jsonc`: Cloudflare configuration.

## Admin (edit the page by chatting with Claude)
`/admin/` is a password-protected page where the client types a change in plain
words. Claude edits `index.html` on a `draft` branch, the preview beside the chat
shows the draft, and **Publish** moves it to `main`, which Cloudflare then
deploys. **Discard** throws the draft away.

All admin state (chat, sign-in attempts, work in progress) is kept in one
Cloudflare Durable Object. Claude's work on a message runs as a series of short
steps, one Claude call each, so no single request runs long.

Cloudflare settings (Worker → Settings → Variables and Secrets, type **Secret**):

| Name | What it is |
| --- | --- |
| `ANTHROPIC_API_KEY` | API key from console.anthropic.com. Set a monthly spend limit there. |
| `GITHUB_TOKEN` | Fine-grained token for this repository only, permission **Contents: Read and write**. |
| `ADMIN_PASSWORD` | The password the client signs in with. Changing it signs everyone out. |
| `ADMIN_DAILY_LIMIT` | Optional. Messages allowed per day (default 60). |
| `GITHUB_REPO` | Optional. Defaults to `yubnub87/chiquita-canyon-response`. |

`GITHUB_API_URL` and `ANTHROPIC_BASE_URL` exist only for local testing against
fake services; don't set them on Cloudflare.

Claude runs on `claude-opus-5-5` with server-side fallback turned on: if the
model declines a request for policy reasons, the API retries it on a fallback
model. Claude can only find, view and edit text in `index.html`; it can't change
images, including `og-image.png`.

Edits made directly on `main` are fine: when the draft has no unpublished
changes it's brought up to date with `main` before the next chat message, and
Publish merges if `main` has moved.

## Before launch
- Remove `<meta name="robots" content="noindex, nofollow">` from `index.html`.
- Remove the `X-Robots-Tag` rule from `_headers`.
- If the page moves to a custom domain, update the `og:url` and `og:image` addresses in `index.html`.

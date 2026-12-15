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
Moving from Netlify to Cloudflare. Until the Netlify site is deleted, both build
from `main`:
- Cloudflare Workers: `npx wrangler deploy` (see `wrangler.jsonc`, `worker/`).
  `.assetsignore` lists repository files that aren't served.
- Netlify: `netlify.toml`, `netlify/`.
Cloudflare build settings (Worker → Settings → Build): production branch
`main`, deploy command `npx wrangler deploy`, and **Disable builds** off.
Builds of the admin's `draft` branch fail as previews; that's harmless, as
only `main` goes live.

Response headers for both are in `_headers`. Once the Cloudflare site is live
and checked, delete the Netlify site, then remove `netlify.toml`, `netlify/`
and the `@netlify/blobs` dependency.

Run the page and admin locally as Cloudflare does (needs a `.dev.vars` file with
the settings below, ignored by git): `npm install && npx wrangler dev`.

## Domains
Live at https://chiquitacanyonresponse.com/ (the canonical address).
In Cloudflare, the Worker has custom domains for chiquitacanyonresponse.com,
www.chiquitacanyonresponse.com, chiquitacanyonfacts.com and
www.chiquitacanyonfacts.com; Redirect Rules send www and the facts domain to
https://chiquitacanyonresponse.com with a 301.

## Admin (edit the page by chatting with Claude)
`/admin/` is a password-protected page where the client types a change in plain
words. Claude edits `index.html` on a `draft` branch, the preview beside the chat
shows the draft, and **Publish** moves it to `main` (Cloudflare then deploys it).
**Discard** throws the draft away.

- `admin/index.html`: the admin page.
- `netlify/functions/admin.mjs`: sign-in, chat, preview, publish, discard (`/api/admin/*`).
- `netlify/functions/agent-background.mjs`: runs Claude for one message (background function, up to 15 minutes).
- `netlify/lib/`: sign-in, storage (Netlify Blobs), GitHub and the Claude agent with its instructions.

Settings, in Cloudflare (Worker → Settings → Variables and Secrets, type **Secret**) and in Netlify (Site configuration → Environment variables):

| Name | What it is |
| --- | --- |
| `ANTHROPIC_API_KEY` | API key from console.anthropic.com. Set a monthly spend limit there. |
| `GITHUB_TOKEN` | Fine-grained token for this repository only, permission **Contents: Read and write**. |
| `ADMIN_PASSWORD` | The password the client signs in with. Changing it signs everyone out. |
| `ADMIN_DAILY_LIMIT` | Optional. Messages allowed per day (default 60). |
| `GITHUB_REPO` | Optional. Defaults to `yubnub87/chiquita-canyon-response`. |

Claude runs on `claude-opus-5-5` with server-side fallback turned on: if the
model declines a request for policy reasons, the API retries it on a fallback
model. Claude can only view and edit `index.html`; it can't change images,
including `og-image.png`.

Edits made directly on `main` are fine: when the draft has no unpublished
changes it's brought up to date with `main` before the next chat message, and
Publish merges if `main` has moved.

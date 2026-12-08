// The admin API: sign-in, chat, preview, publish. The page itself is /admin/.
import * as auth from "./auth.mjs";
import * as gh from "./github.mjs";
import { cfg, missingSetup } from "./config.mjs";
import { startTurn, getTranscript, addTranscript, dropMessages, STALE_MS } from "./agent.mjs";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers },
  });

const jobRunning = (job) => job && job.status === "running" && Date.now() - job.updatedAt < STALE_MS;

function publicJob(job) {
  if (!job) return null;
  const { id, status, steps, reply, error, saved, startedAt, message } = job;
  return { id, status, step: steps[steps.length - 1] || "Starting", reply, error, saved, startedAt, message };
}

async function draftInfo() {
  try { return await gh.draftStatus(); } catch (e) { console.error(e); return { changes: 0, error: true }; }
}

function previewHtml(html) {
  // The page uses relative asset paths; the preview is served from /api/admin/, so point them at the site root.
  return html.replace(/(["'(])(fonts\/|favicon\.|apple-touch-icon|og-image)/g, "$1/$2");
}

const routes = {
  async "POST login"(req, s) {
    if (!cfg.ADMIN_PASSWORD) return json({ error: "The admin isn't set up yet." }, 503);
    const { password } = await req.json().catch(() => ({}));
    const r = await auth.checkPassword(s, password, req.headers.get("cf-connecting-ip"));
    if (!r.ok) return json({ error: r.error }, 401);
    return json({ ok: true }, 200, { "set-cookie": auth.sessionCookie() });
  },

  async "POST logout"() {
    return json({ ok: true }, 200, { "set-cookie": auth.clearCookie() });
  },

  async "GET state"(req, s) {
    const missing = missingSetup();
    if (!auth.isSignedIn(req)) return json({ signedIn: false, setupNeeded: missing.includes("ADMIN_PASSWORD") });
    const [transcript, job, draft] = await Promise.all([getTranscript(s), s.get("job"), draftInfo()]);
    return json({ signedIn: true, missing, draft, transcript, job: jobRunning(job) ? publicJob(job) : null });
  },

  async "POST chat"(req, s) {
    const missing = missingSetup();
    if (missing.length) return json({ error: "The admin isn't fully set up yet (missing " + missing.join(", ") + ")." }, 503);
    const { message } = await req.json().catch(() => ({}));
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) return json({ error: "Type a message first." }, 400);
    if (text.length > 8000) return json({ error: "That message is too long. Keep it under 8,000 characters." }, 400);
    if (jobRunning(await s.get("job"))) return json({ error: "Claude is still working on your last message." }, 409);

    const limit = Number(cfg.ADMIN_DAILY_LIMIT || 60);
    const day = "usage/" + new Date().toISOString().slice(0, 10);
    const used = (await s.get(day)) || 0;
    if (used >= limit) return json({ error: `Today's limit of ${limit} messages has been reached. Try again tomorrow.` }, 429);
    await s.set(day, used + 1);

    const job = await startTurn(s, text);
    await s.wake();
    return json({ job: publicJob(job) });
  },

  async "GET job"(req, s) {
    const job = await s.get("job");
    const id = new URL(req.url).searchParams.get("id");
    if (!job || job.id !== id) return json({ error: "Not found" }, 404);
    if (job.status === "running" && !jobRunning(job)) {
      Object.assign(job, { status: "error", error: "That took too long and was stopped. Check the preview, then try again." });
      await s.set("job", job);
      await s.del("work");
      await addTranscript(s, { role: "user", text: job.message, at: job.startedAt }, { role: "error", text: job.error, at: Date.now() });
    }
    const out = { job: publicJob(job) };
    if (job.status !== "running") out.draft = await draftInfo();
    return json(out);
  },

  async "GET preview"() {
    const branch = (await gh.branchSha(gh.DRAFT)) ? gh.DRAFT : gh.MAIN;
    const f = await gh.readFile(branch);
    if (!f) return new Response("Page not found", { status: 404 });
    return new Response(previewHtml(f.text), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "SAMEORIGIN" },
    });
  },

  async "POST publish"(req, s) {
    if (jobRunning(await s.get("job"))) return json({ error: "Wait for Claude to finish first." }, 409);
    const draftSha = await gh.branchSha(gh.DRAFT);
    const c = draftSha ? await gh.compare(gh.MAIN, gh.DRAFT) : null;
    if (!c || c.ahead === 0) return json({ error: "There are no draft changes to publish." }, 400);
    if (c.behind === 0) {
      await gh.setBranch(gh.MAIN, draftSha, false); // fast-forward
    } else {
      try {
        await gh.merge(gh.MAIN, gh.DRAFT, "Publish changes made in the admin");
      } catch (e) {
        if (e.status === 409) return json({ error: "The live page was changed somewhere else and the draft clashes with it. Discard the draft and make the change again." }, 409);
        throw e;
      }
    }
    await gh.setBranch(gh.DRAFT, await gh.branchSha(gh.MAIN));
    await addTranscript(s, { role: "note", text: "Published. The live page updates in about a minute.", at: Date.now() });
    return json({ ok: true, draft: await draftInfo() });
  },

  async "POST discard"(req, s) {
    if (jobRunning(await s.get("job"))) return json({ error: "Wait for Claude to finish first." }, 409);
    await gh.setBranch(gh.DRAFT, await gh.branchSha(gh.MAIN));
    // Claude's memory of the conversation refers to edits that no longer exist, so start fresh.
    await dropMessages(s, 0);
    await addTranscript(s, { role: "note", text: "Draft discarded. The preview now matches the live page, and Claude starts fresh.", at: Date.now() });
    return json({ ok: true, draft: await draftInfo() });
  },

  async "POST new"(req, s) {
    if (jobRunning(await s.get("job"))) return json({ error: "Wait for Claude to finish first." }, 409);
    await dropMessages(s, 0);
    await s.del("transcript");
    return json({ ok: true });
  },
};

export async function handleAdmin(req, s) {
  const name = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, "").replace(/\/$/, "");
  const route = routes[`${req.method} ${name}`];
  if (!route) return json({ error: "Not found" }, 404);
  if (!auth.sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const open = name === "login" || name === "logout" || name === "state";
  if (!open && !auth.isSignedIn(req)) return json({ error: "Please sign in again." }, 401);
  try {
    return await route(req, s);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again, or ask FlexPoint Media for help." }, 500);
  }
}

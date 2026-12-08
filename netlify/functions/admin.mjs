// The admin API: sign-in, chat, preview, publish. Pages live in /admin/.
import crypto from "node:crypto";
import * as auth from "../lib/auth.mjs";
import * as gh from "../lib/github.mjs";
import { store } from "../lib/store.mjs";
import { loadConversation, saveConversation, getJob, setJob } from "../lib/agent.mjs";

export const config = { path: "/api/admin/*" };

const STALE_MS = 16 * 60 * 1000; // a background function can't run longer than 15 minutes
const DAILY_LIMIT = Number(process.env.ADMIN_DAILY_LIMIT || 60);

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers },
  });

function missingSetup() {
  return ["ADMIN_PASSWORD", "ANTHROPIC_API_KEY", "GITHUB_TOKEN"].filter((k) => !process.env[k]);
}

function jobRunning(job) {
  return job && job.status === "running" && Date.now() - job.updatedAt < STALE_MS;
}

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
  async "POST login"(req) {
    const missing = missingSetup();
    if (missing.includes("ADMIN_PASSWORD")) return json({ error: "The admin isn't set up yet." }, 503);
    const { password } = await req.json().catch(() => ({}));
    const r = await auth.checkPassword(password, req.headers.get("x-nf-client-connection-ip"));
    if (!r.ok) return json({ error: r.error }, 401);
    return json({ ok: true }, 200, { "set-cookie": auth.sessionCookie() });
  },

  async "POST logout"() {
    return json({ ok: true }, 200, { "set-cookie": auth.clearCookie() });
  },

  async "GET state"(req) {
    const missing = missingSetup();
    if (!auth.isSignedIn(req)) return json({ signedIn: false, setupNeeded: missing.includes("ADMIN_PASSWORD") });
    const [conv, job, draft] = await Promise.all([loadConversation(), getJob(), draftInfo()]);
    return json({
      signedIn: true, missing, draft,
      transcript: conv.transcript,
      job: jobRunning(job) ? publicJob(job) : null,
    });
  },

  async "POST chat"(req) {
    const missing = missingSetup();
    if (missing.length) return json({ error: "The admin isn't fully set up yet (missing " + missing.join(", ") + ")." }, 503);
    const { message } = await req.json().catch(() => ({}));
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) return json({ error: "Type a message first." }, 400);
    if (text.length > 8000) return json({ error: "That message is too long. Keep it under 8,000 characters." }, 400);
    if (jobRunning(await getJob())) return json({ error: "Claude is still working on your last message." }, 409);

    const s = store();
    const day = "usage/" + new Date().toISOString().slice(0, 10);
    const used = (await s.get(day)) || 0;
    if (used >= DAILY_LIMIT) return json({ error: `Today's limit of ${DAILY_LIMIT} messages has been reached. Try again tomorrow.` }, 429);
    await s.set(day, used + 1);

    const job = { id: crypto.randomUUID(), status: "running", message: text, steps: ["Starting"], startedAt: Date.now() };
    await setJob(job);

    const origin = new URL(req.url).origin;
    const res = await fetch(`${origin}/.netlify/functions/agent-background`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-job-token": auth.sign("job:" + job.id) },
      body: JSON.stringify({ jobId: job.id }),
    }).catch((e) => ({ ok: false, status: 0, e }));
    if (!res.ok && res.status !== 202) {
      console.error("couldn't start agent", res.status, res.e);
      Object.assign(job, { status: "error", error: "Couldn't start Claude. Try again in a moment." });
      await setJob(job);
      return json({ error: job.error }, 502);
    }
    return json({ job: publicJob(job) });
  },

  async "GET job"(req) {
    const job = await getJob();
    const id = new URL(req.url).searchParams.get("id");
    if (!job || job.id !== id) return json({ error: "Not found" }, 404);
    if (job.status === "running" && !jobRunning(job)) {
      Object.assign(job, { status: "error", error: "That took too long and was stopped. Check the preview, then try again." });
      await setJob(job);
      const conv = await loadConversation();
      conv.transcript.push({ role: "user", text: job.message, at: job.startedAt }, { role: "error", text: job.error, at: Date.now() });
      await saveConversation(conv);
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
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex",
        "x-frame-options": "SAMEORIGIN",
      },
    });
  },

  async "POST publish"() {
    if (jobRunning(await getJob())) return json({ error: "Wait for Claude to finish first." }, 409);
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
    const conv = await loadConversation();
    conv.transcript.push({ role: "note", text: "Published. The live page updates in about a minute.", at: Date.now() });
    await saveConversation(conv);
    return json({ ok: true, draft: await draftInfo() });
  },

  async "POST discard"() {
    if (jobRunning(await getJob())) return json({ error: "Wait for Claude to finish first." }, 409);
    await gh.setBranch(gh.DRAFT, await gh.branchSha(gh.MAIN));
    // Claude's memory of the conversation refers to edits that no longer exist, so start fresh.
    const conv = await loadConversation();
    conv.messages = [];
    conv.transcript.push({ role: "note", text: "Draft discarded. The preview now matches the live page, and Claude starts fresh.", at: Date.now() });
    await saveConversation(conv);
    return json({ ok: true, draft: await draftInfo() });
  },

  async "POST new"() {
    if (jobRunning(await getJob())) return json({ error: "Wait for Claude to finish first." }, 409);
    await saveConversation({ messages: [], transcript: [] });
    return json({ ok: true });
  },
};

export default async (req) => {
  const name = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, "").replace(/\/$/, "");
  const route = routes[`${req.method} ${name}`];
  if (!route) return json({ error: "Not found" }, 404);
  if (!auth.sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const open = name === "login" || name === "logout" || name === "state";
  if (!open && !auth.isSignedIn(req)) return json({ error: "Please sign in again." }, 401);
  try {
    return await route(req);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again, or ask FlexPoint Media for help." }, 500);
  }
};

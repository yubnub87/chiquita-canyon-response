// Minimal GitHub REST client for the one file the admin edits.
import { cfg } from "./config.mjs";

export const MAIN = "main";
export const DRAFT = "draft";
export const FILE = "index.html";
const repo = () => cfg.GITHUB_REPO || "yubnub87/chiquita-canyon-response";
const api = () => cfg.GITHUB_API_URL || "https://api.github.com"; // override only for local testing

async function gh(method, path, body) {
  const res = await fetch(`${api()}/repos/${repo()}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${cfg.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "chiquita-canyon-admin",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404) return null;
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`GitHub ${method} ${path} failed (${res.status}): ${data.message || ""}`);
    err.status = res.status;
    err.github = true;
    throw err;
  }
  return data;
}

export async function branchSha(branch) {
  const ref = await gh("GET", `/git/ref/heads/${branch}`);
  return ref ? ref.object.sha : null;
}

export async function setBranch(branch, sha, force = true) {
  const exists = await branchSha(branch);
  if (exists) return gh("PATCH", `/git/refs/heads/${branch}`, { sha, force });
  return gh("POST", `/git/refs`, { ref: `refs/heads/${branch}`, sha });
}

// { ahead, behind }: how far `head` is ahead of / behind `base`.
export async function compare(base, head) {
  const c = await gh("GET", `/compare/${base}...${head}`);
  if (!c) return null;
  return { ahead: c.ahead_by, behind: c.behind_by };
}

const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const encode = (text) => Buffer.from(text, "utf8").toString("base64");

export async function readFile(branch) {
  const f = await gh("GET", `/contents/${FILE}?ref=${encodeURIComponent(branch)}`);
  if (!f) return null;
  return { text: decode(f.content), sha: f.sha };
}

export async function writeFile(branch, text, sha, message) {
  const put = (s) => gh("PUT", `/contents/${FILE}`, { message, branch, sha: s, content: encode(text) });
  let r;
  try { r = await put(sha); } catch (e) {
    // The draft moved since we read it (e.g. a retried step already saved): save on top of it.
    if (e.status !== 409 && e.status !== 422) throw e;
    const cur = await readFile(branch);
    r = await put(cur.sha);
  }
  return { sha: r.content.sha, commit: r.commit.sha };
}

export async function merge(base, head, message) {
  return gh("POST", `/merges`, { base, head, commit_message: message });
}

// Make sure the draft branch exists. If it has no unpublished changes, bring it up
// to date with main (main may have been edited directly since).
export async function ensureDraft() {
  const mainSha = await branchSha(MAIN);
  const draftSha = await branchSha(DRAFT);
  if (!draftSha) { await setBranch(DRAFT, mainSha); return; }
  const c = await compare(MAIN, DRAFT);
  if (c && c.ahead === 0 && c.behind > 0) await setBranch(DRAFT, mainSha);
}

export async function draftStatus() {
  const draftSha = await branchSha(DRAFT);
  if (!draftSha) return { changes: 0 };
  const c = await compare(MAIN, DRAFT);
  return { changes: c ? c.ahead : 0, behind: c ? c.behind : 0 };
}

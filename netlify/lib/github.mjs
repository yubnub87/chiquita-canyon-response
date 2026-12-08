// Minimal GitHub REST client for the one file the admin edits.
const API = "https://api.github.com";
export const REPO = process.env.GITHUB_REPO || "yubnub87/chiquita-canyon-response";
export const MAIN = "main";
export const DRAFT = "draft";
export const FILE = "index.html";

async function gh(method, path, body) {
  const res = await fetch(`${API}/repos/${REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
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

export async function readFile(branch) {
  const f = await gh("GET", `/contents/${FILE}?ref=${encodeURIComponent(branch)}`);
  if (!f) return null;
  return { text: Buffer.from(f.content, "base64").toString("utf8"), sha: f.sha };
}

export async function writeFile(branch, text, sha, message) {
  const r = await gh("PUT", `/contents/${FILE}`, {
    message, branch, sha, content: Buffer.from(text, "utf8").toString("base64"),
  });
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
  if (!draftSha) { await setBranch(DRAFT, mainSha); return { reset: true }; }
  const c = await compare(MAIN, DRAFT);
  if (c && c.ahead === 0 && c.behind > 0) { await setBranch(DRAFT, mainSha); return { reset: true }; }
  return { reset: false };
}

export async function draftStatus() {
  const draftSha = await branchSha(DRAFT);
  if (!draftSha) return { changes: 0 };
  const c = await compare(MAIN, DRAFT);
  return { changes: c ? c.ahead : 0, behind: c ? c.behind : 0 };
}

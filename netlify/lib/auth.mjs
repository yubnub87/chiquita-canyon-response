// Password sign-in with a signed, HttpOnly session cookie.
import crypto from "node:crypto";
import { store } from "./store.mjs";

const COOKIE = "cc_admin";
const SESSION_HOURS = 12;
const MAX_FAILURES = 10;          // per connection, per 15 minutes
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

// Signing key: SESSION_SECRET if set, otherwise derived from the admin password
// and API key, so changing the password signs everyone out.
function key() {
  const base = process.env.SESSION_SECRET ||
    `${process.env.ADMIN_PASSWORD || ""}|${process.env.ANTHROPIC_API_KEY || ""}`;
  return crypto.createHash("sha256").update("cc-admin-session|" + base).digest();
}

export function sign(text) {
  return crypto.createHmac("sha256", key()).update(text).digest("base64url");
}

function safeEqual(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

export function passwordConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function cookieValue(req) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}

export function isSignedIn(req) {
  const v = cookieValue(req);
  if (!v || !passwordConfigured()) return false;
  const [payload, mac] = v.split(".");
  if (!payload || !mac || !safeEqual(sign(payload), mac)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof exp === "number" && Date.now() < exp;
  } catch { return false; }
}

export function sessionCookie() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 3600e3 })).toString("base64url");
  return `${COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

// Only a hash of the connection address is stored, and only while it's counting failures.
function failureKey(ip) {
  return "login-fail/" + crypto.createHash("sha256").update("cc|" + (ip || "unknown")).digest("hex").slice(0, 32);
}

export async function checkPassword(password, ip) {
  if (!passwordConfigured()) return { ok: false, error: "The admin password isn't set up yet." };
  const s = store();
  const k = failureKey(ip);
  const rec = (await s.get(k)) || { count: 0, since: Date.now() };
  if (Date.now() - rec.since > FAILURE_WINDOW_MS) { rec.count = 0; rec.since = Date.now(); }
  if (rec.count >= MAX_FAILURES) return { ok: false, error: "Too many attempts. Try again in 15 minutes." };
  if (typeof password === "string" && safeEqual(password, process.env.ADMIN_PASSWORD)) {
    await s.del(k);
    return { ok: true };
  }
  rec.count += 1;
  await s.set(k, rec);
  await new Promise((r) => setTimeout(r, 600)); // slow down guessing
  return { ok: false, error: "That password isn't right." };
}

// Blocks cross-site requests: state-changing calls must come from this site's own pages.
export function sameOrigin(req) {
  if (req.method === "GET") return true;
  if (req.headers.get("x-admin") !== "1") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(req.url).host; } catch { return false; }
}

// Background function (up to 15 minutes): runs one chat turn. Called only by /api/admin/chat.
import { sign } from "../lib/auth.mjs";
import { runTurn } from "../lib/agent.mjs";
import crypto from "node:crypto";

export default async (req) => {
  if (req.method !== "POST") return new Response("", { status: 405 });
  const { jobId } = await req.json().catch(() => ({}));
  const token = req.headers.get("x-job-token") || "";
  const expected = jobId ? sign("job:" + jobId) : "";
  const a = Buffer.from(token), b = Buffer.from(expected);
  if (!jobId || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return new Response("", { status: 403 });
  await runTurn(jobId);
  return new Response("", { status: 202 });
};

// Cloudflare Worker: serves the static site, and the admin API at /api/admin/*.
// All admin state lives in one Durable Object ("Admin"), which also runs Claude.
import { DurableObject } from "cloudflare:workers";
import { loadConfig } from "./lib/config.mjs";
import { handleAdmin } from "./lib/routes.mjs";
import { step } from "./lib/agent.mjs";

export class Admin extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    loadConfig(env);
    const st = ctx.storage;
    this.s = {
      get: async (k) => (await st.get(k)) ?? null,
      set: (k, v) => st.put(k, v),
      put: (entries) => st.put(entries),
      del: (k) => st.delete(k),
      list: (prefix) => st.list({ prefix }),
      wake: () => st.setAlarm(Date.now()),
    };
  }
  fetch(req) { return handleAdmin(req, this.s); }
  // Each alarm runs one step of Claude's work, then schedules the next.
  async alarm() { if (await step(this.s)) await this.s.wake(); }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/admin/")) {
      return env.ADMIN.get(env.ADMIN.idFromName("admin")).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

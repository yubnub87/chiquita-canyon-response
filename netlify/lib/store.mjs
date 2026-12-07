// Key-value storage for the admin: Netlify Blobs on Netlify; a JSON folder when
// ADMIN_LOCAL_STORE is set (local testing only).
import { getStore } from "@netlify/blobs";
import fs from "node:fs/promises";
import path from "node:path";

function localStore(dir) {
  const file = (key) => path.join(dir, encodeURIComponent(key) + ".json");
  return {
    async get(key) {
      try { return JSON.parse(await fs.readFile(file(key), "utf8")); } catch { return null; }
    },
    async set(key, value) {
      await fs.mkdir(dir, { recursive: true });
      const tmp = file(key) + "." + process.pid + "." + Math.random().toString(36).slice(2);
      await fs.writeFile(tmp, JSON.stringify(value));
      await fs.rename(tmp, file(key)); // atomic, like Blobs
    },
    async del(key) { await fs.rm(file(key), { force: true }); },
  };
}

export function store() {
  if (process.env.ADMIN_LOCAL_STORE) return localStore(process.env.ADMIN_LOCAL_STORE);
  const s = getStore({ name: "admin", consistency: "strong" });
  return {
    get: (key) => s.get(key, { type: "json" }),
    set: (key, value) => s.setJSON(key, value),
    del: (key) => s.delete(key),
  };
}

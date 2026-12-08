// Settings from Cloudflare (Variables and Secrets), loaded once per instance.
export const cfg = {};
export function loadConfig(env) {
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") cfg[k] = v;
}
export function missingSetup() {
  return ["ADMIN_PASSWORD", "ANTHROPIC_API_KEY", "GITHUB_TOKEN"].filter((k) => !cfg[k]);
}

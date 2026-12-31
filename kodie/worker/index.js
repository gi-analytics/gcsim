// Wiki and endgame addresses all open one page, wiki.html, which reads the address itself. This sets its status and head tags.
// gi.analytics.moe/api: takes submitted configs and hands them to a reviewer. Other pages never run this code (see
// run_worker_first in wrangler.jsonc).
//   POST   /api/submit             {config, name?, note?, dps?}: checks the rules again, stores the submission for review
//   GET    /api/submissions        Bearer REVIEW_TOKEN: up to 40 stored submissions, then ?cursor=
//   DELETE /api/submissions?id=    Bearer REVIEW_TOKEN: removes one after it was dealt with
// Nothing here publishes anything. No IP address is stored; Cloudflare's rate limiter counts it for a minute.
import { checkConfig } from "../site/rules.js";
import roster from "../site/roster.json";
import { readAddress } from "../site/address.js";

const MAX_BODY = 80_000;
const KEEP_SECONDS = 365 * 24 * 3600;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const enc = new TextEncoder();
const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function submit(request, env) {
  if (request.method !== "POST") return json({ error: "POST only." }, 405);
  if (!env.SUBMISSIONS) return json({ error: "Submissions aren't open yet." }, 503);
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return json({ error: "Please submit from the site." }, 403);
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ error: "Bad request." }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "The config is too long." }, 413);
  if (env.SUBMIT_LIMIT) {
    const { success } = await env.SUBMIT_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
    if (!success) return json({ error: "Please wait a minute before sending another." }, 429);
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "The config is too long." }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "Bad request." }, 400); }
  if (!body || typeof body.config !== "string") return json({ error: "Bad request." }, 400);
  if (body.website) return json({ ok: true }); // a field people never see; bots fill it
  const r = checkConfig(body.config, roster);
  if (!r.ok) return json({ error: "This config doesn’t follow the standards:", errors: r.errors.slice(0, 30) }, 422);
  const hash = await sha256(r.config);
  if (await env.SUBMISSIONS.get(`hash:${hash}`)) return json({ error: "This exact config was already sent in." }, 409);
  const at = new Date().toISOString(), id = `sub:${at}:${hash.slice(0, 10)}`;
  await env.SUBMISSIONS.put(id, JSON.stringify({
    id, at, hash, name: clip(body.name, 60), note: clip(body.note, 500), dps: Number.isFinite(body.dps) ? Math.round(body.dps) : null,
    team: r.members.map((m) => `${m.key} C${m.cons}`), config: r.config,
  }), { expirationTtl: KEEP_SECONDS });
  await env.SUBMISSIONS.put(`hash:${hash}`, id, { expirationTtl: KEEP_SECONDS });
  return json({ ok: true });
}

// Compares by digest, so the time taken says nothing about the token.
async function allowed(request, env) {
  if (!env.REVIEW_TOKEN) return false;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const [a, b] = await Promise.all([sha256(`gi-review:${given}`), sha256(`gi-review:${env.REVIEW_TOKEN}`)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function submissions(request, env, url) {
  if (!env.SUBMISSIONS || !(await allowed(request, env))) return json({ error: "Not allowed." }, 401);
  if (request.method === "DELETE") {
    const id = url.searchParams.get("id") ?? "";
    if (!id.startsWith("sub:")) return json({ error: "Bad id." }, 400);
    await env.SUBMISSIONS.delete(id); // its hash stays, so the same config can't come straight back
    return json({ ok: true });
  }
  if (request.method !== "GET") return json({ error: "Not allowed." }, 405);
  const page = await env.SUBMISSIONS.list({ prefix: "sub:", limit: 40, cursor: url.searchParams.get("cursor") || undefined });
  const items = await Promise.all(page.keys.map((k) => env.SUBMISSIONS.get(k.name, "json")));
  return json({ items: items.filter(Boolean), cursor: page.list_complete ? null : page.cursor });
}

const INDEX = "https://gi-assets.analytics.moe/wiki/index.json"; // DATA_BASE in site/config.js
let index = null, indexAt = 0;
async function wikiIndex() {
  if (index && Date.now() - indexAt < 300_000) return index;
  try {
    const r = await fetch(INDEX, { cf: { cacheTtl: 300, cacheEverything: true }, signal: AbortSignal.timeout(2000) });
    if (r.ok) { index = await r.json(); indexAt = Date.now(); }
  } catch { /* the last copy, or the plain page */ }
  return index;
}
async function wiki(request, env, url) {
  // No request headers: one ETag for every address would answer "not modified" for a page with other tags.
  const [page, list] = await Promise.all([env.ASSETS.fetch(new Request(new URL("/wiki", url), { method: request.method })), wikiIndex()]);
  if (!list || !page.ok) return page;
  const at = readAddress(list, url.pathname), headers = new Headers(page.headers);
  headers.delete("etag");
  const res = new Response(page.body, { status: at.found ? 200 : 404, headers });
  const title = `${at.title} — GI Analytics`, here = `https://gi.analytics.moe${at.path}`, set = (name, v) => ({ element: (e) => { e.setAttribute(name, v); } });
  const out = new HTMLRewriter().on("title", { element: (e) => { e.setInnerContent(title); } }).on('meta[property="og:title"]', set("content", title));
  if (!at.found) return out.on('link[rel="canonical"], meta[property="og:url"]', { element: (e) => { e.remove(); } }).transform(res);
  return out.on('meta[name="description"], meta[property="og:description"]', set("content", at.about))
    .on('link[rel="canonical"]', set("href", here)).on('meta[property="og:url"]', set("content", here)).transform(res);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/submit") return submit(request, env);
    if (url.pathname === "/api/submissions") return submissions(request, env, url);
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    if (/^\/(wiki|endgame)(\/|$)/.test(url.pathname)) return wiki(request, env, url);
    return env.ASSETS.fetch(request);
  },
};

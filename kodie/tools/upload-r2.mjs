// Uploads kodie/site/results (data, plus any icons under results/icons/) to the R2 bucket behind
// gi-assets.analytics.moe, only the files whose content hash differs from the remote manifest.json, then uploads
// the new manifest last. Plain Node, S3-compatible API with SigV4 signing; no dependencies.
//   node kodie/tools/upload-r2.mjs --dry-run     plan only (count + bytes), no network, no credentials needed
//   node kodie/tools/upload-r2.mjs               upload
//   node kodie/tools/upload-r2.mjs --force       ignore the remote manifest and upload everything
//   --dir <path>                                 other source dir (default kodie/site/results)
//   --prefix <folder/>                           upload into this folder, with its own manifest.json (the wiki: --dir kodie/wiki --prefix wiki/)
// Credentials only from the environment: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const dir = path.resolve(args.includes("--dir") ? args[args.indexOf("--dir") + 1]
  : path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site", "results"));
const prefix = args.includes("--prefix") ? args[args.indexOf("--prefix") + 1].replace(/\/*$/, "/") : "";
const dry = flag("--dry-run");

const TYPES = { ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
const SHORT = new Set(["manifest.json", "summary.json", "wiki/manifest.json", "wiki/index.json"]); // everything else is fetched with ?v=<hash>, so it can cache a year
const cacheControl = (name) => (SHORT.has(name) ? "public, max-age=60" : "public, max-age=31536000");
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();

function walk(d, prefix = "") {
  const out = [];
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const rel = prefix + e.name;
    if (e.isDirectory()) out.push(...walk(path.join(d, e.name), rel + "/"));
    else if (TYPES[path.extname(e.name)] && rel !== "manifest.json") out.push(rel);
  }
  return out.sort();
}

const names = walk(dir);
const files = {}, sizes = {};
for (const n of names) {
  const b = fs.readFileSync(path.join(dir, n));
  files[n] = sha256(b).slice(0, 16);
  sizes[n] = b.length;
}
const manifest = { version: sha256(JSON.stringify(files)).slice(0, 12), files };
const manifestBody = Buffer.from(JSON.stringify(manifest));

// ---- SigV4 (S3, region auto) ----
function client() {
  const need = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"];
  const missing = need.filter((k) => !process.env[k]);
  if (missing.length) { console.error(`missing env: ${missing.join(", ")}`); process.exit(2); }
  const { R2_ACCOUNT_ID: acct, R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  const host = `${acct}.r2.cloudflarestorage.com`;
  return async function request(method, key, body = Buffer.alloc(0), extra = {}) {
    const uriPath = "/" + [bucket, ...key.split("/")].map((s) => encodeURIComponent(s)).join("/");
    const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const day = amz.slice(0, 8);
    const hdr = { host, "x-amz-content-sha256": sha256(body), "x-amz-date": amz, ...extra };
    const keys = Object.keys(hdr).map((k) => k.toLowerCase()).sort();
    const canonical = [method, uriPath, "", ...keys.map((k) => `${k}:${String(hdr[Object.keys(hdr).find((x) => x.toLowerCase() === k)]).trim()}`), "", keys.join(";"), hdr["x-amz-content-sha256"]].join("\n");
    const scope = `${day}/auto/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha256(canonical)].join("\n");
    const sigKey = hmac(hmac(hmac(hmac("AWS4" + secret, day), "auto"), "s3"), "aws4_request");
    const signature = crypto.createHmac("sha256", sigKey).update(toSign).digest("hex");
    hdr.authorization = `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${keys.join(";")}, Signature=${signature}`;
    delete hdr.host;
    return fetch(`https://${host}${uriPath}`, { method, headers: hdr, body: method === "PUT" ? body : undefined });
  };
}

const put = (req, key, body) => req("PUT", key, body, {
  "content-type": TYPES[path.extname(key)],
  "cache-control": cacheControl(key),
});

let remote = {};
let remoteKnown = false;
let req;
if (!dry) {
  req = client();
  if (!flag("--force")) {
    const r = await req("GET", `${prefix}manifest.json`);
    if (r.ok) { remote = (await r.json()).files ?? {}; remoteKnown = true; }
    else if (r.status !== 404) throw new Error(`remote manifest: HTTP ${r.status}`);
  }
}
const changed = names.filter((n) => remote[n] !== files[n]);
const bytes = (list) => list.reduce((s, n) => s + sizes[n], 0);
const mb = (b) => (b / 1048576).toFixed(1) + " MB";
console.log(`source ${path.relative(process.cwd(), dir) || dir}${prefix ? `, into ${prefix}` : ""}`);
console.log(`files ${names.length} (${mb(bytes(names))}), manifest version ${manifest.version}`);
console.log(`to upload: ${changed.length} files, ${mb(bytes(changed))}${dry ? " (dry run: remote manifest not consulted, assumes empty bucket)" : remoteKnown ? "" : " (no remote manifest: full upload)"} + manifest.json`);
if (dry) {
  const ext = {};
  for (const n of names) { const e = path.extname(n); ext[e] = (ext[e] ?? 0) + 1; }
  console.log("by type:", JSON.stringify(ext));
  if (!prefix) for (const n of ["summary.json", "catalog.json", "names.json"]) console.log(`  ${n}: ${n in sizes ? sizes[n] + " bytes" : "MISSING"}`);
  process.exit(0);
}

let done = 0, failed = 0;
async function send(list) {
  const queue = [...list];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let n; (n = queue.shift()); ) {
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        const r = await put(req, prefix + n, fs.readFileSync(path.join(dir, n))).catch(() => null);
        ok = !!r?.ok;
      }
      ok ? done++ : (failed++, console.error(`failed: ${n}`));
      if ((done + failed) % 50 === 0) console.log(`${done + failed}/${changed.length}`);
    }
  }));
}
// The lists that name other files by hash go up after those files, or an old file could be cached under its new hash.
const lists = changed.filter((n) => SHORT.has(prefix + n));
await send(changed.filter((n) => !lists.includes(n)));
if (!failed) await send(lists);
if (failed) { console.error(`${failed} uploads failed; manifest NOT updated`); process.exit(1); }
const r = await put(req, `${prefix}manifest.json`, manifestBody);
if (!r.ok) throw new Error(`manifest upload: HTTP ${r.status}`);
console.log(`uploaded ${done} files and manifest.json (version ${manifest.version})`);

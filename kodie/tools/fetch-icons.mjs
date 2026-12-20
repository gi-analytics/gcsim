// Mirrors the portrait / weapon / artifact-set icons the site shows into <resultsDir>/icons/ (the R2 uploader picks them up).
//   node kodie/tools/fetch-icons.mjs [resultsDir]     (default kodie/site/results)
// Icon names come from every "icon" field in <resultsDir>/catalog.json (chars, weapons, sets); the site builds URLs
// as ICON_BASE + name + ".png" (kodie/site/config.js). Skips files that exist; lists 404s at the end.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kodie = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.resolve(process.argv[2] ?? path.join(kodie, "site", "results"));
const catalog = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
const names = new Set();
(function walk(o) {
  if (!o || typeof o !== "object") return;
  for (const [k, v] of Object.entries(o)) {
    if (k === "icon" && typeof v === "string" && v) names.add(v);
    else walk(v);
  }
})(catalog);

const out = path.join(dir, "icons");
fs.mkdirSync(out, { recursive: true });
const todo = [...names].filter((n) => !fs.existsSync(path.join(out, `${n}.png`)));
const missing = [];
let done = 0;
const queue = [...todo];
async function worker() {
  for (let n; (n = queue.shift()); ) {
    const r = await fetch(`https://enka.network/ui/${n}.png`, { headers: { "User-Agent": "gi-analytics-build" } }).catch(() => null);
    if (r?.ok) { fs.writeFileSync(path.join(out, `${n}.png`), Buffer.from(await r.arrayBuffer())); done++; }
    else missing.push(`${n} (${r ? r.status : "network error"})`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
console.log(`${names.size} icons in catalog, ${names.size - todo.length} already present, ${done} downloaded, ${missing.length} failed`);
if (missing.length) console.log("missing:\n  " + missing.join("\n  "));

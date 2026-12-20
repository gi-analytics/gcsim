#!/usr/bin/env node
// Seed corpus -> site configs. Reads the KodieCalcs corpus (corpus.json, gcsim-results.json, configs/<id>.rN.txt) and writes one gcsim config per team for precompute.mjs:
//   - one calc per team (same members and constellations): the one with the highest gcsim steady-state DPS
//   - the config is the exported rN run (warm-up + counted rotations, the actions our engine performs), its duration cut
//     at the end of the last counted rotation in gcsim's own timing (the rN sample's "end" print)
//   - header: title, "# @rotation" provenance, "# @steady" gcsim steady-state DPS (first rotation excluded),
//     "# @engine" the KodieCalcs engine's DPS for the same calc; the card flags a gap over 2%
// Composed teams (compose.mjs output, --composed DIR) are copied as they are.
// --per-id keeps every calc instead of the best one per team and constellations (normalised variants share both).
// usage: node kodie/tools/corpus-site.mjs --corpus <dir> --out kodie/corpus/configs [--iters 300] [--flag 2] [--composed DIR] [--per-id]
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv.splice(i, 2)[1]; };
const dir = opt("corpus", null);
const out = opt("out", "kodie/corpus/configs");
const iters = Number(opt("iters", "300"));
const flag = Number(opt("flag", "2"));
const composed = opt("composed", null);
const perId = argv.includes("--per-id");
if (!dir) { console.error("usage: corpus-site.mjs --corpus DIR --out DIR [--iters N] [--flag %] [--composed DIR]"); process.exit(2); }

const corpus = new Map(JSON.parse(fs.readFileSync(path.join(dir, "corpus.json"), "utf8")).map((c) => [c.id, c]));
const results = JSON.parse(fs.readFileSync(path.join(dir, "gcsim-results.json"), "utf8")).filter((r) => !r.error);
const display = (m) => (m === "10000007-5" ? "Traveler (Cryo)" : m);
const best = new Map();
for (const r of results) {
  const c = corpus.get(r.id);
  const key = perId ? r.id : c.members.map((m, i) => `${m} C${c.cons[i]}`).sort().join(" · ");
  if (!best.has(key) || best.get(key).gcDps < r.gcDps) best.set(key, r);
}
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f));
let n = 0;
for (const r of best.values()) {
  const c = corpus.get(r.id);
  const title = c.members.map((m, i) => `${display(m)} C${c.cons[i]}`).join(" · ");
  const text = fs.readFileSync(path.join(dir, "configs", `${r.id}.rN.txt`), "utf8")
    .replace(/iteration=\d+/, `iteration=${iters}`)
    .replace(/duration=\d+(\.\d+)?/, `duration=${(r.endFrame / 60).toFixed(2)}`);
  const head = [
    `# ${title}. Exported from a KodieCalcs engine solve`,
    `# @rotation KodieCalcs engine solve "${c.name.replace(/[\r\n]/g, " ")}" (${c.id}): the actions our engine performs, ${r.perMember.length} members, exported 2026-12-06`,
    `# @steady ${r.gcDps} | ${r.gcLen} s rotation`,
    `# @engine ${r.oursDps} | KodieCalcs engine, same build and actions, ${r.oursLen} s rotation`,
    `# @status draft`,
  ];
  fs.writeFileSync(path.join(out, `${r.id}.txt`), head.join("\n") + "\n" + text);
  n++;
}
if (composed) for (const f of fs.readdirSync(composed).filter((f) => f.endsWith(".txt"))) {
  fs.copyFileSync(path.join(composed, f), path.join(out, `composed_${f}`)); n++;
}
console.log(`${n} configs (${best.size} engine teams from ${results.length} runs) -> ${out}`);

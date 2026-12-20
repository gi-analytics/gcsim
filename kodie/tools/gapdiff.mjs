#!/usr/bin/env node
// gapdiff.mjs: compact gap report between two gcsim result JSONs of the same team (ours vs a comparison run).
// Replaces tracing a gap by hand: every number comes from the aggregate result (gcsim -out, or kodie-batch full:true).
//
// usage: node kodie/tools/gapdiff.mjs <ours.json> <ref.json> [--samples <ours.sample.json> <ref.sample.json>] [--top 12]
//        [--labels ours,ref]
//        node kodie/tools/gapdiff.mjs --configs <ours.txt> <ref.txt> [--iters 300] [--gcsim exe] [--keep dir]
//   --configs runs both configs with gcsim.exe -out -sample (lowest OS priority, workers=2, the configs' own iterations
//   replaced by --iters), diffs them and deletes the outputs unless --keep <dir> is given.
//   A result file may be the gcsim -out JSON ({ statistics, character_details, ... }) or a bare statistics object plus
//   --names a,b,c,d. --samples (gcsim -sample) adds the loop length from print("rot ...") marks.
// Rates are per minute of the run (runs of different length compare fairly). DPS = whole-run mean for both runs.
// Per damage source the DPS change is split exactly into a hit-count part ((hits_ours - hits_ref) x dmg-per-hit_ref) and a
// per-hit part (hits_ours x (dmg-per-hit_ours - dmg-per-hit_ref)), so a gap reads as "fewer hits" or "weaker hits".
// Not in the aggregate result: per-buff / per-status uptime of characters (pkg/stats/status only tracks enemy aura and
// reaction status -> target_aura_uptime); buffs are only in sample (debug) logs, so they are left out. "Start stats" are
// gcsim's snapshot at frame 0 (character_details[].snapshot: weapon, sets' static bonuses, no mid-fight buffs).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch {}

const argv = process.argv.slice(2);
const opt = (k, n = 1) => { const i = argv.indexOf(`--${k}`); if (i < 0) return null; const v = argv.splice(i, n + 1).slice(1); return n === 1 ? v[0] : v; };
const TOP = Number(opt("top") ?? 12);
const [LA, LB] = (opt("labels") ?? "ours,ref").split(",");
const namesArg = opt("names");
const configs = opt("configs", 2);
let tmpDir = null;
if (configs) {
  const exe = opt("gcsim") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../bin/gcsim-demo.exe");
  const iters = opt("iters") ?? "300";
  const keep = opt("keep");
  tmpDir = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), "gapdiff-"));
  fs.mkdirSync(tmpDir, { recursive: true });
  const outs = configs.map((c, i) => {
    const tag = ["ours", "ref"][i], cfg = path.join(tmpDir, `${tag}.txt`);
    let t = fs.readFileSync(c, "utf8").replace(/iteration=\d+/, `iteration=${iters}`);
    t = /workers=\d+/.test(t) ? t.replace(/workers=\d+/, "workers=2") : t.replace(/options /, "options workers=2 ");
    fs.writeFileSync(cfg, t);
    const t0 = performance.now();
    execFileSync(exe, ["-c", cfg, "-out", path.join(tmpDir, `${tag}.json`), "-sample", path.join(tmpDir, `${tag}.sample.json`)], { stdio: "pipe" });
    console.error(`ran ${path.basename(c)} in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    return tag;
  });
  argv.unshift(...outs.map((t) => path.join(tmpDir, `${t}.json`)));
  argv.push("--samples", ...outs.map((t) => path.join(tmpDir, `${t}.sample.json`)));
  if (!keep) process.on("exit", () => fs.rmSync(tmpDir, { recursive: true, force: true }));
}
const samples = opt("samples", 2);
if (argv.length < 2) { console.error("usage: node kodie/tools/gapdiff.mjs <ours.json> <ref.json> [--samples a b] [--top 12]"); process.exit(2); }

function load(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const st = j.statistics ?? j;
  const names = j.character_details?.map((c) => c.name) ?? namesArg?.split(",") ?? st.character_dps.map((_, i) => `m${i}`);
  return { st, names, det: j.character_details ?? [], dur: st.duration.mean, cfg: j.config_file ?? "" };
}
const A = load(argv[0]), B = load(argv[1]);
const m = (x) => x?.mean ?? 0;
const k = (x) => (Math.abs(x) >= 1000 ? `${(x / 1000).toFixed(1)}k` : `${Math.round(x)}`);
const sg = (x) => (x > 0 ? "+" : "") + k(x);
const pct = (x) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const pm = (R, v) => (v / R.dur) * 60; // per minute
const idx = (R, n) => R.names.indexOf(n);
const members = [...new Set([...A.names, ...B.names])];
const out = [];

const dA = m(A.st.dps), dB = m(B.st.dps), gap = dA - dB;
out.push(`team DPS ${LA} ${k(dA)} vs ${LB} ${k(dB)}: gap ${sg(gap)} (${pct(gap / dB)}); duration ${A.dur.toFixed(0)}s vs ${B.dur.toFixed(0)}s; iterations ${A.st.iterations} vs ${B.st.iterations}`);

// ---- per member -----------------------------------------------------------------------------------------------------------
function member(R, n) {
  const i = idx(R, n); if (i < 0) return null;
  const acts = R.st.character_actions?.[i]?.sources ?? {};
  const fa = R.st.failed_actions?.[i] ?? {};
  const energy = Object.values(R.st.total_source_energy?.[i]?.sources ?? {}).reduce((x, v) => x + m(v), 0);
  const hits = Object.values(R.st.source_damage_instances?.[i]?.sources ?? {}).reduce((x, v) => x + m(v), 0);
  return { dps: m(R.st.character_dps[i]), share: m(R.st.character_dps[i]) / m(R.st.dps), field: m(R.st.field_time?.[i]),
    E: pm(R, m(acts.skill)), Q: pm(R, m(acts.burst)), en: pm(R, energy), hits: pm(R, hits),
    failed: Object.entries(fa).filter(([, v]) => m(v) >= 0.1).map(([t, v]) => `${t.replace("insufficient_", "no_")} ${m(v).toFixed(1)}s`).join(" ") };
}
out.push(`member      DPS ours/ref (delta)      share      field s    E/min     Q/min     energy/min  hits/min   failed ours | ref`);
const M = {};
for (const n of members) {
  const a = member(A, n), b = member(B, n); M[n] = { a, b };
  if (!a || !b) { out.push(`${n.padEnd(11)} only in ${a ? LA : LB}`); continue; }
  out.push(`${n.padEnd(11)} ${k(a.dps).padStart(6)}/${k(b.dps).padEnd(6)} (${sg(a.dps - b.dps)})`.padEnd(38)
    + ` ${(a.share * 100).toFixed(0)}/${(b.share * 100).toFixed(0)}%`.padEnd(10)
    + ` ${a.field.toFixed(0)}/${b.field.toFixed(0)}`.padEnd(11) + ` ${a.E.toFixed(1)}/${b.E.toFixed(1)}`.padEnd(10)
    + ` ${a.Q.toFixed(2)}/${b.Q.toFixed(2)}`.padEnd(10) + ` ${a.en.toFixed(1)}/${b.en.toFixed(1)}`.padEnd(12)
    + ` ${a.hits.toFixed(0)}/${b.hits.toFixed(0)}`.padEnd(11) + ` ${a.failed || "-"} | ${b.failed || "-"}`);
}

// ---- per damage source ----------------------------------------------------------------------------------------------------
const src = [];
for (const n of members) {
  const ia = idx(A, n), ib = idx(B, n);
  const SA = A.st.source_dps?.[ia]?.sources ?? {}, SB = B.st.source_dps?.[ib]?.sources ?? {};
  const HA = A.st.source_damage_instances?.[ia]?.sources ?? {}, HB = B.st.source_damage_instances?.[ib]?.sources ?? {};
  for (const s of new Set([...Object.keys(SA), ...Object.keys(SB)])) {
    const da = m(SA[s]), db = m(SB[s]);            // DPS of this source
    const ha = pm(A, m(HA[s])), hb = pm(B, m(HB[s])); // hits per minute
    const pa = ha ? (da * 60) / ha : 0, pb = hb ? (db * 60) / hb : 0; // damage per hit
    const delta = da - db;
    // exact split of the per-minute damage change: count part at the ref's per-hit damage, per-hit part at our hit count
    const countPart = ((ha - hb) * pb) / 60, hitPart = (ha * (pa - pb)) / 60;
    src.push({ n, s, da, db, ha, hb, pa, pb, delta, countPart: hb ? countPart : delta, hitPart: hb ? hitPart : 0 });
  }
}
src.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
out.push(`source (top ${TOP} by |delta|)          dmg/min ours/ref      hits/min ours/ref   dmg/hit ours/ref      delta DPS = count + per-hit`);
for (const x of src.slice(0, TOP)) {
  out.push(`${`${x.n} ${x.s}`.slice(0, 36).padEnd(36)} ${k(x.da * 60).padStart(7)}/${k(x.db * 60).padEnd(7)}`.padEnd(58)
    + ` ${x.ha.toFixed(1)}/${x.hb.toFixed(1)}`.padEnd(20) + ` ${k(x.pa)}/${k(x.pb)}`.padEnd(22)
    + ` ${sg(x.delta)} = ${sg(x.countPart)} + ${sg(x.hitPart)}`);
}
// per member, all sources: how much of the delta is hit count and how much is damage per hit (buffs, crit, reactions, gear)
const split = members.map((n) => { const xs = src.filter((x) => x.n === n); return { n, c: xs.reduce((p, x) => p + x.countPart, 0), h: xs.reduce((p, x) => p + x.hitPart, 0) }; });
out.push(`split by member (hit count | per-hit): ${split.map((x) => `${x.n} ${sg(x.c)} | ${sg(x.h)}`).join("; ")}`);
// per-hit losses that a count change hides (small |delta|, large per-hit part): often a buff or state lost inside the fight
const hidden = src.filter((x) => x.hb && Math.sign(x.hitPart) === Math.sign(gap) && Math.abs(x.hitPart) > 2 * Math.abs(x.delta) && Math.abs(x.hitPart) > 0.03 * Math.abs(gap))
  .sort((x, y) => Math.abs(y.hitPart) - Math.abs(x.hitPart)).slice(0, 3);
if (hidden.length) out.push(`per-hit losses hidden by count: ${hidden.map((x) => `${x.n} ${x.s} ${sg(x.hitPart)} (${pct(x.pa / x.pb - 1)} per hit, net ${sg(x.delta)})`).join("; ")}`);

// ---- aura uptime and reactions --------------------------------------------------------------------------------------------
const aura = (R) => { const o = {}; for (const t of R.st.target_aura_uptime ?? []) for (const [a, v] of Object.entries(t.sources ?? {})) o[a] = (o[a] ?? 0) + m(v); return o; };
const ua = aura(A), ub = aura(B);
const auraKeys = [...new Set([...Object.keys(ua), ...Object.keys(ub)])].filter((a) => Math.max(ua[a] ?? 0, ub[a] ?? 0) > 0.001);
const fmtAura = (v) => `${v.toFixed(0)}%`; // gcsim target_aura_uptime: percent of the run
if (auraKeys.length) out.push(`aura uptime ours/ref: ${auraKeys.map((a) => `${a} ${fmtAura(ua[a] ?? 0)}/${fmtAura(ub[a] ?? 0)}`).join(", ")}`);
const reac = (R) => { const o = {}; for (const c of R.st.source_reactions ?? []) for (const [r, v] of Object.entries(c.sources ?? {})) o[r] = (o[r] ?? 0) + pm(R, m(v)); return o; };
const ra = reac(A), rb = reac(B);
const rk = [...new Set([...Object.keys(ra), ...Object.keys(rb)])].filter((r) => Math.max(ra[r] ?? 0, rb[r] ?? 0) >= 0.1)
  .sort((x, y) => Math.abs((ra[y] ?? 0) - (rb[y] ?? 0)) - Math.abs((ra[x] ?? 0) - (rb[x] ?? 0)));
if (rk.length) out.push(`reactions/min ours/ref: ${rk.slice(0, 8).map((r) => `${r} ${(ra[r] ?? 0).toFixed(1)}/${(rb[r] ?? 0).toFixed(1)}`).join(", ")}`);
// per member reaction triggers (who triggers the amplifying reactions) when they differ by >= 1/min
const rm = [];
for (const n of members) {
  const ca = A.st.source_reactions?.[idx(A, n)]?.sources ?? {}, cb = B.st.source_reactions?.[idx(B, n)]?.sources ?? {};
  for (const r of new Set([...Object.keys(ca), ...Object.keys(cb)])) { const x = pm(A, m(ca[r])), y = pm(B, m(cb[r])); if (Math.abs(x - y) >= 1) rm.push(`${n} ${r} ${x.toFixed(1)}/${y.toFixed(1)}`); }
}
if (rm.length) out.push(`  by member: ${rm.slice(0, 6).join(", ")}`);

// ---- start stats (snapshot) -----------------------------------------------------------------------------------------------
const STAT = { 3: ["HP", 0], 5: ["ATK", 0], 7: ["ER", 1], 8: ["EM", 0], 9: ["CR", 1], 10: ["CD", 1] };
const ELEM = ["Pyro%", "Hydro%", "Cryo%", "Electro%", "Anemo%", "Geo%", "Dendro%", "Phys%"]; // indexes 12-19
const sd = [], statDiff = new Set();
for (const n of members) {
  const sa = A.det[idx(A, n)]?.snapshot, sb = B.det[idx(B, n)]?.snapshot;
  if (!sa || !sb) continue;
  const d = [];
  for (const [i, [name, isPct]] of Object.entries(STAT)) {
    const x = sa[i] ?? 0, y = sb[i] ?? 0;
    if (Math.abs(x - y) > (isPct ? 0.005 : Math.max(1, 0.01 * Math.abs(y)))) d.push(`${name} ${isPct ? `${(x * 100).toFixed(0)}/${(y * 100).toFixed(0)}%` : `${Math.round(x)}/${Math.round(y)}`}`);
  }
  ELEM.forEach((name, j) => { const x = sa[12 + j] ?? 0, y = sb[12 + j] ?? 0; if (Math.abs(x - y) > 0.005) d.push(`${name} ${(x * 100).toFixed(0)}/${(y * 100).toFixed(0)}`); });
  const ga = A.det[idx(A, n)], gb = B.det[idx(B, n)];
  const gear = (g) => `${g.weapon?.name} R${g.weapon?.refine} ${Object.entries(g.sets ?? {}).map(([s, c]) => `${s}${c}`).join("+")} C${g.cons ?? 0}`;
  if (gear(ga) !== gear(gb)) d.push(`gear ${gear(ga)} / ${gear(gb)}`);
  if (d.length) { sd.push(`  ${n}: ${d.join(", ")}`); statDiff.add(n); }
}
out.push(sd.length ? `start stats ${LA}/${LB} (gcsim snapshot at frame 0):` : `start stats: same for every member`, ...sd);

// ---- loop length ----------------------------------------------------------------------------------------------------------
const marks = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")).logs.filter((l) => l.event === "user" && /^rot /.test(l.msg)).map((l) => l.frame); } catch { return null; } };
if (samples) {
  const loop = (f) => { const x = marks(f); if (!x || x.length < 2) return null; const d = x.slice(1).map((v, i) => (v - x[i]) / 60); return { first: x[0] / 60, avg: d.reduce((p, q) => p + q, 0) / d.length, n: x.length }; };
  const la = loop(samples[0]), lb = loop(samples[1]);
  out.push(`loop (sample rot marks) ours/ref: ${la ? `${la.avg.toFixed(1)}s x${la.n} (first ${la.first.toFixed(1)}s)` : "no marks"} / ${lb ? `${lb.avg.toFixed(1)}s x${lb.n} (first ${lb.first.toFixed(1)}s)` : "no marks"}`);
} else if (/print\("rot/.test(A.cfg + B.cfg)) out.push(`loop: a config prints rot marks; pass --samples to show loop length`);

// ---- ranked contributors (computed) ---------------------------------------------------------------------------------------
out.push(`largest contributors to the ${sg(gap)} gap:`);
const why = (x) => {
  const c = Math.abs(x.countPart) >= Math.abs(x.hitPart);
  const dh = x.ha - x.hb, dp = x.pb ? x.pa / x.pb - 1 : 0;
  const main = !x.hb ? (x.ha ? `only ${LA} has it` : `only ${LB} has it`)
    : c ? `${Math.abs(dh).toFixed(1)} ${dh < 0 ? "fewer" : "more"} hits/min (${x.ha.toFixed(1)} vs ${x.hb.toFixed(1)})`
      : `${dp < 0 ? "weaker" : "stronger"} hits (${pct(dp)} per hit)`;
  const other = !x.hb ? "" : c ? (Math.abs(dp) > 0.02 ? `; per hit ${pct(dp)}` : "") : (Math.abs(dh) >= 0.5 ? `; hits/min ${x.ha.toFixed(1)} vs ${x.hb.toFixed(1)}` : "");
  const mm = M[x.n], ctx = [];
  if (mm?.a && mm?.b) {
    if (Math.abs(mm.a.field - mm.b.field) >= 3) ctx.push(`field ${mm.a.field.toFixed(0)} vs ${mm.b.field.toFixed(0)} s`);
    if (Math.abs(mm.a.E - mm.b.E) >= 0.2) ctx.push(`E/min ${mm.a.E.toFixed(1)} vs ${mm.b.E.toFixed(1)}`);
    if (Math.abs(mm.a.Q - mm.b.Q) >= 0.15) ctx.push(`Q/min ${mm.a.Q.toFixed(2)} vs ${mm.b.Q.toFixed(2)}`);
  }
  // a per-hit gap with equal start stats is a buff, debuff or reaction difference inside the fight; with different start stats it may be gear
  if (!c && x.hb) ctx.push(statDiff.has(x.n) ? "start stats differ" : "start stats equal: buff/reaction timing");
  return `${main}${other}${ctx.length ? ` [${x.n}: ${ctx.join(", ")}]` : ""}`;
};
// ranked by member piece (hit count or per-hit damage, summed over all the member's sources), not by single source: one
// source's count and per-hit parts often cancel (pilot: Hu Tao CA +4.1k count, -4.8k per hit), which hid the real cause
const pieces = split.flatMap((x) => [{ n: x.n, kind: "count", v: x.c }, { n: x.n, kind: "hit", v: x.h }])
  .filter((p) => Math.sign(p.v) === Math.sign(gap) || !gap).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 3);
pieces.forEach((p, i) => {
  const xs = src.filter((x) => x.n === p.n).sort((a, b) => Math.abs(b[p.kind === "count" ? "countPart" : "hitPart"]) - Math.abs(a[p.kind === "count" ? "countPart" : "hitPart"]));
  const x = xs[0];
  out.push(`  ${i + 1}. ${p.n} ${p.kind === "count" ? "hit count" : "damage per hit"}: ${sg(p.v)} DPS (${((p.v / gap) * 100).toFixed(0)}% of the gap); biggest source ${x.s}: ${why(x)}`);
});
console.log(out.join("\n"));

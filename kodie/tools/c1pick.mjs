#!/usr/bin/env node
// A higher constellation must never lower a team's DPS (2026-12-10). For each composed team: sims the composer's new pick, the OLD
// rotation (backup config) with the free-constellation characters at C1, and for Shenhe / Baizhu (C1 = 2nd Skill charge in gcsim)
// the "double Skill" variant (both charges cast in the same turn; the default already casts the 2nd charge on the next turn, since
// .skill.ready stays true). Writes the highest @steady config to --out/composed_<id>.txt and prints one table row per team.
// usage: node kodie/tools/c1pick.mjs --gcsim EXE --old DIR --new DIR --out DIR [--iters 1000] [--app APPDIR] [team id ...]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv.splice(i, 2)[1]; };
const exe = opt("gcsim"), oldDir = opt("old"), newDir = opt("new"), outDir = opt("out");
const iters = Number(opt("iters", "1000"));
const APP = opt("app", process.env.APP_DIR || "");
if (!(exe && oldDir && newDir && outDir)) { console.error("usage: c1pick.mjs --gcsim EXE --old DIR --new DIR --out DIR [ids]"); process.exit(2); }
const FREE_C1 = new Set("klee albedo nilou baizhu hutao xiao ayaka shenhe ganyu wanderer itto kokomi ayato yoimiya tartaglia eula lyney navia xianyun chiori sigewinne clorinde emilie wriothesley yaemiko cyno".split(" "));
const conv = await import(pathToFileURL(path.join(APP, "src/calcs/conventions.ts")).href);
const fold = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
const WEAPONS = new Map(JSON.parse(fs.readFileSync(path.join(APP, "src/data/generated/weapons.json"), "utf8")).map((w) => [fold(w.name), w]));
const baseRefine = (key, r) => { const w = WEAPONS.get(key); if (w.rarity === 3) return r; let b = 1; try { b = conv.baselineRefinement(w); } catch {} return Math.min(r, b); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "c1pick-"));
fs.mkdirSync(outDir, { recursive: true });

const atC1 = (t) => t.replace(/^(\w+) char (lvl=\S+) cons=0/gm, (m, k, l) => (FREE_C1.has(k) ? `${k} char ${l} cons=1` : m))
  .replace(/^(\w+ add weapon="(\w+)" refine=)(\d)/gm, (m, a, w, r) => `${a}${baseRefine(w, Number(r))}`);
const doubleSkill = (t) => t.replace(/(shenhe [^;]*?)skill\[hold=1\]/g, "$1skill[hold=1], skill[hold=1]").replace(/(baizhu [^;]*?)skill(?=[,;])/g, "$1skill, skill");

function steady(text, name) {
  const cfg = path.join(tmp, `${name}.txt`), out = path.join(tmp, `${name}.json`), smp = path.join(tmp, `${name}.sample.json`);
  fs.writeFileSync(cfg, text.replace(/options iteration=\d+/, `options iteration=${iters}`));
  execFileSync(exe, ["-c", cfg, "-out", out, "-sample", smp], { stdio: "pipe" });
  const st = JSON.parse(fs.readFileSync(out, "utf8")).statistics;
  const marks = JSON.parse(fs.readFileSync(smp, "utf8")).logs.filter((l) => l.event === "user" && /^rot /.test(l.msg)).map((l) => l.frame);
  const db = st.damage_buckets, n = Math.min(db.buckets.length, Math.ceil((st.duration.mean * 60) / db.bucket_size));
  const start = marks.length ? Math.ceil(marks[0] / db.bucket_size) : 0;
  const dmg = db.buckets.slice(start, n).reduce((x, y) => x + y.mean, 0);
  return { steady: dmg / (((n - start) * db.bucket_size) / 60), whole: st.dps.mean, firstRot: +((marks[0] ?? 0) / 60).toFixed(2) };
}
const setSteady = (t, s, w, f, note) => {
  const L = t.replace(/^# @steady .*\n/m, "").split("\n");
  L.splice(3, 0, `# @steady ${Math.round(s)} | first rotation (${f} s) excluded; whole run ${Math.round(w)}`);
  if (note) L[1] = L[1] + note;
  return L.join("\n");
};

const ids = argv.length ? argv : fs.readdirSync(newDir).filter((f) => f.endsWith(".txt")).map((f) => f.replace(/\.txt$/, ""));
const rows = [];
for (const id of ids) {
  const newT = fs.readFileSync(path.join(newDir, `${id}.txt`), "utf8");
  const oldRaw = fs.readFileSync(path.join(oldDir, `composed_${id}.txt`), "utf8");
  const cands = [["new pick", newT, ""], ["old rot at C1", atC1(oldRaw), "; old rotation at C1"]];
  const hasDbl = /\b(shenhe|baizhu) char/.test(newT);
  const res = {};
  const run = (label, text, note) => { const r = steady(text, `${id}-${label.replace(/\W+/g, "_")}`); res[label] = r; cands.push({ label, text, note, r }); };
  const all = [];
  for (const [label, text, note] of cands) { const r = steady(text, `${id}-${label.replace(/\W+/g, "_")}`); res[label] = r; all.push({ label, text, note, r }); }
  if (hasDbl) for (const [label, text, note] of cands.slice(0, 2)) {
    const t2 = doubleSkill(text); if (t2 === text) continue;
    const l2 = `${label} + double Skill`; const r = steady(t2, `${id}-${l2.replace(/\W+/g, "_")}`); res[l2] = r; all.push({ label: l2, text: t2, note: `${note}; support casts both Skill charges in its turn`, r });
  }
  const best = all.reduce((a, b) => (b.r.steady > a.r.steady ? b : a));
  fs.writeFileSync(path.join(outDir, `composed_${id}.txt`), setSteady(best.text, best.r.steady, best.r.whole, best.r.firstRot, best.note));
  const oldC0 = Number((oldRaw.match(/^# @steady (\d+)/m) ?? [])[1]);
  const f = (l) => (res[l] ? Math.round(res[l].steady) : "-");
  console.log(`${id} | oldC0 ${oldC0} | oldRot@C1 ${f("old rot at C1")} | new ${f("new pick")} | dbl(new) ${f("new pick + double Skill")} dbl(old) ${f("old rot at C1 + double Skill")} | kept ${best.label} ${Math.round(best.r.steady)}`);
}
fs.rmSync(tmp, { recursive: true, force: true });

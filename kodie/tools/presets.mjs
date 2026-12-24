#!/usr/bin/env node
// Builds the combined config dir and stamps every config with "# @presets a,b,c" (second line).
// usage: node kodie/tools/presets.mjs --library DIR --norm DIR --manifest manifest.json --out DIR --app <engine checkout>
//   --library  configs-1210 (engine library calcs with account constellations + composed teams): presets computed here
//   --norm     configs-norm (calc-norm-*.txt): presets taken from manifest.json; also recomputed here as a cross-check
// Rules: the calc-sheet baseline, taken from conventions.ts of the engine checkout (baselineConstellation,
// baselineRefinement, sharedOneCopyWeapons). Two presets plus Uncapped (every run, no stamp needed):
//   c0r0     every member passes and the team shares no one-copy weapon (weapon-banner 4*, event, battle pass, any 5*)
//   c0r0-r5  the same, with any 4* / 3* weapon allowed up to R5 (banner and battle-pass 4* at R5 too)
// A member passes when
//   constellation <= baselineConstellation, exactly C1 for the FREE_CONSTELLATION characters (limited 5* C0; Wriothesley / Yae Miko / Cyno C1; standard 5* C2); 4* characters
//   (Alyosha included, his C6 rows exist) and the Traveler: any constellation;
//   weapon: a 5* weapon only if WEAPON_SOURCES lists it (Exaiphanes Blade, quest) and refine <= baselineRefinement; any other 5*
//   fails; for c0r0 a 4* / 3* weapon only if conventions.defaultWeapon allows it (craftable, standard pool, battle pass, quest, fishing, new event),
//   at refine <= baselineRefinement; for c0r0-r5 any 4* / 3* weapon at any refine.
// A run with neither preset is shown only under Uncapped. configs-norm are classified here too (the manifest is only checked for presence).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : argv[i + 1]; };
const [lib, norm, manifestPath, out, app] = ["library", "norm", "manifest", "out", "app"].map(opt);
if (!(lib && norm && manifestPath && out && app)) { console.error("usage: presets.mjs --library DIR --norm DIR --manifest F --out DIR --app DIR"); process.exit(2); }

const conv = await import(pathToFileURL(path.join(app, "src/calcs/conventions.ts")).href);
const { WEAPON_SOURCES } = conv;
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const chars = new Map(JSON.parse(fs.readFileSync(path.join(app, "src/data/generated/characters.json"), "utf8")).map((c) => [fold(c.name), c]));
const weps = new Map(JSON.parse(fs.readFileSync(path.join(app, "src/data/generated/weapons.json"), "utf8")).map((w) => [fold(w.name), w]));
const sources = new Map(Object.entries(WEAPON_SOURCES).map(([n, s]) => [fold(n), s]));
const ALIAS = { kazuha: "kaedeharakazuha", ayaka: "kamisatoayaka", kokomi: "sangonomiyakokomi", raiden: "raidenshogun", kuki: "kukishinobu" }; // gcsim keys that differ from the display name
const unknown = new Set();

const unreviewed = new Set();
function memberOk(r5on, key, cons, wkey, r, anySource = false) {
  const c = chars.get(ALIAS[key] ?? key), w = weps.get(wkey);
  const traveler = /^(traveler|lumine|aether)/.test(key);
  if (!c && !traveler) unknown.add(`char ${key}`);
  if (!w) unknown.add(`weapon ${wkey}`);
  if (!w || (!c && !traveler)) return false;
  if (!traveler && c.rarity !== 4 && cons > conv.baselineConstellation(c)) return false;
  if (!traveler && conv.FREE_CONSTELLATION.includes(c.name) && cons !== conv.baselineConstellation(c)) return false; // free-C1 characters: exactly C1, not lower
  if (w.rarity === 5) { const s = sources.get(wkey); return !!s && r <= conv.baselineRefinement(w); }
  if (!r5on && !anySource && conv.defaultWeapon && !conv.defaultWeapon(w, c)) return false; // C0R0: only weapons a player can decide to have
  if (w.rarity === 3) return true; // 3-star weapons are free to refine (2026-12-10)
  let base = 1;
  try { base = conv.baselineRefinement(w); } catch { unreviewed.add(wkey); }
  return r <= base || (r5on && r <= 5);
}
const COMBOS = [false, true];
const name = (on) => (on ? "c0r0-r5" : "c0r0");
function membersOf(cfg) {
  const out = [];
  for (const m of cfg.matchAll(/^(\w+) char [^;]*?cons=(\d)/gm)) out.push({ key: m[1], cons: Number(m[2]) });
  for (const m of cfg.matchAll(/^(\w+) add weapon="(\w+)" refine=(\d)/gm)) Object.assign(out.find((o) => o.key === m[1]) ?? {}, { weapon: m[2], refine: Number(m[3]) });
  return out;
}
function sharedOneCopy(ms) {
  const ws = ms.map((m) => weps.get(m.weapon)).filter(Boolean).filter((w) => { try { return conv.oneCopyWeapon(w); } catch { unreviewed.add(w.name); return false; } });
  const names = ws.map((w) => w.name);
  return names.some((n, i) => names.indexOf(n) !== i);
}
const presetsOf = (cfg, anySource = false) => {
  const ms = membersOf(cfg);
  if (sharedOneCopy(ms)) return [];
  return COMBOS.filter((on) => ms.every((m) => memberOk(on, m.key, m.cons, m.weapon, m.refine, anySource))).map(name);
};
// A team (carry + members) none of whose runs wears only default weapons yet keeps the stamp of the rule before it, so it stays on the C0R0 view.
const teamOf = (cfg) => { const k = membersOf(cfg).map((m) => m.key); return `${k[0]}:${[...k].sort().join("|")}`; };
const converted = new Set(), kept = new Set();
for (const d of [lib, norm]) for (const f of fs.readdirSync(d).filter((f) => f.endsWith(".txt"))) { const t = fs.readFileSync(path.join(d, f), "utf8"); if (presetsOf(t).includes("c0r0")) converted.add(teamOf(t)); }
const stampOf = (cfg) => { const team = teamOf(cfg), p = presetsOf(cfg); if (converted.has(team) || p.includes("c0r0")) return p; const old = presetsOf(cfg, true); if (old.includes("c0r0")) kept.add(team); return old; };

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f));
const stamp = (text, presets) => { const [first, ...rest] = text.split(/\r?\n/); return [first, `# @presets ${presets.join(",")}`, ...rest].join("\n"); };
const stats = { library: 0, norm: 0 };
for (const f of fs.readdirSync(lib).filter((f) => f.endsWith(".txt"))) {
  const text = fs.readFileSync(path.join(lib, f), "utf8");
  fs.writeFileSync(path.join(out, f), stamp(text, stampOf(text))); stats.library++;
}
for (const f of fs.readdirSync(norm).filter((f) => f.endsWith(".txt"))) {
  const text = fs.readFileSync(path.join(norm, f), "utf8"), id = f.replace(/\.txt$/, "");
  if (!manifest[id]) { console.error(`${id}: not in manifest`); process.exitCode = 1; continue; }
  fs.writeFileSync(path.join(out, f), stamp(text, stampOf(text))); stats.norm++;
}
const counts = { c0r0: 0, "c0r0-r5": 0, none: 0 };
for (const f of fs.readdirSync(out)) { const p = fs.readFileSync(path.join(out, f), "utf8").split("\n")[1]; counts[p.includes("c0r0-r5") ? "c0r0-r5" : "none"]++; if (/@presets c0r0(,|$)/.test(p)) counts.c0r0++; }
console.log(`${stats.library} library/composed + ${stats.norm} norm configs -> ${out}; unknown keys: ${[...unknown].join(", ") || "none"}; unreviewed weapons: ${[...unreviewed].join(", ") || "none"}`);
console.log(`runs with c0r0: ${counts.c0r0}, with c0r0-r5: ${counts["c0r0-r5"]}, uncapped only: ${counts.none}`);
if (kept.size) console.log(`teams without a run on default weapons yet (${kept.size}, old rule kept): ${[...kept].join("  ")}`);

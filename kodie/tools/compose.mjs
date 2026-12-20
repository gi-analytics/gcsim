#!/usr/bin/env node
// Composer: builds a 4-member gcsim config from our per-character templates (kodie/templates/chars/<key>.json) and
// screens member order, driver window, driver filler and loop gate by running native gcsim.
//
// Template format (ours; written from kit text and gcsim's frame/cooldown code, never from other sites' configs):
//   key, version, written, sources[]   gcsim key, live/beta, date, where each number came from
//   build { weapon, refine, sets{key:count}, main[sands, goblet, circlet], liquid{stat:rolls}, fill?[stats], erLevels?[rolls] }
//                                      default gear; substats are standard-shaped: 2 fixed rolls of every substat + 20 liquid rolls
//                                      from "liquid", each stat capped at 10 - 2 x (main stats of that stat); rolls over a cap go to
//                                      "fill" (default cr, cd, atk%) round-robin. erLevels = the ER liquid rolls screened when the
//                                      character is a support (default template ER -4 / +0 / +4, clamped to 0..cap); the other
//                                      liquid rolls move to keep 20. --optim replaces the winner's substats with gcsim's own
//                                      -substatOptim (~10 min per team)
//   support { gate, turns[{ if, acts }] }   off-field role: the first turn whose condition holds is played each loop;
//                                      gate = when this member's main turn is ready (used for the loop gate)
//   driver { gate, window[{ id, pre?[], lines[], gate? }], filler[{ id, lines[] }] }   on-field role: window = the damage block
//                                      after the supports, pre = lines the driver plays before the supports (e.g. Arlecchino E so
//                                      the Blood-Debt Directive matures, Childe's ranged Q), gate = this window's own loop gate
//                                      (default driver.gate); filler = what it plays while waiting for the gate (screened variants)
//   support.reentry?                   condition for playing this support again while the driver waits (default support.gate)
//   support.alt?[{ id, turns, gate? }] alternative turn sets, each tried once on the best structure; kept when it scores higher
//                                      (Xilonen's "Q E N2" was removed 2026-12-07: Xilonen stays Skill-only on the site)
//   window line "@supports"            one ready support turn inside the driver window (see config())
//   teams.json: id, title, driver, supports[], cons{}, overrides{key: build fields}, gateOnly (community-calc build, not published)
// Composed loop (duration 90 s, gcsim's default fight; energy realistic, no ignore_burst_energy; target unfreezable unless
// --freezable, teams with Hydro + Cryo get a one-line "Freezable" @warn):
//   while 1 { <pre> <support turns in screened order> <driver window>
//             let t = f(); while !(gate) && f() - t < cap { if <support re-entry> { support turn } else ... else { filler } } }
//   Re-entry (2026-12-07): a support whose main turn comes up while the driver waits is played then, not on the next pass
//   (Xingqiu's 20 s Burst vs a ~17 s Hu Tao loop; Skirk's supports during her 8 s Skill cooldown). Screened on/off once on
//   the best structure.
//   gate "all" = every member's gate, "first" = driver gate && first support's gate, "driver" = driver gate only.
// Screening: (1) structure at --screen iterations (default 100) with the template ER: --full = every order x window x filler x
// gate; default staged = every order (first window/filler, both gates), then every window x filler x gate on the best --orders
// (default 2) orders; (2) the top --top structures (default 1) each get a coordinate search over the supports' ER levels (one
// support at a time, every level, keep the best, repeat until no support moves, max --passes 2). The winner is run at --iters (default 1000), after gcsim's
// -substatOptim when --optim is given. Candidates whose run errors are dropped. A one-shot gcsim run of a config costs ~1.4 s
// on this machine almost independent of iterations <= 200 (startup bound), so screening at 100 costs the same as at 50.
// Steady state (KodieCalcs headline): the final run prints the frame at the end of every loop pass; the sample's first print
// is the end of the first rotation, and "# @steady" = damage after that bucket (gcsim damage_buckets, 0.5 s) / time after it.
//
// usage: node kodie/tools/compose.mjs --gcsim <gcsim.exe> --out <dir> [--screen 50] [--iters 1000] [team id...]
//   teams come from kodie/templates/teams/teams.json; writes <out>/<team>.txt (final config, with "# @rotation" header),
//   <out>/<team>.screen.json (every candidate and its DPS) and prints wall time per team.
//   --smoke: every window x filler of the first order at 5 iterations (env SMOKE_GATE, SMOKE_WINDOW, SMOKE_FILLER narrow it;
//   KEEP_TMP=1 keeps the generated configs).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv.splice(i, 2)[1]; };
const exe = opt("gcsim", path.join(path.dirname(fileURLToPath(import.meta.url)), "../bin/gcsim.exe"));
const outDir = opt("out", "kodie/composed");
const screenIters = Number(opt("screen", "100"));
const topK = Number(opt("top", "1"));
const maxPass = Number(opt("passes", "2"));
const nOrders = Number(opt("orders", "2"));
const smoke = argv.includes("--smoke") ? (argv.splice(argv.indexOf("--smoke"), 1), true) : false;
// gate "driver" (2026-12-07): loop on the driver's own gate only, supports play whatever is ready when the loop comes round
const GATES = opt("gates", "all,first,driver").split(",");
const full = argv.includes("--full") ? (argv.splice(argv.indexOf("--full"), 1), true) : false;
const finalIters = Number(opt("iters", "1000"));
const freezable = argv.includes("--freezable") ? (argv.splice(argv.indexOf("--freezable"), 1), true) : false;
const optim = argv.includes("--optim") ? (argv.splice(argv.indexOf("--optim"), 1), true) : false;
// --fast (opt-in, 2026-12-18; default behaviour unchanged): every run goes through the long-lived runner (kodie/tools/batch.mjs) with
// one shared seed (common random numbers). Screen at --fscreen (10) iterations, keep the top --fkeep (10), re-rank them at --frerank
// (100), run the top --ffinal (3) at --iters with the rotation marks; the highest steady DPS wins. The time saved widens the search:
// the full order x window x filler x gate grid, then --frounds (3) rounds of one-step moves on the top --fbeam (5) structures over
// re-entry, alts, every support order, window repeat counts (each "while" threshold of a window scaled x0.5..1.5, each repeated
// action run in a window line +-1/+-2) and a minimum loop length (--flens, frames; 0 = none) that pads the pass with the filler or
// support re-entry. ER coordinate search on the top --ffinal structures. --truth N also runs every grid candidate at N iterations
// (another shared seed) and reports how the screen ranked them (step-1 check). Ready checks (window "if .x.ready" lines, gates) unchanged.
const fast = argv.includes("--fast") ? (argv.splice(argv.indexOf("--fast"), 1), true) : false;
const flag = (k) => (argv.includes(`--${k}`) ? (argv.splice(argv.indexOf(`--${k}`), 1), true) : false);
// Defaults (2026-12-19, after the gcsim-gap round 5 benchmark): the flags in DEFAULT_ON are on unless "--no-<flag>"
// is given (the old opt-in behaviour stays reproducible: pass every --no-<flag>); "--<flag>" is still accepted and does nothing extra.
// --support-ca and --skill-only stay opt-in.
const DEFAULT_ON = new Set("stam-guard driver-noq support-fill na-strings gate-spend ns-chain fwin fer-walk flegal support-q support-noq gate-hold bol-cycle ns-exact stam-exact".split(" "));
const dflag = (k) => { const no = flag(`no-${k}`), on = flag(k); return DEFAULT_ON.has(k) ? !no : on; };
// --driver-noq / --support-fill: see addVariants()
const driverNoQ = dflag("driver-noq");
const supportFill = dflag("support-fill");
// --ca-chain / --na-strings / --support-na (2026-12-19): see addVariants()
const caChain = flag("ca-chain"), naStrings = dflag("na-strings"), supportNA = flag("support-na"), stamGuard = dflag("stam-guard");
// --gate-spend / --ns-chain / --skill-only / --support-ca (2026-12-19 round 3): see config() and addVariants()
const gateSpend = dflag("gate-spend"), nsChain = dflag("ns-chain"), skillOnly = flag("skill-only"), supportCA = flag("support-ca");
// --gate-spend adds gates "<gate>/s" (the same gate with spent terms dropped) next to the plain ones, so the screen picks per team
const supportQ = dflag("support-q"), supportNoQ = dflag("support-noq"); // round 4 (2026-12-19): see addVariants()
// round 5 (2026-12-19): --gate-hold (config()), --split-loop / --bol-cycle / --ns-exact / --stam-exact (addVariants())
const gateHold = dflag("gate-hold"), splitLoop = dflag("split-loop"), bolCycle = dflag("bol-cycle"), nsExact = dflag("ns-exact"), stamExact = dflag("stam-exact");
const GB = [...GATES];
if (gateSpend) GATES.push(...GB.map((g) => `${g}/s`));
// --gate-hold adds "<gate>/h" (and "<gate>/sh" with --gate-spend): see config()
if (gateHold) GATES.push(...GB.map((g) => `${g}/h`), ...(gateSpend ? GB.map((g) => `${g}/sh`) : []));
// --fast finals options (opt-in, 2026-12-19; see composeFast.mjs): --ffam P, --fprev <dir>, --flegal, --fsave, --fcaps <frames,...>
const F = { screen: Number(opt("fscreen", "10")), rerank: Number(opt("frerank", "100")), keep: Number(opt("fkeep", "10")), final: Number(opt("ffinal", "3")),
  beam: Number(opt("fbeam", "5")), rounds: Number(opt("frounds", "3")), workers: Number(opt("fworkers", "2")), truth: Number(opt("truth", "0")),
  orders: Number(opt("forders", "0")), lens: opt("flens", "0,960,1020,1080,1140,1200,1260").split(",").map(Number),
  fam: Number(opt("ffam", "0")), prev: (() => { const a = []; while (argv.includes("--fprev")) a.push(opt("fprev")); return a.length ? a : null; })(), legal: dflag("flegal"), save: flag("fsave"), win: dflag("fwin"), erWalk: dflag("fer-walk"), skip: flag("fskip"),
  caps: opt("fcaps", "").split(",").filter(Boolean).map(Number) };
// calc-sheet baseline (app conventions.ts FREE_CONSTELLATION, 2026-12-10): the free-constellation limited 5-stars sit at C1
const FREE_C1 = new Set("klee albedo nilou baizhu hutao xiao ayaka shenhe ganyu wanderer itto kokomi ayato yoimiya tartaglia eula lyney navia xianyun chiori sigewinne clorinde emilie wriothesley yaemiko cyno".split(" "));
// weapon refine never above the calc-sheet baseline (conventions.ts baselineRefinement; an unlisted weapon counts as R1)
const APP = opt("app", process.env.APP_DIR || "");
const conv = await import(pathToFileURL(path.join(APP, "src/calcs/conventions.ts")).href);
const fold = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
const WEAPONS = new Map(JSON.parse(fs.readFileSync(path.join(APP, "src/data/generated/weapons.json"), "utf8")).map((w) => [fold(w.name), w]));
const baseRefine = (key, refine) => { const w = WEAPONS.get(key); if (!w) throw new Error("unknown weapon " + key); if (w.rarity === 3) return refine; let b = 1; try { b = conv.baselineRefinement(w); } catch {} return Math.min(refine, b); };
const SUB = { hp: 253.94, "hp%": 0.0496, atk: 16.54, "atk%": 0.0496, def: 19.68, "def%": 0.062, em: 19.82, cr: 0.0331, cd: 0.0662, er: 0.0551 };
// Liquid rolls: cap 10 - 2 per main stat of the same kind; total kept at the template's total.
const capOf = (b, k) => 10 - 2 * b.main.filter((m) => m === k).length;
function liquidFor(b, er) {
  const L = { ...b.liquid };
  const total = Object.values(b.liquid).reduce((x, y) => x + y, 0);
  if (er != null) L.er = er;
  for (const k of Object.keys(L)) L[k] = Math.min(L[k], capOf(b, k));
  const sum = () => Object.values(L).reduce((x, y) => x + y, 0);
  const others = () => Object.keys(L).filter((k) => k !== "er");
  // too many (more ER): take from the largest other stat; too few (less ER or caps): template stats + fill, round-robin
  while (sum() > total) { const k = others().filter((x) => L[x] > 0).sort((x, y) => L[y] - L[x])[0]; if (!k) break; L[k]--; }
  const pool = [...new Set([...others().filter((k) => b.liquid[k]), ...(b.fill ?? ["cr", "cd", "atk%"])])].filter((k) => k !== "er");
  for (let i = 0; sum() < total && i < 400; i++) {
    const room = pool.filter((k) => (L[k] ?? 0) < capOf(b, k));
    if (!room.length) break;
    const k = room[i % room.length];
    L[k] = (L[k] ?? 0) + 1;
  }
  return L;
}
const erLevels = (b) => {
  const base = liquidFor(b).er ?? 0, cap = capOf(b, "er");
  return [...new Set((b.erLevels ?? [base - 4, base, base + 4]).map((x) => Math.max(0, Math.min(cap, x))))].sort((a, c) => a - c);
};
const templateSubs = (key, b, er) => { const L = liquidFor(b, er); return `${key} add stats ${Object.entries(SUB).map(([k, v]) => `${k}=${v}*${2 + (L[k] ?? 0)}`).join(" ")};`; };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../templates");
const teams = JSON.parse(fs.readFileSync(path.join(ROOT, "teams/teams.json"), "utf8")).filter((t) => !argv.length || argv.includes(t.id))
  .sort((x, y) => argv.indexOf(x.id) - argv.indexOf(y.id)); // team ids run in the order given
const tplRaw = (k) => JSON.parse(fs.readFileSync(path.join(ROOT, "chars", `${k}.json`), "utf8"));
// team.overrides{key: build fields} (community-calc builds for gate runs) replace the template's build fields
let curTeam = null;
const tpl = (k) => { const t = tplRaw(k); const o = curTeam?.overrides?.[k]; if (o) t.build = { ...t.build, ...o }; return addVariants(k, t); };
// elements from gcsim's catalog (pkg/catalog/character.dm.go), for the freezable note
const ELEM = (() => {
  const out = {}; let cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, "../../pkg/catalog/character.dm.go"), "utf8").split("\n")) {
    const k = line.match(/^\t\tKey:\s+"(\w+)"/); if (k) { cur = k[1]; continue; }
    const e = line.match(/^\t\tElement:\s+model\.ElementType_(\w+)/); if (e && cur && !out[cur]) out[cur] = e[1];
  }
  return out;
})();
// --driver-noq / --support-fill (opt-in, 2026-12-19; without them the templates are used as written). Added to the driver's
// screened windows / fillers, so every screen (default, --beam, --fast) tries them like any template entry.
// --driver-noq: a copy of every driver window that plays the driver's Burst, with the Burst left out ("if .D.burst.ready { X } else { Y }"
//   -> Y; "if .D.burst.ready { ... }" dropped; "burst" dropped from the driver's action lists). Skipped when the window's gate needs the Burst.
//   Why: a Burst can cost the driver more than it deals: Hu Tao's Burst heals her above 50% HP, which ends her A4 Pyro DMG bonus
//   (talent text), and her Skill's HP cost keeps her low only while nothing heals her.
// --support-fill: one filler per Catalyst support, "<support> attack, charge": while the driver waits for its gate, that support
//   attacks on field (Catalyst Normal and Charged Attacks deal its element, e.g. Sucrose's Anemo attacks Swirl) instead of the driver's filler.
const CATALYST = new Set((() => { const out = []; let cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, "../../pkg/catalog/character.dm.go"), "utf8").split("\n")) {
    const k = line.match(/^\t\tKey:\s+"(\w+)"/); if (k) { cur = k[1]; continue; }
    if (cur && /^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_CATALYST/.test(line)) out.push(cur);
  }
  return out; })());
// --skill-only: Escoffier and Xilonen as supports never cast their Burst (KodieCalcs convention: Skill-only supports). Every turn,
//   alt, lead and mid turn loses its "burst" action and its ".<key>.burst.ready" condition; turns left empty or repeated are dropped.
const SKILL_ONLY = new Set(["escoffier", "xilonen"]);
const noQFix = (k) => { const qr = new RegExp(`\\s*&&\\s*\\.${k}\\.burst\\.ready\\b|\\.${k}\\.burst\\.ready\\s*&&\\s*`, "g");
  const noQ = (acts) => acts.split(", ").filter((a) => !/^burst\b/.test(a)).join(", ");
  return (turns) => turns.reduce((out, x) => { const cond = x.if.replace(qr, ""), acts = noQ(x.acts);
    if (acts && !/\.burst\./.test(cond) && !out.some((o) => o.if === cond && o.acts === acts)) out.push({ ...x, if: cond, acts }); return out; }, []); };
function addVariants(k, t) {
  // --support-noq (round 4): Escoffier and Xilonen keep their turns and also get them without the Burst as an alt ("no Q (Skill
  //   only)", the --skill-only turns), so the screen compares Burst with no Burst (2026-12-19: Skill-only lifted)
  if (supportNoQ && curTeam && k !== curTeam.driver && SKILL_ONLY.has(k) && t.support && t.support.turns.some((x) => /\bburst\b/.test(x.acts))) {
    const turns = noQFix(k)(t.support.turns);
    if (turns.length) (t.support.alt ??= []).push({ id: "no Q (Skill only)", turns, ...(/\.burst\./.test(t.support.gate ?? "") ? { gate: `.${k}.skill.ready` } : {}) });
  }
  if (skillOnly && curTeam && k !== curTeam.driver && SKILL_ONLY.has(k) && t.support) {
    const s = t.support, fix = noQFix(k);
    s.turns = fix(s.turns);
    for (const f of ["gate", "reentry"]) if (/\.burst\./.test(s[f] ?? "")) s[f] = `.${k}.skill.ready`;
    if (s.mid && /\bburst\b/.test(s.mid.acts + s.mid.if)) delete s.mid;
    s.alt = (s.alt ?? []).map((a) => ({ ...a, turns: fix(a.turns), ...(a.lead ? { lead: a.lead.filter((l) => !/\bburst\b/.test(l)) } : {}), ...(a.gate && /\.burst\./.test(a.gate) ? { gate: `.${k}.skill.ready` } : {}) })).filter((a) => a.turns.length);
  }
  // --support-q (round 4): a support turn set that never casts the support's Burst (Xilonen's template; Escoffier's "E N2 only" alt)
  //   gets two alts, screened like any alt: "+ Q after" (each turn also plays the Burst after its actions when the Burst is ready)
  //   and "+ Q first" (Burst before them); both keep the turns as written and play the Burst alone when only it is ready. The Burst
  //   is always behind ".<key>.burst.ready", so it is funded by whatever ER the ER search gives the support.
  if (supportQ && curTeam && k !== curTeam.driver && t.support) {
    const q = `.${k}.burst.ready`, noQ = (ts) => !ts.some((x) => /\bburst\b/.test(x.acts));
    const mk = (base, id, after) => ({ ...base, id, turns: [...base.turns.map((x) => ({ ...x, if: `${x.if} && ${q}`,
      acts: after ? x.acts.replace(/^([^;]*)/, "$1, burst") : `burst, ${x.acts}` })), ...base.turns, { if: q, acts: "burst" }] });
    const add = [];
    if (noQ(t.support.turns)) add.push(mk({ turns: t.support.turns }, "turns + Q after", true), mk({ turns: t.support.turns }, "turns + Q first", false));
    for (const a of t.support.alt ?? []) if (noQ(a.turns)) add.push(mk(a, `${a.id} + Q after`, true), mk(a, `${a.id} + Q first`, false));
    if (add.length) (t.support.alt ??= []).push(...add);
  }
  // --support-ca: each Catalyst support also gets an alt turn set that ends with "else attack, charge": when none of its turns is
  //   ready it still plays a Normal + Charged Attack of its element in its slot (e.g. Sucrose's Anemo Swirl that refreshes
  //   Viridescent Venerer's shred, set text: 10 s), screened like any alt
  if (supportCA && curTeam && k !== curTeam.driver && curTeam.supports.includes(k) && CATALYST.has(k) && t.support)
    (t.support.alt ??= []).push({ id: "turns, else N1C on field", turns: [...t.support.turns, { if: "1", acts: "attack, charge" }] });
  // --support-na: each Catalyst support also gets an alt turn set with "attack:2, charge" after each of its turns (it stays on field
  //   for a Normal + Charged string of its element before the next member, e.g. Sucrose's Anemo attacks Swirl); screened like any alt
  if (supportNA && curTeam && k !== curTeam.driver && curTeam.supports.includes(k) && CATALYST.has(k) && t.support)
    (t.support.alt ??= []).push({ id: "turns + N2C on field", turns: t.support.turns.map((x) => ({ ...x, acts: `${x.acts}, attack:2, charge` })) });
  if (!curTeam || k !== curTeam.driver || !t.driver) return t;
  const D = k, re = (s) => new RegExp(s.replaceAll("D", D));
  if (driverNoQ) {
    const strip = (l) => {
      let m = l.match(re("^if \\.D\\.burst\\.ready \\{ ([^{}]*) \\} else \\{ ([^{}]*) \\}$")); if (m) return m[2];
      if (re("^if \\.D\\.burst\\.ready \\{ [^{}]* \\}$").test(l)) return null;
      l = l.replace(re("if \\.D\\.burst\\.ready \\{ D burst; \\}"), "");
      return l.startsWith(`${D} `) ? l.replace(/,\s*burst\b(?=[,;])/g, "").replace(/(^\w+ )burst,\s*/, "$1") : l;
    };
    const seen = new Set(t.driver.window.map((w) => JSON.stringify([w.pre ?? [], w.lines, w.gate ?? null])));
    for (const w of [...t.driver.window]) {
      if (re("\\.D\\.burst").test(w.gate ?? t.driver.gate ?? "")) continue; // the window's loop gate needs the Burst
      const lines = w.lines.map(strip).filter((l) => l != null), pre = (w.pre ?? []).map(strip).filter((l) => l != null);
      const key = JSON.stringify([pre, lines, w.gate ?? null]);
      if (seen.has(key) || [...pre, ...lines].some((l) => re("\\.D\\.burst|^D [^;]*\\bburst\\b").test(l))) continue;
      seen.add(key);
      t.driver.window.push({ ...w, id: `${w.id} (no Q)`, ...(w.pre ? { pre } : {}), lines });
    }
  }
  if (supportFill) for (const s of curTeam.supports.filter((x) => CATALYST.has(x)))
    t.driver.filler.push({ id: `${s} N1C (support filler)`, lines: [`${s} attack, charge;`] });
  // --ca-chain: a window with a "while <cond> { D dash[charge_cancel=1], charge.., charge[final=1]; }" loop also gets copies whose loop
  //   body is "D dash[charge_cancel=1]" + r x "charge" (r = 1..3, no Final), whose earlier driver lines lose a trailing charge[final=1],
  //   and that end with one "D dash[charge_cancel=1], charge, charge[final=1];". Why (gcsim mavuika/charge.go): a Flamestrider
  //   charged attack without final keeps spinning and lands a Cyclic hit at most every 42 f; charge[final=1] adds the remaining spin
  //   plus a 45 f Final hitmark, so a Final every cycle trades Cyclic hits for fewer Finals.
  // --ns-chain (round 3): the same chains, with every dash cancel that can fall outside the Burst guarded by Nightsoul state, so
  //   no candidate errors with "nightsoul blessing expired before Mavuika could perform charge cancel" (mavuika.go
  //   NextQueueItemIsValid: the Charged Attack after a cancel dash needs the blessing). From the fork's kit: inside the Burst
  //   (status mavuika-burst, 7 s) Nightsoul does not drain and the dash is free (burst.go nightsoulConsumptionMul 0); outside it
  //   the dash costs 10 points (dash.go) plus 0.9 per 6 f on the bike during its <= 24 f travel, and the next biked Charged Attack
  //   needs >= 15 f of Nightsoul left (charge.go maxBufferedBikeChargeFrames, 1.1 points per 6 f in a CA), so a cancel dash
  //   outside the Burst needs > 20 points. Two loop modes per repeat count r = 1..3: "in Q" (loop on the Burst status as
  //   written) and "in Q + NS" (also loop while points > 25: dash 10 + travel 3.6 + one 42 f Cyclic interval in the CA 7.7 + the
  //   15 f buffer 2.75 = 24; at > 20 the pilot had 40 "blessing expired" errors in 2,220 chain candidates, all in this mode); both end with one guarded "dash cancel, C, Final", else a Final
  //   while > 3 points remain (a biked Charged Attack needs >= 15 f of Nightsoul), else nothing.
  if (caChain || nsChain) {
    const loopRe = re("^while ([^{}]+) \\{ D dash\\[charge_cancel=1\\](?:, charge)*, charge\\[final=1\\]; \\}$");
    for (const w of [...t.driver.window]) {
      const li = w.lines.findIndex((l) => loopRe.test(l)); if (li < 0) continue;
      const cond = w.lines[li].match(loopRe)[1], head = w.lines.slice(0, li).map((l) => (l.startsWith(`${D} `) ? l.replace(/, charge\[final=1\];$/, ";") : l));
      if (caChain) for (const r of [1, 2, 3]) t.driver.window.push({ ...w, id: `${w.id} [chain D*C${r} .. D*C1F]`, lines: [
        ...head, `while ${cond} { ${D} dash[charge_cancel=1]${", charge".repeat(r)}; }`, ...w.lines.slice(li + 1), `${D} dash[charge_cancel=1], charge, charge[final=1];`] });
      const st = cond.match(/(\.\w+\.status\.[\w-]+)/)?.[1];
      if (nsChain && st) for (const mode of ["in Q", "in Q + NS"]) for (const r of [1, 2, 3]) t.driver.window.push({ ...w, id: `${w.id} [NS chain ${mode} D*C${r} .. D*C1F]`, lines: [
        ...head, `while ${mode === "in Q" ? cond : `${cond} || .${D}.nightsoul.points > 25`} { ${D} dash[charge_cancel=1]${", charge".repeat(r)}; }`, ...w.lines.slice(li + 1),
        `if ${st} > 30 || .${D}.nightsoul.points > 20 { ${D} dash[charge_cancel=1], charge, charge[final=1]; } else if .${D}.nightsoul.points > 3 { ${D} charge[final=1]; }`] });
    }
  }
  // --na-strings: a window line "D <list>;" whose Normal Attack runs are broken by dashes also gets a copy where each such run of
  //   attack/dash tokens is played as full strings of the driver's normal-attack count (normalHitNum, gcsim
  //   internal/characters/<key>/attack.go) with the same number of attacks and no dash, e.g. 5 x "attack:3, dash" + "attack" ->
  //   "attack:6, attack:6, attack:4" for a 6-hit string. Why: a dash resets the string, so its later hits never land.
  // --stam-guard: a window loop "while <cond> { D <list>; }" whose list has a charge or dash (both cost stamina, gcsim
  //   pkg/core/player/stam.go) also gets a copy that stops when the player's stamina is low: "while <cond> && .stam >= 60 {" (the
  //   threshold is then scaled like any window threshold). Why: a rotation that runs out of stamina is rejected, and the loop's
  //   stamina use depends on the team's other turns, so the guard keeps the string legal without cutting it everywhere.
  if (stamGuard) for (const w of [...t.driver.window]) {
    const li = w.lines.findIndex((l) => re("^while ([^{}]+) \\{ D [^{}]*\\b(charge|dash)\\b[^{}]*; \\}$").test(l));
    if (li < 0) continue;
    const lines = w.lines.map((l, j) => (j === li ? l.replace(/^while ([^{}]+?) \{/, "while $1 && .stam >= 60 {") : l));
    t.driver.window.push({ ...w, id: `${w.id} [stamina guard]`, lines });
  }
  if (naStrings) {
    let nh = 0; try { nh = Number(fs.readFileSync(path.join(ROOT, `../../internal/characters/${D}/attack.go`), "utf8").match(/normalHitNum\s*=\s*(\d+)/)[1]); } catch {}
    const isNA = (x) => /^(attack(:\d+)?|dash)$/.test(x);
    if (nh > 1) for (const w of [...t.driver.window]) {
      let changed = false;
      const lines = w.lines.map((l) => {
        const m = l.match(re("^D ([^;{}]+);$")); if (!m) return l;
        const toks = m[1].split(", "), out = [];
        for (let i = 0; i < toks.length;) {
          if (!isNA(toks[i])) { out.push(toks[i++]); continue; }
          let j = i, n = 0, dashes = 0;
          for (; j < toks.length && isNA(toks[j]); j++) { if (toks[j] === "dash") dashes++; else n += Number(toks[j].split(":")[1] ?? 1); }
          if (!dashes || !n) { out.push(...toks.slice(i, j)); i = j; continue; }
          for (let r = n; r > 0; r -= nh) out.push(r >= nh ? `attack:${nh}` : r === 1 ? "attack" : `attack:${r}`);
          changed = true; i = j;
        }
        return `${D} ${out.join(", ")};`;
      });
      if (changed) t.driver.window.push({ ...w, id: `${w.id} [N${nh} strings]`, lines });
    }
  }
  return addVariants5(D, t, re);
}
// round 5 (2026-12-19), opt-in; all copies are screened like any template window.
const chargeStam = (D) => { // gcsim ActionStam for a Charged Attack: kit override (internal/characters/<key>/*.go) or the weapon-class default
  let src = ""; try { const dir = path.join(ROOT, `../../internal/characters/${D}`); src = fs.readdirSync(dir).filter((f) => f.endsWith(".go")).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n"); } catch {}
  const b = src.match(/func \(c \*char\) ActionStam[\s\S]*?\n}\n/)?.[0] ?? "";
  // template/character/stam.go: sword 20, polearm 25, catalyst 50, claymore (drain per second) and bow 0
  let cls = null, cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, "../../pkg/catalog/character.dm.go"), "utf8").split("\n")) {
    const k = line.match(/^\t\tKey:\s+"(\w+)"/); if (k) { cur = k[1]; continue; }
    const w = line.match(/^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/); if (w && cur === D && !cls) cls = w[1];
  }
  const def = { SWORD_ONE_HAND: 20, POLE: 25, CATALYST: 50 }[cls] ?? 0;
  const cb = b.match(/ActionCharge[\s\S]*?\n\t}/)?.[0] ?? ""; // the kit's Charged Attack branch; its largest constant return
  const rets = [...cb.matchAll(/return (\d+(?:\.\d+)?)\b/g)].map((m) => Number(m[1]));
  const full = rets.length ? Math.max(...rets) : def;
  // a "return 0" branch on an active stat mod (Hu Tao: Paramita at C1+, hutao.go) -> { status, cons }
  const z = b.match(/if c\.StatModIsActive\((\w+)\)(?: && c\.Base\.Cons >= (\d+))? \{\s*return 0/);
  const zs = z ? { status: src.match(new RegExp(`\\b${z[1]}\\s*=\\s*"([^"]+)"`))?.[1], cons: Number(z[2] ?? 0) } : null;
  return { full, zs };
};
function addVariants5(D, t, re) {
  const cons = curTeam.cons?.[D] ?? (FREE_C1.has(D) ? 1 : 0);
  // --stam-exact: next to "[stamina guard]" (flat .stam >= 60), a copy whose threshold is the stamina the next body and the lines
  //   after the loop cost (gcsim stam.go: dash 18, Charged Attack per chargeStam(); a kit's zero-cost branch counts inside the loop
  //   when the loop condition checks that status and the team's constellation unlocks it): "while <cond> && .stam >= body + tail".
  if (stamExact) {
    const cs = chargeStam(D), cost = (s, ca) => { // the costliest "D <list>;" in a line (if/else branches are alternatives)
      const acts = [...s.matchAll(new RegExp(`(?:^|[{;]\\s*)${D} ([^;{}]+);`, "g"))].map((m) => m[1].split(", "));
      const one = (a) => a.reduce((x, k) => x + (/^dash\b/.test(k) ? 18 : /^charge\b/.test(k) ? ca : 0), 0);
      return acts.length ? Math.max(...acts.map(one)) : 0; };
    for (const w of [...t.driver.window]) {
      const li = w.lines.findIndex((l) => re("^while ([^{}]+) \\{ D [^{}]*\\b(charge|dash)\\b[^{}]*; \\}$").test(l));
      if (li < 0 || /\[stamina guard/.test(w.id)) continue;
      const cond = w.lines[li].match(/^while ([^{}]+?) \{/)[1];
      const zero = cs.zs && cs.zs.status && cons >= cs.zs.cons && cond.includes(`.status.${cs.zs.status}`);
      const body = cost(w.lines[li], zero ? 0 : cs.full), tail = Math.max(0, ...w.lines.slice(li + 1).map((l) => cost(l, cs.full)));
      const thr = Math.ceil(body + tail);
      if (!thr) continue;
      t.driver.window.push({ ...w, id: `${w.id} [stamina guard exact ${thr}]`, lines: w.lines.map((l, j) => (j === li ? l.replace(/^while ([^{}]+?) \{/, `while $1 && .stam >= ${thr} {`) : l)) });
    }
  }
  // --split-loop: a driver window with no loop of its own (no "let"/"while"/"@supports") also gets a copy that plays it twice per
  //   pass, with "@refresh" between (each support's non-Burst turns that are ready, e.g. Lauma's and Ineffa's Skills at ~12 s) and
  //   the second copy's Skill/Burst behind ".D.<ability>.ready" (round 4 neuv_fli: one CA segment per loop, 57.7 vs 71.1 CA/min
  //   against the community calc's "Q E CA CA > supports' Skills > CA CA" pass)
  if (splitLoop) for (const w of [...t.driver.window]) {
    if (w.lines.some((l) => /\blet\b|\bwhile\b|@supports|@refresh/.test(l))) continue;
    const g = (l) => { const m = l.match(re("^D ([^;{}]+);$")); if (!m) return l; const out = []; let cur = [];
      for (const x of m[1].split(", ")) { const a = x.match(/^(skill|burst)\b/)?.[1];
        if (a) { if (cur.length) out.push(`${D} ${cur.join(", ")};`); cur = []; out.push(`if .${D}.${a}.ready { ${D} ${x}; }`); } else cur.push(x); }
      if (cur.length) out.push(`${D} ${cur.join(", ")};`); return out.join(" "); };
    t.driver.window.push({ ...w, id: `${w.id} [split loop]`, lines: [...w.lines, "@refresh", ...w.lines.map(g)] });
  }
  // --bol-cycle (Arlecchino; gcsim arlecchino kit): the Charged Attack absorbs the Blood-Debt Directive (level 1 = 0.65 Max HP; A1
  //   upgrades it 5 s after it is applied by the Skill's hit at ~38 f, level 2 = 1.3; Bond of Life per Skill capped at 1.45 Max HP),
  //   and every Masque Normal hit consumes 7.5% of the current Bond of Life; Masque holds while Bond >= 0.3 (from 1.45, ~20 hits).
  //   Windows: Skill (pre), optionally Normal Attacks until 340 f after it (so the Charged Attack absorbs the level-2 Directive),
  //   then the Charged Attack and full strings worth n consuming hits (N1..N6 = 1, 2, 3, 5, 6, 7 hits; n = 17, 20, 21), with or
  //   without the Burst at the end. Round 4: the community calc plays C N6 N6 N3 (17 hits) and keeps Bond at 0.95 per hit vs our 0.79.
  if (bolCycle && D === "arlecchino") {
    const pre = [`if .${D}.skill.ready { ${D} skill; }`, "let be = f();"];
    const STR = { 17: "attack:6, attack:6, attack:3", 20: "attack:6, attack:6, attack:5", 21: "attack:6, attack:6, attack:6" };
    for (const W of [0, 340]) for (const n of [17, 20, 21]) for (const q of [false, true]) t.driver.window.push({ id: `E${W ? " N.. to 340f" : ""} | C ${n} Masque hits${q ? " Q" : ""} [BoL cycle]`, pre,
      lines: [...(W ? [`while f() - be < ${W} { ${D} attack; }`] : []), `${D} charge;`, `${D} ${STR[n]};`, ...(q ? [`if .${D}.burst.ready { ${D} burst; }`] : [])], gate: `.${D}.skill.ready` });
  }
  // --ns-exact (Mavuika; gcsim mavuika dash.go/charge.go/skill.go): (a) every "skill[recast=1]" guard on ".D.nightsoul.state" also
  //   needs points > 5 (recast errors "not in nightsoul blessing" when the blessing ends between check and cast); (b) segment windows
  //   shaped like the community calc's "[D*C D*C C CF] x3 in Q": d dash-cancel Charged Attacks, c more Charged Attacks, a Final, looped
  //   while the Burst status lasts or Nightsoul covers the segment, each dash behind its own guard (status > 40 f or points > 23: dash
  //   10 + 0.9 x 2 travel ticks + one 42 f Cyclic interval 7.7 + the 15 f charge buffer 2.75), the rest only while the blessing holds.
  if (nsExact && t.driver.window.some((w) => w.lines.some((l) => l.includes(`.${D}.nightsoul.`) || /dash\[charge_cancel=1\]/.test(l)))) {
    const fix = (l) => l.replaceAll(`.${D}.nightsoul.state && !.${D}.skill.ready`, `.${D}.nightsoul.state && .${D}.nightsoul.points > 5 && !.${D}.skill.ready`);
    for (const w of t.driver.window) { w.lines = w.lines.map(fix); if (w.pre) w.pre = w.pre.map(fix); }
    for (const f of t.driver.filler) f.lines = f.lines.map(fix);
    const loopRe = re("^while (\\.D\\.status\\.[\\w-]+) > \\d+ \\{ D dash\\[charge_cancel=1\\]");
    const heads = new Map();
    for (const w of t.driver.window) { if (!w.gate || /\[/.test(w.id)) continue; const li = w.lines.findIndex((l) => loopRe.test(l)); if (li < 0) continue;
      const head = w.lines.slice(0, li).map((l) => (l.startsWith(`${D} `) ? l.replace(/, charge\[final=1\];$/, ";") : l));
      const key = JSON.stringify([w.pre ?? null, head, w.gate]); if (!heads.has(key)) heads.set(key, { w, head, st: w.lines[li].match(loopRe)[1] }); }
    for (const { w, head, st } of heads.values()) for (const d of [1, 2]) for (const c of [0, 1]) {
      const thr = Math.ceil(d * 11.8 + (d + c) * 7.7 + 8.25 + 2.75), pair = `if (${st} > 40 || .${D}.nightsoul.points > 23) && .${D}.nightsoul.state {${D} dash[charge_cancel=1], charge; }`;
      t.driver.window.push({ ...w, id: `${w.id.replace(/ \(.*$/, "")} [NS segments ${"D*C ".repeat(d)}${"C ".repeat(c)}CF]`, lines: [...head,
        `while (${st} > 60 || .${D}.nightsoul.points > ${thr}) && .${D}.nightsoul.state { ${Array(d).fill(pair).join(" ")} if .${D}.nightsoul.state && .${D}.nightsoul.points > 3 { ${D} ${"charge, ".repeat(c)}charge[final=1]; } }`] });
    }
  }
  return t;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "compose-"));
fs.mkdirSync(outDir, { recursive: true });

// 5* +20 main stat values 
const MAIN = { hp: 4780, atk: 311, "hp%": 0.466, "atk%": 0.466, "def%": 0.583, em: 186.5, er: 0.518, "pyro%": 0.466, "hydro%": 0.466,
  "electro%": 0.466, "cryo%": 0.466, "anemo%": 0.466, "geo%": 0.466, "dendro%": 0.466, "phys%": 0.583, cr: 0.311, cd: 0.622, heal: 0.359 };
const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));

function charLines(key, t, cons, subs, er) {
  const b = t.build;
  return [
    `${key} char lvl=90/90 cons=${cons} talent=${b.talent ?? "10,10,10"};`, // build.talent only in gate overrides (community calcs at 9/9/9)
    `${key} add weapon="${b.weapon}" refine=${baseRefine(b.weapon, b.refine)} lvl=90/90;`,
    ...Object.entries(b.sets).map(([s, n]) => `${key} add set="${s}" count=${n};`),
    `${key} add stats hp=${MAIN.hp} atk=${MAIN.atk} ${b.main.map((k) => `${k}=${MAIN[k]}`).join(" ")}; #main`,
    subs?.[key] ?? templateSubs(key, b, er),
  ];
}

const turnsOf = (t, alt) => (alt != null ? t.support.alt[alt] : t.support);
function supportBlock(key, t, alt, turns) {
  return (turns ?? turnsOf(t, alt).turns).map((x, i) => `${i ? "else " : ""}if ${x.if} { ${key} ${x.acts}; }`).join(" ");
}

function config(team, c, subs, iters) {
  const T = Object.fromEntries([team.driver, ...team.supports].map((k) => [k, tpl(k)]));
  const members = [team.driver, ...c.order];
  const dGate = c.window.gate ?? T[team.driver].driver.gate;
  const gBase = c.gate.replace(/\/\w+$/, ""), gSfx = c.gate.match(/\/(\w+)$/)?.[1] ?? "";
  let gates = gBase === "all"
    ? members.map((k) => (k === team.driver ? dGate : T[k].support.gate)).filter(Boolean)
    : gBase === "driver" ? [dGate]
    : [dGate, T[c.order[0]].support.gate].filter(Boolean);
  // --gate-spend (round 3): a gate term ".K.A.ready" on an ability that the wait loop's own filler casts (Neuvillette's filler
  //   "E/Q when off cooldown, CA" casts his Skill at cd < 4 s) holds only between the cooldown ending and the filler's next cast, so
  //   the wait runs to its cap (round 2: 42 s Neuvillette loops for a ~26 s cycle). Such a term is dropped from the gate (the filler
  //   already plays the ability on cooldown), and the window's own unconditional cast of it becomes "if .K.A.ready { K A; }" so the
  //   window never stands idle on that cooldown. Terms on abilities the filler does not cast are unchanged. Applied only to the "/s"
  //   gates (round 3 consolidated run: applied to every gate, it cost neuv_cli 5.5k, since the plain gate was no longer screened).
  const spent = gateSpend && gSfx.includes("s") ? [...new Set(gates.join(" ").match(/\.\w+\.(skill|burst)\.ready\b/g) ?? [])].filter((g) => {
    const [, K, A] = g.split("."); return c.filler.lines.some((l) => new RegExp(`(^|[{;]\\s*)${K} (?:[^{};]*, )?${A}\\b`).test(l)); }) : [];
  if (spent.length) gates = gates.map((g) => spent.reduce((x, s) => x.replaceAll(s, "1"), g)).filter((g) => g.trim() !== "1");
  if (!gates.length) gates = ["1"];
  const guard = (l) => { for (const s of spent) { const [, K, A] = s.split("."), m = l.match(new RegExp(`^${K} ([^;{}]+);$`)); if (!m) continue;
    const out = []; let cur = [];
    for (const x of m[1].split(", ")) if (new RegExp(`^${A}\\b`).test(x)) { if (cur.length) out.push(`${K} ${cur.join(", ")};`); cur = []; out.push(`if .${K}.${A}.ready { ${K} ${x}; }`); } else cur.push(x);
    if (cur.length) out.push(`${K} ${cur.join(", ")};`); l = out.join(" "); } return l; };
  // re-entry "any" (default): any of the support's turns is ready; "main": its main turn (support.reentry ?? support.gate); false: off
  const reCondU = (k) => c.reentry === "main" ? (T[k].support.reentry ?? turnsOf(T[k], c.alt?.[k]).gate ?? T[k].support.gate) : turnsOf(T[k], c.alt?.[k]).turns.map((x) => `(${x.if})`).join(" || ");
  // --gate-hold (round 5, "/h" gates): a re-entry turn that casts an ability whose ".K.A.ready" is a loop-gate term spends that
  //   ability while the loop waits for it, so the gate never holds and every wait runs to its cap (round 4 neuv_fli: Furina's
  //   Burst re-cast on cooldown under gate "all", 1800 f waits). Such turns are left out of the wait loop (the support plays them
  //   in its ordered slot of the next pass); a support with no other turn leaves re-entry. Window turns and "@supports" unchanged.
  const held = gSfx.includes("h") ? [...new Set(gates.join(" ").match(/\.\w+\.(skill|burst)\.ready\b/g) ?? [])] : [];
  const reTurns = (k) => turnsOf(T[k], c.alt?.[k]).turns.filter((x) => !held.some((g) => { const [, K, A] = g.split("."); return K === k && new RegExp(`(^|, )${A}\\b`).test(x.acts); }));
  const reCond = (k) => { if (!held.length) return reCondU(k); const any = reTurns(k).map((x) => `(${x.if})`).join(" || ");
    return !any ? "" : c.reentry === "main" ? `(${reCondU(k)}) && (${any})` : any; };
  const re = c.reentry === false ? [] : c.order.filter((k) => reCond(k));
  const re0 = c.reentry === false ? [] : c.order.filter((k) => reCondU(k));
  // "@supports" in a window's lines (2026-12-07): one ready support turn mid-window (re-entry conditions; "any" when re-entry is off),
  // e.g. Navia "hE N3D N2 > Xilonen E N2 > hE N3D N2"
  const midKeys = re0.length ? re0 : c.order;
  const midCond = (k) => (re0.length ? reCondU(k) : turnsOf(T[k], c.alt?.[k]).turns.map((x) => `(${x.if})`).join(" || "));
  const mid = midKeys.map((k, i) => `${i ? "else " : ""}if ${midCond(k)} { ${supportBlock(k, T[k], c.alt?.[k])} }`).join(" ");
  // "@refresh" (round 5, --split-loop windows): each support's turns that do not cast its Burst, every support in turn
  const refresh = c.order.map((k) => supportBlock(k, T[k], c.alt?.[k], turnsOf(T[k], c.alt?.[k]).turns.filter((x) => !/\bburst\b/.test(x.acts)))).filter(Boolean).join(" ");
  const expand = (l) => (l.trim() === "@supports" ? mid : l.trim() === "@refresh" ? refresh : l);
  const wait = [...re.map((k, i) => `${i ? "else " : ""}if ${reCond(k)} { ${supportBlock(k, T[k], c.alt?.[k], held.length ? reTurns(k) : undefined)} }`),
    re.length ? `else { ${c.filler.lines.join(" ")} }` : c.filler.lines.join(" ")].join(" ");
  const els = members.map((k) => ELEM[k]);
  const canFreeze = els.includes("Water") && els.includes("Ice");
  return [
    `# ${team.title}. Composed from KodieCalcs templates (${members.map((k) => `${k} ${T[k].written}`).join(", ")})`,
    `# @rotation composer: order ${c.order.join(" > ")} > ${team.driver};${Object.entries(c.alt ?? {}).map(([k, i]) => ` ${k} turns "${T[k].support.alt[i].id}";`).join("")} window "${c.window.id}"; filler "${c.filler.id}"; gate ${c.gate}; re-entry ${c.reentry === false ? "off" : c.reentry ?? "any"}${c.minLen ? `; min loop ${c.minLen} f` : ""}${c.maxWait ? `; max wait ${c.maxWait} f` : ""}`,
    `# @status draft`,
    ...(canFreeze && !freezable ? [`# @warn Freezable team; DPS is on an unfreezable target.`] : []),
    ...(spent.length ? [`# @gate-spend ${spent.join(", ")} dropped from the loop gate (the filler casts it on cooldown)`] : []),
    ...(team.gateOnly ? [`# @warn Community-calc build for the publish gate (${Object.entries(team.overrides ?? {}).map(([k, o]) => `${k} ${JSON.stringify(o)}`).join("; ")}); not the published build.`] : []),
    `# @er ${members.map((k) => `${k} ${liquidFor(T[k].build, c.er?.[k]).er ?? 0}`).join(", ")} (ER liquid rolls)`,
    ...members.flatMap((k) => [...charLines(k, T[k], team.cons?.[k] ?? (FREE_C1.has(k) ? 1 : 0), subs, c.er?.[k]), ""]),
    `options iteration=${iters} duration=90 swap_delay=12;`,
    // radius=2 pos=0,2.4 = gcsim's own sample/UI target (2026-12-07): the default sits on the player (0,0, r 1) and forward hitboxes
    // miss it (Navia's Rosula Shardshot pellets, Yae CA; same fix as the repo exporter cd11025)
    `target lvl=100 resist=0.1 radius=2 pos=0,2.4${freezable ? "" : " freeze_resist=1"};`,
    `energy every interval=480,720 amount=1;`,
    `active ${c.order[0]};`,
    `while 1 {`,
    ...(c.minLen ? [`  let lp0 = f();`] : []), // --fast minimum loop length (frames from the pass start)
    ...(c.window.pre ?? []).map((l) => `  ${expand(guard(l))}`),
    ...c.order.map((k) => `  ${supportBlock(k, T[k], c.alt?.[k])}`),
    ...c.window.lines.map((l) => `  ${expand(guard(l))}`),
    `  let t = f();`,
    // c.maxWait (--fcaps, 2026-12-19): the wait cap in frames (default 1800)
    c.minLen ? `  while (!(${gates.join(" && ")}) || f() - lp0 < ${c.minLen}) && f() - t < ${c.maxWait ?? 1800} { ${wait} }`
      : `  while !(${gates.join(" && ")}) && f() - t < ${c.maxWait ?? 1800} { ${wait} }`,
    ...(c.marks ? [`  print("rot ", f());`] : []),
    `}`,
  ].join("\n") + "\n";
}

function sim(text, name, iters, sample) {
  const cfg = path.join(tmp, `${name}.txt`), out = path.join(tmp, `${name}.json`), smp = path.join(tmp, `${name}.sample.json`);
  fs.writeFileSync(cfg, text);
  execFileSync(exe, ["-c", cfg, "-out", out, ...(sample ? ["-sample", smp] : [])], { stdio: "pipe" });
  const st = JSON.parse(fs.readFileSync(out, "utf8")).statistics;
  const waits = st.failed_actions.map((f, i) => Object.entries(f).filter(([, v]) => v.mean > 0.1).map(([k, v]) => `m${i} ${k} ${v.mean.toFixed(1)}s`)).flat();
  const bursts = st.character_actions.map((x) => +(x.sources?.burst?.mean ?? 0).toFixed(2));
  const r = { dps: st.dps.mean, sd: st.dps.sd, waits, bursts };
  if (sample) {
    // steady state: first rotation (up to the first "rot" print of the sample) excluded, gcsim's 0.5 s damage buckets after it
    const marks = JSON.parse(fs.readFileSync(smp, "utf8")).logs.filter((l) => l.event === "user" && /^rot /.test(l.msg)).map((l) => l.frame);
    const db = st.damage_buckets, n = Math.min(db.buckets.length, Math.ceil((st.duration.mean * 60) / db.bucket_size));
    const start = marks.length ? Math.ceil(marks[0] / db.bucket_size) : 0;
    const dmg = db.buckets.slice(start, n).reduce((x, y) => x + y.mean, 0);
    r.steady = { dps: dmg / (((n - start) * db.bucket_size) / 60), firstRot: +((marks[0] ?? 0) / 60).toFixed(2), rots: marks.length };
  }
  return r;
}

// gcsim's own substat optimizer; returns { key: "<key> add stats ...;" } lines for the substats.
function optimizeSubs(text, name) {
  const cfg = path.join(tmp, `${name}.opt-in.txt`), out = path.join(tmp, `${name}.opt.txt`);
  fs.writeFileSync(cfg, text);
  execFileSync(exe, ["-c", cfg, "-substatOptim", "-out", out], { stdio: "pipe" });
  const subs = {};
  for (const line of fs.readFileSync(out, "utf8").split(/\r?\n/)) {
    const m = line.match(/^(\w+) add stats (?!hp=4780 atk=311)(.*;)/);
    if (m && !line.includes("#main")) subs[m[1]] = `${m[1]} add stats ${m[2]}`;
  }
  return subs;
}

const summary = [];
for (const team of teams) {
  const t0 = performance.now();
  curTeam = team;
  // --fskip (round 3): resumable batches; a team whose <out>/<id>.screen.json exists is skipped (each team writes it when it finishes)
  if (fast && F.skip && fs.existsSync(path.join(outDir, `${team.id}.screen.json`))) { console.log(`${team.id}: skipped (result exists)`); continue; }
  if (fast) { // --fast: kodie/tools/composeFast.mjs
    const { fastTeam } = await import("./composeFast.mjs");
    summary.push(await fastTeam(team, { config, tpl, liquidFor, erLevels, perms, GATES, F, outDir, finalIters, maxPass }));
    continue;
  }
  const T = tpl(team.driver);
  const S = Object.fromEntries(team.supports.map((k) => [k, tpl(k)]));
  const cands = [];
  for (const order of perms(team.supports)) for (const window of T.driver.window) for (const filler of T.driver.filler)
    for (const gate of GATES) cands.push({ order, window, filler, gate });
  if (smoke) { // --smoke: every window x filler once (first order, gate first) at 5 iterations; prints errors only
    for (const c of cands.filter((c) => c.order.join() === team.supports.join() && c.gate === (process.env.SMOKE_GATE ?? "first") && (!process.env.SMOKE_WINDOW || c.window.id === process.env.SMOKE_WINDOW) && (!process.env.SMOKE_FILLER || c.filler.id === process.env.SMOKE_FILLER))) {
      try { const r = sim(config(team, c, null, 5), `${team.id}-smoke-${c.window.id.replace(/[^A-Za-z0-9]+/g, "_")}-${c.filler.id.replace(/[^A-Za-z0-9]+/g, "_")}`, 5); console.log(`${team.id} "${c.window.id}" "${c.filler.id}": ok ${Math.round(r.dps)} Q ${JSON.stringify(r.bursts)} ${r.waits.join(", ")}`); } catch (e) { console.log(`${team.id} "${c.window.id}" "${c.filler.id}": ${String(e.stderr ?? e.message).trim().split("\n").pop()}`); }
    }
    continue;
  }
  const rows = [];
  const same = (a, b) => a.order.join() === b.order.join() && a.window.id === b.window.id && a.filler.id === b.filler.id && a.gate === b.gate && (a.reentry ?? "any") === (b.reentry ?? "any") && JSON.stringify(a.alt ?? {}) === JSON.stringify(b.alt ?? {});
  const run = (c, tag) => {
    try { const r = { ...c, ...sim(config(team, c, null, screenIters), `${team.id}-${tag}`, screenIters) }; rows.push(r); return r; }
    catch (e) { const r = { ...c, error: String(e.stderr ?? e.message).trim().split("\n").pop() }; rows.push(r); return r; }
  };
  if (full) cands.forEach((c, i) => run(c, i));
  else {
    // staged (default): every support order with the first window/filler and gate "first" (all 5 wave-1 winners), then every window x filler x gate
    // on the best --orders orders. Same winner as the full grid on the 5 wave-1 teams' screens (order dominates the spread).
    cands.filter((c) => c.window === T.driver.window[0] && c.filler === T.driver.filler[0] && c.gate === "first").forEach((c, i) => run(c, `o${i}`));
    const okO = rows.filter((r) => !r.error).sort((a, b) => b.dps - a.dps);
    const orders = [...new Set(okO.map((r) => r.order.join(">")))].slice(0, nOrders);
    cands.filter((c) => orders.includes(c.order.join(">")) && !rows.some((r) => same(r, c))).forEach((c, i) => run(c, `w${i}`));
  }
  { // re-entry "main" and off, once each, on the best structure so far
    const b = rows.filter((r) => !r.error).sort((a, b) => b.dps - a.dps)[0];
    if (b) for (const m of ["main", false]) run({ order: b.order, window: b.window, filler: b.filler, gate: b.gate, reentry: m }, `re${m}`);
  }
  for (const k of team.supports) (S[k].support.alt ?? []).forEach((_, i) => { // alternative support turn sets, once each on the best so far
    const b = rows.filter((r) => !r.error).sort((x, y) => y.dps - x.dps)[0];
    if (b) run({ order: b.order, window: b.window, filler: b.filler, gate: b.gate, reentry: b.reentry, alt: { ...(b.alt ?? {}), [k]: i } }, `alt-${k}${i}`);
  });
  const tScreen = performance.now();
  const ok1 = rows.filter((r) => !r.error).sort((a, b) => b.dps - a.dps);
  if (!ok1.length) { console.log(`${team.id}: every candidate failed, e.g. ${rows[0].error}`); summary.push({ id: team.id, error: rows[0].error }); continue; }
  // stage 2: ER levels per support, coordinate search on the top structures
  const erRows = [];
  for (const base of ok1.slice(0, topK)) {
    // the driver's ER is screened too (2026-12-07: Childe got one Burst per 90 s at the template's 0 ER rolls)
    const B = { [team.driver]: T.build, ...Object.fromEntries(team.supports.map((k) => [k, S[k].build])) };
    let cur = { ...base, er: Object.fromEntries(Object.entries(B).map(([k, b]) => [k, liquidFor(b).er ?? 0])) };
    for (let pass = 0; pass < maxPass; pass++) {
      let moved = false;
      for (const k of Object.keys(B)) for (const lv of erLevels(B[k])) {
        if (lv === cur.er[k]) continue;
        const r = run({ order: base.order, window: base.window, filler: base.filler, gate: base.gate, reentry: base.reentry, alt: base.alt, er: { ...cur.er, [k]: lv } }, `er${erRows.length}`);
        erRows.push(r);
        if (!r.error && r.dps > cur.dps) { cur = r; moved = true; }
      }
      if (!moved) break;
    }
    erRows.push({ ...cur, top: true });
  }
  const tEr = performance.now();
  const ok = rows.filter((r) => !r.error).sort((a, b) => b.dps - a.dps);
  const best = ok[0];
  const finalSubs = optim ? optimizeSubs(config(team, best, null, screenIters), `${team.id}-best`) : null;
  const text = config(team, { ...best, marks: true }, finalSubs, finalIters);
  const fin = sim(text, `${team.id}-final`, finalIters, true);
  // same structure at the template ER, for the ER effect (1000 iterations too)
  const baseFin = best.er && Object.entries(best.er).some(([k, v]) => v !== (liquidFor((k === team.driver ? T : S[k]).build).er ?? 0))
    ? sim(config(team, { ...best, er: null, marks: true }, null, finalIters), `${team.id}-baseer`, finalIters, true) : fin;
  const tEnd = performance.now();
  const head = text.split("\n");
  head.splice(3, 0, `# @steady ${Math.round(fin.steady.dps)} | first rotation (${fin.steady.firstRot} s) excluded; whole run ${Math.round(fin.dps)}`);
  fs.writeFileSync(path.join(outDir, `${team.id}.txt`), head.join("\n"));
  const s2 = (a, b) => +((b - a) / 1000).toFixed(1);
  const timing = { screen: s2(t0, tScreen), er: s2(tScreen, tEr), final: s2(tEr, tEnd), optim, total: s2(t0, tEnd), candidates: rows.length - erRows.length, erRuns: erRows.filter((r) => !r.top).length };
  const members = [team.driver, ...best.order];
  const er = Object.fromEntries(members.map((k) => [k, liquidFor((k === team.driver ? T : S[k]).build, best.er?.[k]).er ?? 0]));
  const res = { id: team.id, dps: Math.round(fin.dps), steady: Math.round(fin.steady.dps), firstRot: fin.steady.firstRot,
    baseErDps: Math.round(baseFin.dps), baseErSteady: Math.round(baseFin.steady.dps), er, bursts: Object.fromEntries(members.map((k, i) => [k, fin.bursts[i]])),
    baseBursts: Object.fromEntries(members.map((k, i) => [k, baseFin.bursts[i]])), waits: fin.waits,
    best: `${best.order.join(">")} "${best.window.id}" "${best.filler.id}" ${best.gate} re-entry ${best.reentry === false ? "off" : best.reentry ?? "any"}${Object.entries(best.alt ?? {}).map(([k, i]) => ` ${k} "${S[k].support.alt[i].id}"`).join("")}`, timing };
  summary.push(res);
  fs.writeFileSync(path.join(outDir, `${team.id}.screen.json`), JSON.stringify({ team, timing, final: fin, result: res,
    candidates: rows.map((r) => ({ order: r.order.join(">"), window: r.window.id, filler: r.filler.id, gate: r.gate, reentry: r.reentry ?? "any", alt: r.alt, er: r.er, dps: r.dps && Math.round(r.dps), bursts: r.bursts, waits: r.waits, error: r.error })) }, null, 1));
  console.log(`${team.id}: steady ${res.steady} (whole ${res.dps}, template ER ${res.baseErDps}) | ${res.best} | ER ${JSON.stringify(er)} | Q ${JSON.stringify(res.bursts)} (template ER ${JSON.stringify(res.baseBursts)}) | ok ${ok1.length}/${cands.length} spread ${Math.round(ok1.at(-1).dps)}..${Math.round(ok1[0].dps)} | waits ${fin.waits.join(", ") || "-"} | ${JSON.stringify(timing)}`);
}
fs.writeFileSync(path.join(outDir, `summary-${Date.now()}.json`), JSON.stringify(summary, null, 1));
if (process.env.KEEP_TMP) console.log(`configs kept in ${tmp}`); else fs.rmSync(tmp, { recursive: true, force: true });
if (fast) (await import("./composeFast.mjs")).closeFast();

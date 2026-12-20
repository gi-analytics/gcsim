#!/usr/bin/env node
// Runs every gcsim config in a folder and writes what kodie/site reads:
//   <name>.json   the full gcsim result (the team calc page renders it)
//   index.json    one leaderboard entry per team: members, builds, DPS, cost
//   summary.json  the small first-paint index: what the leaderboard and tier list cards read (tools/summary.mjs)
//   catalog.json  rarity, element, weapon class and icon of every character, weapon and set in index.json
//   names.json    gcsim's English character, weapon and artifact names keyed like the results
// Visitors to precomputed pages never download the wasm.
//
// usage: node kodie/tools/precompute.mjs (--wasm kodie/smoke/main.wasm | --native gcsim.exe) --configs DIR --out DIR [--iters N]
//          [--reuse] [--publish]   --reuse keeps a result whose config only differs in "#" lines; --publish lists publishable teams only
//   --native runs the native gcsim binary (multi-core, much faster than the wasm in Node) on the same config.
// Config header comments:
//   first line "# Title. More text"   page title up to the first period
//   "# @version beta"                 marks a beta run (default live)
//   "# @warn text"                    a caveat shown on the leaderboard card (repeatable)
//   "# @rotation text"                where the rotation comes from (source name, URL, date)
//   "# @ref DPS | date version | URL" an outside DPS number for the same team (validation only)
//   "# @status checked"               a person has reviewed the rotation (default draft)
//   "# @presets a,b"                  investment presets the run satisfies (c0r0, norm, c0r0-r5, norm-r5; kodie/tools/presets.mjs)
//   "# @steady DPS | rotation s"      steady-state DPS (first rotation excluded, KodieCalcs headline convention); shown as
//                                     the team's DPS, the whole-run gcsim DPS stays in wholeRun
//   "# @engine DPS | text"            the same team on the KodieCalcs engine (cross-check; gap shown on the card)
//   "# @gate pass|fail|no-calc | text" community-calc publish gate for composed teams
//   "# @explained text"               why a gcsim-vs-engine gap or a gate failure is what it is (needed before publishing)
// Publish rule: nothing goes public with an unexplained gap. A team is publishable when
//   - engine teams: |gcsim / engine - 1| <= 0.5% (Monte Carlo noise at 300 iterations), or an "@explained" line;
//   - composed teams: "@gate pass", or "@gate fail" with an "@explained" line. "no-calc" teams are held.
// --publish writes only publishable teams to index.json; without it every team is listed with its "held" reasons.
// Every run also gets automatic checks (see checks()).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { writeSummary } from "./summary.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc), []),
);
if (!(args.wasm || args.native) || !args.configs || !args.out) {
  console.error("usage: precompute.mjs (--wasm F | --native EXE) --configs DIR --out DIR [--iters N]");
  process.exit(2);
}
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function header(name, cfg) {
  const lines = cfg.split(/\r?\n/);
  const first = lines.find((l) => l.trim());
  const title = first?.startsWith("#") && !first.startsWith("# @")
    ? first.replace(/^#\s*/, "").split(/[.~]/)[0].trim() || name
    : name.replace(/_/g, " ");
  const directive = (k) => lines.filter((l) => l.startsWith(`# @${k} `)).map((l) => l.slice(k.length + 4).trim());
  const ref = directive("ref").map((r) => {
    const [dps, when, url] = r.split("|").map((x) => x.trim());
    return { dps: Number(dps.replace(/[^\d.]/g, "")), when, url };
  });
  const pair = (k) => { const v = directive(k)[0]; if (!v) return null; const [a, b] = v.split("|").map((x) => x.trim()); return { dps: Number(a), text: b ?? "" }; };
  return {
    title, version: directive("version")[0] ?? "live", warn: directive("warn"),
    rotation: directive("rotation"), ref, status: directive("status")[0] ?? "draft",
    presets: (directive("presets")[0] ?? "").split(",").map((x) => x.trim()).filter(Boolean), steady: pair("steady"), engineCheck: pair("engine"),
    gate: (() => { const g = directive("gate")[0]; if (!g) return null; const [v, t] = g.split("|").map((x) => x.trim()); return { verdict: v, text: t ?? "" }; })(),
    explained: directive("explained"),
  };
}

// --- catalog: rarity / element / weapon class from pkg/catalog, icon names from the UI's asset maps ---
const ELEMENT = { Fire: "pyro", Water: "hydro", Ice: "cryo", Electric: "electro", Wind: "anemo", Rock: "geo", Grass: "dendro" };
const WEAPON = { SWORD_ONE_HAND: "sword", CLAYMORE: "claymore", POLE: "polearm", BOW: "bow", CATALYST: "catalyst" };

function scanDm(file, fields) {
  const out = {};
  let cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, "pkg/catalog", file), "utf8").split("\n")) {
    const key = line.match(/^\t\tKey:\s+"(\w+)"/);
    if (key) { cur = out[key[1]] = {}; continue; }
    if (!cur) continue;
    for (const [field, re] of Object.entries(fields)) {
      const m = line.match(re);
      if (m && cur[field] == null) cur[field] = m[1];
    }
  }
  return out;
}
const assets = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "ui/packages/workers/src/assets", f), "utf8"));

// Icon names (game data) for characters and sets newer than the UI asset maps; the asset maps win once they have them.
const EXTRA_ICONS = {
  chars: { valeriy: "UI_AvatarIcon_Valeriy", vesna: "UI_AvatarIcon_Vesna", vodyanitsa: "UI_AvatarIcon_Vodyanitsa" },
  sets: { epochaladvent: "UI_RelicIcon_15049_4" },
};

function catalog(used) {
  const chars = scanDm("character.dm.go", {
    rarity: /^\t\tRarity:\s+model\.QualityType_QUALITY_(\w+)/,
    element: /^\t\tElement:\s+model\.ElementType_(\w+)/,
    weapon: /^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/,
  });
  const weapons = scanDm("weapon.dm.go", {
    rarity: /^\t\tRarity:\s+(\d)/,
    weapon: /^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/,
  });
  const [charIcon, weaponIcon, setIcon] = ["character.dm.json", "weapon.dm.json", "artifact.dm.json"].map(assets);
  const pick = (keys, f) => Object.fromEntries([...keys].sort().map((k) => [k, f(k)]));
  return {
    chars: pick(used.chars, (k) => ({
      rarity: chars[k]?.rarity === "ORANGE" ? 5 : chars[k]?.rarity === "PURPLE" ? 4 : null,
      element: ELEMENT[chars[k]?.element] ?? null,
      weapon: WEAPON[chars[k]?.weapon] ?? null,
      icon: charIcon[k] ?? EXTRA_ICONS.chars[k] ?? null,
    })),
    weapons: pick(used.weapons, (k) => ({
      rarity: weapons[k]?.rarity ? Number(weapons[k].rarity) : null,
      weapon: WEAPON[weapons[k]?.weapon] ?? null,
      icon: weaponIcon[k] ?? null,
    })),
    sets: pick(used.sets, (k) => ({ icon: setIcon[`${k}_flower`] ?? EXTRA_ICONS.sets[k] ?? null })),
  };
}

// --- automatic checks from gcsim's own counters ---
// A rotation that waits on energy or cooldowns, or whose burst count changes between iterations,
// is flagged; the flag says what happened, not how to fix it.
const WAIT = { insufficient_energy: "waited for energy", skill_cd: "waited for skill cooldown",
  burst_cd: "waited for burst cooldown", insufficient_stamina: "ran out of stamina" };
// swap_cd is left out: holding a swap for the 1 s swap cooldown is normal play, not a rotation problem.
const WAIT_LIMIT = 0.1; // mean seconds per iteration before a wait is reported

function checks(result, members) {
  const st = result.statistics;
  const out = [];
  st.failed_actions?.forEach((f, i) => {
    for (const [k, label] of Object.entries(WAIT)) {
      const m = f?.[k]?.mean ?? 0;
      if (m > WAIT_LIMIT) out.push({ char: members[i].key, text: `${label}: ${m.toFixed(2)} s per run` });
    }
  });
  st.character_actions?.forEach((a, i) => {
    const q = a?.sources?.burst;
    if (q && q.min !== q.max) out.push({ char: members[i].key, text: `burst count varies ${q.min}–${q.max} between runs (mean ${q.mean.toFixed(2)})` });
  });
  return out;
}

// Artifact main stats (the "#main" stats line without its flat HP and ATK pieces) and substat roll counts
// ("stat=value*N" on the other stats line) for one member, read from the config text. A config written another way
// gives no mains or subs, and the page then shows none.
function gearStats(cfg, key) {
  const lines = cfg.split("\n").map((l) => l.trim()).filter((l) => l.startsWith(`${key} add stats `));
  const pairs = (l) => l.replace(/#.*$/, "").replace(/;\s*$/, "").trim().split(/\s+/).slice(3).map((p) => p.split("="));
  const main = lines.find((l) => /#\s*main\b/.test(l));
  const sub = lines.find((l) => l !== main && /\*\d+/.test(l));
  const out = {};
  if (main) { const p = pairs(main); if (p[0]?.[0] === "hp" && p[1]?.[0] === "atk" && p.length === 5) out.mains = p.slice(2).map(([k]) => k); }
  if (sub) {
    out.subs = {};
    for (const [k, v] of pairs(sub)) { const n = Number(v?.split("*")[1]); if (Number.isInteger(n)) out.subs[k] = (out.subs[k] ?? 0) + n; }
  }
  return out;
}

function entry(name, cfg, result, mtime) {
  const st = result.statistics;
  const total = st.character_dps.reduce((a, c) => a + c.mean, 0);
  const members = result.character_details.map((c, i) => {
    return {
      key: c.name, element: c.element, level: c.level, cons: c.cons ?? 0, talents: c.talents,
      weapon: { key: c.weapon.name, refine: c.weapon.refine ?? 1 }, sets: c.sets ?? {},
      ...gearStats(cfg, c.name),
      dps: st.character_dps[i]?.mean ?? 0, share: total ? (st.character_dps[i]?.mean ?? 0) / total : 0,
    };
  });
  const h = header(name, cfg);
  const scale = h.steady?.dps && total ? h.steady.dps / total : 1; // members keep their share of the steady-state DPS
  for (const m of members) m.dps *= scale;
  return {
    ...h, id: name, file: `${name}.json`, date: mtime.toISOString().slice(0, 10),
    dps: { mean: h.steady?.dps ?? st.dps.mean, sd: st.dps.sd }, wholeRun: { mean: st.dps.mean, sd: st.dps.sd },
    iterations: st.iterations, duration: st.duration.mean,
    engine: (result.sim_version ?? "").slice(0, 9), members,
    checks: checks(result, members),
  };
}

// Genshin pull cost, the same pricing as the KodieCalcs sheet site (optionCost / weaponCost): only limited characters and 5* weapons cost.
// A limited 5* character costs 1 + constellations (Wriothesley, Yae Miko and Cyno have one free constellation); 4*s, the
// Traveler and standard-banner 5*s cost nothing. A limited 5* weapon costs its refinement, a standard-pool 5* weapon half
// of it; 4* weapons (R5 assumed only for event/craftable/standard-pool 4*s), craftables, event and battle-pass weapons nothing.
const STANDARD_CHARS = ["diluc", "jean", "keqing", "mona", "qiqi", "tighnari", "dehya", "mizuki"];
const FREE_CONS = ["wriothesley", "yaemiko", "cyno"];
// weapons with a non-banner source in conventions.ts WEAPON_SOURCES (craftable, event, battle pass, standard 4*...) cost 0,
// as in weaponCost(): `|| WEAPON_SOURCES[step.weapon]) return 0` (e.g. Exaiphanes Blade, an event 5*)
const SOURCED_WEAPONS = new Set(["echoesoftheheart","flowingpurity","finaleofthedeep","prototypeamber","frostbearer","mappamare","hakushinring","ringofyaxche","blackmarrowlantern","fruitoffulfillment","fluteofezpitzal","wintersheavyheart","wanderingevenstar","makhairaaquamarine","dawningfrost","jadevista","solarpearl","balladoftheboundlessblue","sacrificialjade","deathmatch","clashofkings","dodocotales","tamayurateinoohanashi","ultimateoverlordsmegamagicsword","thewidsith","eyeofperception","favoniuscodex","favoniusgreatsword","blackcliffslasher","blackcliffagate","exaiphanesblade","etherlightspindlelute","bladeofatonement","songofthevigil","emberwell","tidalshadow","prototypearchaic","whiteblind","snowtombedstarsilver","katsuragikirinagamasa","forestregalia","earthshaker","masterkey","prototypestarglitter","crescentpike","dragonspinespear","kitaincrossspear","moonpiercer","rightfulreward","footprintoftherainbow","prospectorsshovel","ironsting","prototyperancour","amenomakageuchi","sapwoodblade","serenityscall","kingssquire","chainbreaker","songofstillness","snarehook","hamayumi","compoundbow","prototypecrescent","covenantoffrostandsnow","rainslasher","thebell","sacrificialgreatsword","sacrificialsword","sacrificialbow","lionsroar","rust","thestringless","favoniuslance","favoniuswarbow","favoniussword","dragonsbane","forgedbythegoldenmelody","frostbreath","hereticsmoltenblade","serpentspine","talkingstick","theblacksword","wolffang","balladofthefjords","scionoftheblazingsun","theviridescenthunt","akuoumaru","fruitfulhook","portablepowersaw","mountainbracingbolt","prospectorsdrill","alleyhunter","mouunsmoon","mitternachtswaltz","rangegauge","flowerwreathedfeathers","xiphosmoonlight","thealleyflash","thedockhandsassistant","sturdybone","mailedflower","luxurioussealord","flameforgedinsight","missivewindspear","dialoguesofthedesertsages","cloudforged","fadingtwilight","windblumeode","ibispiercer","rainbowserpentsrainbow","sequenceofsolitude","festeringdesire","cinnabarspindle","toukaboushigure","calamityofeshu","silverlight","endoftheline","fleuvecendreferryman","royalgreatsword","royalspear","royalbow","royallongsword","blackcliffpole","blackcliffwarbow","blackclifflongsword","sacrificialfragments","wineandsong","waveridingwhirl","ashgravendrinkinghorn","oathsworneye","breezebornerefrain","wavebreakersfin","newbough","thrillingtalesofdragonslayers","peakpatrolsong"]);
const STANDARD_WEAPONS = ["aquilafavonia", "skywardblade", "wolfsgravestone", "skywardpride", "primordialjadewingedspear",
  "skywardspine", "lostprayertothesacredwinds", "skywardatlas", "amosbow", "skywardharp"];
function cost(team, cat) {
  return team.members.reduce((n, m) => {
    const limited = cat.chars[m.key]?.rarity === 5 && !STANDARD_CHARS.includes(m.key) && !/traveler|aether|lumine/.test(m.key);
    const free = FREE_CONS.includes(m.key) ? 1 : 0;
    const charCost = limited ? Math.max(m.cons, free) - free + 1 : 0;
    const w = cat.weapons[m.weapon.key];
    const weaponCost = w?.rarity === 5 && !SOURCED_WEAPONS.has(m.weapon.key) ? (STANDARD_WEAPONS.includes(m.weapon.key) ? m.weapon.refine / 2 : m.weapon.refine) : 0;
    return n + charCost + weaponCost;
  }, 0);
}

// One child process per team: a single long-lived wasm instance grows past 4 GB over a few dozen teams.
const SIM = path.join(path.dirname(fileURLToPath(import.meta.url)), "sim.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "precompute-"));
// Damage by attack category per member, from one sampled run's damage events (gcsim's "attack-tag" per hit; numbers are
// the AttackTag order in pkg/core/attacks/attack.go). Direct Stellar hits (36, 37) are "conduct" and direct Lunar hits
// (32-34) "lunar"; the remaining tags after AttackTagNoneStat (17+) are transformative reactions; tags with no skill
// category are "other".
const TAG_CATEGORY = { 1: "normal", 2: "charged", 3: "plunge", 4: "skill", 5: "skill", 6: "burst", 13: "normal", 14: "charged" };
const categoryOf = (tag) => TAG_CATEGORY[tag] ?? (tag === 36 || tag === 37 ? "conduct" : tag >= 32 && tag <= 34 ? "lunar" : tag >= 17 ? "reaction" : "other");
function categories(samplePath, n) {
  const sample = JSON.parse(fs.readFileSync(samplePath, "utf8"));
  const chars = Array.from({ length: n }, () => ({}));
  for (const l of sample.logs) {
    if (l.event !== "damage" || !chars[l.char_index] || typeof l.logs?.["attack-tag"] !== "number") continue;
    const c = categoryOf(l.logs["attack-tag"]);
    chars[l.char_index][c] = (chars[l.char_index][c] ?? 0) + (l.logs.damage ?? 0);
  }
  return { source: "one sampled run", chars };
}
function run(cfgPath) {
  const out = path.join(tmp, "result.json");
  if (args.native) {
    const sample = path.join(tmp, "sample.json");
    execFileSync(args.native, ["-c", cfgPath, "-out", out, "-sample", sample], { stdio: ["ignore", "ignore", "pipe"] });
    const result = JSON.parse(fs.readFileSync(out, "utf8"));
    result.kodie_categories = categories(sample, result.character_details.length);
    return result;
  }
  const argv = [SIM, "--wasm", args.wasm, "--config", cfgPath, "--out", out, ...(args.iters ? ["--iters", args.iters] : [])];
  execFileSync(process.execPath, argv, { stdio: ["ignore", "ignore", "pipe"], maxBuffer: 1 << 26 });
  return JSON.parse(fs.readFileSync(out, "utf8"));
}
fs.mkdirSync(args.out, { recursive: true });
const index = [];
for (const file of fs.readdirSync(args.configs).filter((f) => f.endsWith(".txt")).sort()) {
  const name = path.basename(file, ".txt");
  const cfgPath = path.join(args.configs, file);
  const cfg = fs.readFileSync(cfgPath, "utf8");
  const t0 = performance.now();
  try {
    // --reuse: keep an existing result whose config is the same apart from "#" comment/header lines
    const prev = path.join(args.out, `${name}.json`);
    const body = (t) => (t ?? "").split(/\r?\n/).filter((l) => !l.trim().startsWith("#")).join("\n").trim();
    const old = args.reuse && fs.existsSync(prev) ? JSON.parse(fs.readFileSync(prev, "utf8")) : null;
    const result = old?.kodie_categories && body(old.config_file) === body(cfg) ? old : run(cfgPath);
    if (result === old) result.config_file = cfg; // keep the current header text on the page
    fs.writeFileSync(path.join(args.out, `${name}.json`), JSON.stringify(result));
    index.push(entry(name, cfg, result, fs.statSync(cfgPath).mtime));
    const s = result.statistics;
    console.error(`${name}: ${Math.round(s.dps.mean)} DPS, ${s.iterations} iterations, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    const why = e.stderr?.toString().trim().split(/\r?\n/).at(-1);
    console.error(`${name}: FAILED ${why || e.message}`);
    process.exitCode = 1;
  }
}

const used = { chars: new Set(), weapons: new Set(), sets: new Set() };
for (const t of index) for (const m of t.members) {
  used.chars.add(m.key);
  used.weapons.add(m.weapon.key);
  for (const k of Object.keys(m.sets)) used.sets.add(k);
}
const cat = catalog(used);
for (const t of index) t.cost = cost(t, cat);
for (const [kind, rows] of Object.entries(cat)) for (const [k, v] of Object.entries(rows)) {
  if (Object.values(v).some((x) => x == null)) console.error(`catalog: ${kind}.${k} is missing ${JSON.stringify(v)}`);
}
for (const t of index) {
  t.held = [];
  const gap = t.engineCheck?.dps ? t.dps.mean / t.engineCheck.dps - 1 : null;
  if (gap != null && Math.abs(gap) > 0.005 && !t.explained.length) t.held.push(`gcsim vs KodieCalcs engine ${(gap * 100).toFixed(1)}% not explained yet`);
  if (!t.engineCheck) {
    if (!t.gate) t.held.push("no community-calc gate yet");
    else if (t.gate.verdict === "no-calc") t.held.push("no community calc found yet");
    else if (t.gate.verdict !== "pass" && !t.explained.length) t.held.push(`community-calc gate ${t.gate.verdict}, not explained yet`);
  }
}
if (args.publish) { const before = index.length; index.splice(0, index.length, ...index.filter((t) => !t.held.length)); console.error(`--publish: ${index.length}/${before} teams publishable`); }
index.sort((a, b) => b.dps.mean - a.dps.mean);
fs.writeFileSync(path.join(args.out, "index.json"), JSON.stringify(index, null, 1));
writeSummary(args.out, index);
fs.writeFileSync(path.join(args.out, "catalog.json"), JSON.stringify(cat, null, 1));

// English display names from gcsim's localization tables (generated names plus overrides).
const loc = path.join(ROOT, "ui/packages/localization/src/locales");
const names = JSON.parse(fs.readFileSync(path.join(loc, "names.dm.json"), "utf8")).English;
const over = JSON.parse(fs.readFileSync(path.join(loc, "names.override.json"), "utf8")).English ?? {};
for (const [k, v] of Object.entries(over)) names[k] = { ...names[k], ...v };
// Kits newer than gcsim's localization tables; without these the site falls back to the config key ("Anastasya").
names.character_names = { anastasya: "Tsaritsa", danica: "Danica", mitya: "Mitya", ...names.character_names };
names.artifact_names = { epochaladvent: "Epochal Advent", ...names.artifact_names }; // newer than gcsim's name list
const pick = ({ character_names, weapon_names, artifact_names }) => ({ character_names, weapon_names, artifact_names });
fs.writeFileSync(path.join(args.out, "names.json"), JSON.stringify(pick(names)));
fs.rmSync(tmp, { recursive: true, force: true });

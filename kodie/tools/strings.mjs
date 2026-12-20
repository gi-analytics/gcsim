#!/usr/bin/env node
// strings.mjs: automatic carry attack-string screen, run once per character and context, cached in
// kodie/templates2/strings/<key>.json and reused by every team.
//
// What it does: generates attack strings mechanically from an action alphabet, plays each one repeated inside the carry's
// on-field state in a small standardized bench, and ranks them by the carry's DPS. Nothing here comes from a community
// rotation: the alphabet is gcsim's action list for the kit, the state window comes from kit text / gcsim kit code / our own
// template (kodie/templates/chars/<key>.json, build reused as is).
//
// Alphabet: attack:1..N (N = gcsim normalHitNum of the kit), charge (plus kit charge params from KIT_EXTRA), dash, jump,
// aim for bows. Plunge is left out: gcsim only allows a plunge from a raised state (Xianyun etc.), never inside a plain string.
// Canonical strings: no two attack tokens next to each other (attack:2, attack:1 = attack:3 in gcsim, cyclically, because
// the string repeats), no two movement tokens next to each other, at least one damage token, not a repetition of a shorter
// string, one rotation per cycle (the one that starts with the earliest attack token).
// Stage 1: every canonical string of length <= 3. Stage 2: length 4 (to --maxlen) over the tokens that appear in the stage-1
// top 8 of that context. Our own template's current strings are always added so their rank is reported.
// Screen at --screen iterations (default 30), the top --top (10) re-scored at --rescore (300) iterations; top --keep (5) written.
//
// Bench (identical for every string of a context): carry + at most one off-field applicator, 90 s, target lvl 100 res 10%
// unfreezable at gcsim's sample position, energy every 480-720 f. Loop: <pre> ; applicator Skill if ready ; <entry> ;
//   let s = f(); while f() - s < 30 || <active> { <carry> <string>; } ; while !(<gate>) { wait(6) }
// Contexts: "none" = carry alone; reaction contexts use one applicator whose Skill applies its element on a timer, cast when
// ready at the start of each pass (CONTEXTS table). Rejected, not waited through: any carry failed-action time > 0.1 s/run
// (insufficient stamina, dash lockout, cooldowns) or a gcsim error. Ranked by the carry's mean DPS over the 90 s.
//
// usage: node kodie/tools/strings.mjs <key> [--contexts none,vaporize] [--gcsim exe] [--screen 30] [--rescore 300]
//        [--top 10] [--keep 5] [--maxlen 4] [--out kodie/templates2/strings] [--cache dir] [--dry]
//   --dry prints the candidate count per stage and the first config, runs nothing.
// run(config, { iterations }) is the only call into gcsim (one exe process per config); swap it for an in-process runner later.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch {}

const KODIE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.join(KODIE, "..");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv.splice(i, 2)[1]; };
const flag = (k) => { const i = argv.indexOf(`--${k}`); if (i < 0) return false; argv.splice(i, 1); return true; };
const exe = opt("gcsim", path.join(KODIE, "bin/gcsim-demo.exe"));
const screenIters = Number(opt("screen", "30"));
const rescoreIters = Number(opt("rescore", "300"));
const TOP = Number(opt("top", "10"));
const KEEP = Number(opt("keep", "5"));
const MAXLEN = Number(opt("maxlen", "4"));
const outDir = opt("out", path.join(KODIE, "templates2/strings"));
const cacheDir = opt("cache", path.join(os.tmpdir(), "kodie-strings-cache"));
const ctxArg = opt("contexts", null);
const dry = flag("dry");
const refill = !flag("no-refill"); // see bench(): stamina refill wait at the end of each pass
const only = opt("only", null)?.split(","); // string ids, e.g. "N2 C D,N1 D": bench only these (no stage 2, no template strings)
opt("hq", null); // --hq optimize: only makes the command line match the heavy-queue pattern, so the run waits for a queue slot
// in-process runner (kodie/tools/batch.mjs + kodie/bin/kodie-batch.exe) when its exe exists, else one gcsim.exe per config
const BATCH_EXE = process.env.KODIE_BATCH_EXE ?? path.join(KODIE, "bin/kodie-batch.exe");
const batch = !flag("no-batch") && fs.existsSync(BATCH_EXE) ? await import("./batch.mjs") : null;
const key = argv[0];
if (!key) { console.error("usage: node kodie/tools/strings.mjs <key> [options]"); process.exit(2); }

// ---- character facts from gcsim itself -------------------------------------------------------------------------------
const CATALOG = (() => {
  const out = {}; let cur = null;
  for (const line of fs.readFileSync(path.join(REPO, "pkg/catalog/character.dm.go"), "utf8").split("\n")) {
    const k = line.match(/^\t\tKey:\s+"(\w+)"/); if (k) { cur = k[1]; continue; }
    const e = line.match(/^\t\tElement:\s+model\.ElementType_(\w+)/); if (e && cur && !out[cur]?.el) out[cur] = { ...out[cur], el: e[1] };
    const w = line.match(/^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/); if (w && cur && !out[cur]?.wc) out[cur] = { ...out[cur], wc: w[1] };
  }
  return out;
})();
function normalHits(k) {
  const dir = path.join(REPO, "internal/characters", k);
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = fs.readFileSync(path.join(dir, f), "utf8").match(/normalHitNum\s*=\s*(\d+)/);
    if (m) return Number(m[1]);
  }
  throw new Error(`no normalHitNum for ${k} in internal/characters/${k}`);
}

// ---- state windows (how the carry's on-field state is entered and how long it lasts) -----------------------------------
// pre = carry lines before the applicator, entry = carry lines after it, active = gcsl condition the string keeps repeating
// under (at least 30 f always), gate = when the next pass starts. Sources per entry.
const STATE = {
  // template hutao.json window "hutao skill; while .hutao.status.paramita > N {...}"; kit text: Paramita Papilio 9 s, CD 16 s
  hutao: { entry: ["hutao skill;"], active: ".hutao.status.paramita > 0", gate: ".hutao.skill.ready", contexts: ["none", "vaporize"] },
  // template arlecchino.json: E before the supports (pre, the Directive matures), every window opens with a Charged Attack that
  // absorbs it (plain "charge" used here); kit text: All is Unity CD 30 s. No gcsim condition exposes Bond of Life, so the
  // string window is a fixed 12 s after the absorbing Charged Attack (the template windows run ~9-14 s).
  arlecchino: { pre: ["arlecchino skill;"], entry: ["arlecchino charge;"], active: "f() - s < 720", gate: ".arlecchino.skill.ready", contexts: ["none", "vaporize"] },
  // template neuvillette.json: E, then Charged Attacks until E is back; kit text: O Tears... CD 12 s
  neuvillette: { entry: ["neuvillette skill;"], active: "!.neuvillette.skill.ready", gate: ".neuvillette.skill.ready", contexts: ["none", "lunarcharged"] },
};
const defaultState = (k) => ({ entry: [`${k} skill;`], active: `!.${k}.skill.ready`, gate: `.${k}.skill.ready` });
// kit-specific action params added to the alphabet (gcsim internal/characters/<key>/charge.go)
const KIT_EXTRA = {
  neuvillette: ["charge[ticks=3]", "charge[ticks=5]", "charge[short=1]"], // charge.go: p["ticks"] stops the judgement after N ticks; p["short"]
  arlecchino: ["charge[early_cancel=1]"],                              // charge.go: p["early_cancel"]
};

// ---- contexts: one off-field applicator on a timer (its Skill, cast when ready at the start of each pass) ---------------
// Applicators chosen for timer-based application that does not depend on the carry's attacks: Furina Salon (Hydro),
// Xiangling Guoba (Pyro), Ineffa Birgitta (Electro; her A1 turns Electro-Charged into Lunar-Charged), Nahida Skill mark (Dendro),
// Fischl Oz (Electro). Builds come from their own templates.
const CONTEXTS = {
  none: () => null,
  vaporize: (el) => (el === "Fire" ? "furina" : el === "Water" ? "xiangling" : null),
  melt: (el) => (el === "Ice" ? "xiangling" : null),
  lunarcharged: (el) => (el === "Water" ? "ineffa" : null),
  aggravate: (el) => (el === "Electric" ? "nahida" : null),
  spread: (el) => (el === "Grass" ? "fischl" : null),
};

// ---- builds (same standard-substat convention as compose.mjs; templates' gear used as written) ----------------------------------
const SUB = { hp: 253.94, "hp%": 0.0496, atk: 16.54, "atk%": 0.0496, def: 19.68, "def%": 0.062, em: 19.82, cr: 0.0331, cd: 0.0662, er: 0.0551 };
const MAIN = { hp: 4780, atk: 311, "hp%": 0.466, "atk%": 0.466, "def%": 0.583, em: 186.5, er: 0.518, "pyro%": 0.466, "hydro%": 0.466,
  "electro%": 0.466, "cryo%": 0.466, "anemo%": 0.466, "geo%": 0.466, "dendro%": 0.466, "phys%": 0.583, cr: 0.311, cd: 0.622, heal: 0.359 };
const FREE_C1 = new Set("klee albedo nilou baizhu hutao xiao ayaka shenhe ganyu wanderer itto kokomi ayato yoimiya tartaglia eula lyney navia xianyun chiori sigewinne clorinde emilie wriothesley yaemiko cyno".split(" "));
const tpl = (k) => JSON.parse(fs.readFileSync(path.join(KODIE, "templates/chars", `${k}.json`), "utf8"));
function charLines(k) {
  const b = tpl(k).build;
  const cap = (s) => 10 - 2 * b.main.filter((m) => m === s).length;
  const L = Object.fromEntries(Object.entries(b.liquid).map(([s, n]) => [s, Math.min(n, cap(s))]));
  return [
    `${k} char lvl=90/90 cons=${FREE_C1.has(k) ? 1 : 0} talent=10,10,10;`,
    `${k} add weapon="${b.weapon}" refine=${b.refine} lvl=90/90;`,
    ...Object.entries(b.sets).map(([s, n]) => `${k} add set="${s}" count=${n};`),
    `${k} add stats hp=${MAIN.hp} atk=${MAIN.atk} ${b.main.map((m) => `${m}=${MAIN[m]}`).join(" ")};`,
    `${k} add stats ${Object.entries(SUB).map(([s, v]) => `${s}=${v}*${2 + (L[s] ?? 0)}`).join(" ")};`,
  ];
}

// ---- alphabet and canonical strings ---------------------------------------------------------------------------------------
const cat = CATALOG[key]; if (!cat) throw new Error(`unknown character ${key}`);
const N = normalHits(key);
const TOKENS = [
  ...Array.from({ length: N }, (_, i) => (i ? `attack:${i + 1}` : "attack")),
  "charge", ...(KIT_EXTRA[key] ?? []), ...(cat.wc === "BOW" ? ["aim"] : []), "dash", "jump",
];
// sequence rules gcsim documents per kit (internal/characters/<key>/config.yml): an action note "Need to use attack right before
// charge" (the kit errors otherwise) and param notes "... the next action must be Dash or Jump" (Arlecchino early_cancel,
// Neuvillette ticks). Strings that break them would only produce gcsim errors, so they are not generated.
const RULES = (() => {
  const f = path.join(REPO, "internal/characters", key, "config.yml");
  const y = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const r = { attackBeforeCharge: /attack right before charge/i.test(y), next: {} };
  for (const t of TOKENS) {
    const pm = t.match(/^(\w+)\[(\w+)=/); if (!pm) continue;
    const line = y.split("\n").find((l) => new RegExp(`^\\s+${pm[2]}:`).test(l)) ?? "";
    const nx = line.match(/next action must be ([A-Za-z ,]+?)(?:\.|'|$)/i);
    if (nx) r.next[t] = nx[1].toLowerCase().split(/,|\bor\b/).map((x) => x.trim()).filter(Boolean);
  }
  return r;
})();
const seqOk = (s) => s.every((t, i) => {
  const p = s[(i - 1 + s.length) % s.length], n = s[(i + 1) % s.length];
  if (RULES.attackBeforeCharge && t.startsWith("charge") && !p.startsWith("attack")) return false;
  if (RULES.next[t] && !RULES.next[t].includes(n)) return false;
  return true;
});
const kind = (t) => (t.startsWith("attack") ? "A" : t === "dash" || t === "jump" ? "M" : "D");
const tokId = (t) => t === "attack" ? "N1" : t.startsWith("attack:") ? `N${t.slice(7)}` : t === "charge" ? "C" : t === "dash" ? "D" : t === "jump" ? "J"
  : t === "aim" ? "Aim" : t.replace(/^charge\[(.*)\]$/, "C($1)");
const sid = (s) => s.map(tokId).join(" ");
const periodic = (s) => { for (let d = 1; d < s.length; d++) if (s.length % d === 0 && s.every((t, i) => t === s[i % d])) return true; return false; };
const valid = (s) => s.some((t) => kind(t) !== "M") && !periodic(s) && seqOk(s)
  && s.every((t, i) => { const n = s[(i + 1) % s.length]; return s.length === 1 || !((kind(t) === "A" && kind(n) === "A") || (kind(t) === "M" && kind(n) === "M")); });
const rank = (t) => TOKENS.indexOf(t);
function canon(s) {
  let best = null;
  for (let r = 0; r < s.length; r++) {
    const x = [...s.slice(r), ...s.slice(0, r)];
    const k = x.map((t) => String(rank(t) + (kind(t) === "A" ? 0 : 100)).padStart(3, "0")).join(",");
    if (!best || k < best.k) best = { x, k };
  }
  return best.x;
}
function gen(tokens, minLen, maxLen) {
  const out = new Map();
  const rec = (s) => {
    if (s.length >= minLen && valid(s)) { const c = canon(s); out.set(sid(c), c); }
    if (s.length < maxLen) for (const t of tokens) rec([...s, t]);
  };
  rec([]);
  return out;
}

// our own template's strings (to report their rank): carry act lists inside the template's driver windows, reduced to their period
function templateStrings() {
  const out = new Map();
  for (const w of tpl(key).driver?.window ?? []) for (const line of [...(w.lines ?? [])]) {
    const re = new RegExp(`${key} ([a-z_:\\[\\]=0-9 ,]+);`, "g");
    for (const m of line.matchAll(re)) {
      const toks = m[1].split(",").map((x) => x.trim()).map((x) => (x === "attack:1" ? "attack" : x));
      if (!toks.every((t) => TOKENS.includes(t))) continue;
      if (toks.length > 1 || kind(toks[0]) !== "M") {
        // reduce "a, b, a, b, a" to its period when the list is a repetition with a partial tail
        let s = toks;
        for (let d = 1; d < toks.length; d++) if (toks.length >= 2 * d && toks.every((t, i) => t === toks[i % d])) { s = toks.slice(0, d); break; }
        if (valid(s) && !s.includes("skill") && s.length <= 6) { const c = canon(s); out.set(sid(c), { s: c, window: w.id }); }
      }
    }
  }
  return out;
}

// ---- runner ------------------------------------------------------------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "strings-"));
const exeId = (() => { try { const s = fs.statSync(batch ? BATCH_EXE : exe); return `${path.resolve(exe)}|${s.size}|${s.mtimeMs}`; } catch { return exe; } })();
let runs = 0, misses = 0, simSec = 0, nameSeq = 0;
// run(config, { iterations }) -> gcsim "statistics" object (full), or throws with gcsim's last stderr line
async function run(text, { iterations }) {
  if (batch) { // same seed for every string: common random numbers; the sample's "rw" prints = refill wait frames per pass
    const r = await batch.run(text, { iterations, full: true, seed: 1, sample: refill });
    const rw = (r.sample_logs ?? []).filter((l) => /^rw /.test(l.msg)).map((l) => parseFloat(l.msg.slice(3)) || 0);
    return { ...r.statistics, refillFrames: rw.length ? rw.reduce((x, y) => x + y, 0) : 0, passes: rw.length };
  }
  const body = text.replace(/options iteration=\d+/, `options iteration=${iterations}`);
  const cfg = path.join(tmp, `c${nameSeq}.txt`), out = path.join(tmp, `c${nameSeq++}.json`);
  fs.writeFileSync(cfg, body);
  try {
    execFileSync(exe, ["-c", cfg, "-out", out], { stdio: "pipe" });
    return JSON.parse(fs.readFileSync(out, "utf8")).statistics;
  } catch (e) {
    throw new Error(String(e.stderr ?? e.message).trim().split("\n").pop());
  } finally { for (const f of [cfg, out]) try { fs.unlinkSync(f); } catch {} }
}
// scored(): the fields the ranking needs, cached by config text + iterations + exe
async function scored(text, iterations, ci) {
  runs++;
  const h = createHash("sha1").update(`${exeId}\n${iterations}\n${text}`).digest("hex");
  const file = path.join(cacheDir, `${h}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  misses++;
  const t = performance.now();
  let r;
  try {
    const st = await run(text, { iterations });
    const dur = st.duration.mean;
    const acts = Object.fromEntries(Object.entries(st.character_actions[ci]?.sources ?? {}).map(([k, v]) => [k, v.mean]));
    const hits = Object.values(st.source_damage_instances?.[ci]?.sources ?? {}).reduce((x, v) => x + v.mean, 0);
    const failed = Object.fromEntries(Object.entries(st.failed_actions[ci] ?? {}).filter(([, v]) => v.mean > 0).map(([k, v]) => [k, +v.mean.toFixed(2)]));
    r = { dps: st.character_dps[ci].mean, sd: st.character_dps[ci].sd, team: st.dps.mean, dur, hitsPerSec: hits / dur,
      actsPerSec: Object.entries(acts).filter(([k]) => k !== "skill" && k !== "swap").reduce((x, [, v]) => x + v, 0) / dur, acts, failed,
      // refill: extra stamina wait per pass (s, from the seed-1 sample); dpsCovered = the DPS if a team's off-field time covered it
      refill: st.passes ? +(st.refillFrames / 60 / st.passes).toFixed(2) : 0,
      dpsCovered: st.character_dps[ci].mean * dur / Math.max(1, dur - (st.refillFrames ?? 0) / 60) };
  } catch (e) { r = { error: e.message }; }
  simSec += (performance.now() - t) / 1000;
  if (misses % 10 === 0) console.error(`  ${misses} sims, ${(simSec / misses).toFixed(1)} s/sim`);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(r));
  return r;
}

// ---- bench config ------------------------------------------------------------------------------------------------------
const st = { pre: [], ...(STATE[key] ?? defaultState(key)) };
function bench(s, app) {
  const members = [key, ...(app ? [app] : [])];
  return [
    `# strings bench: ${key} "${sid(s)}" context applicator ${app ?? "none"}`,
    ...members.flatMap((k) => [...charLines(k), ""]),
    `options iteration=30 duration=90 swap_delay=12 workers=2;`,
    `target lvl=100 resist=0.1 radius=2 pos=0,2.4 freeze_resist=1;`,
    `energy every interval=480,720 amount=1;`,
    `active ${key};`,
    `while 1 {`,
    ...st.pre.map((l) => `  ${l}`),
    ...(app ? [`  if .${app}.skill.ready { ${app} skill; }`] : []),
    ...st.entry.map((l) => `  ${l}`),
    `  let s = f();`,
    `  while f() - s < 30 || ${st.active} { ${key} ${s.join(", ")}; }`,
    `  while !(${st.gate}) { wait(6); }`,
    // stamina refill (2026-12-18, default; --no-refill = the old bench): the pass ends in a wait, so stamina refills during it
    // (gcsim: +25/s once 1.5 s pass without a stamina use, max 240). If the cooldown wait was too short to refill, the bench keeps
    // waiting until stamina is full and charges that extra time to the string (it is in the DPS, and reported as "refill" s per
    // pass). A string is then rejected for stamina only when it runs out inside one window that starts at full stamina.
    ...(refill ? [`  let rw = f();`, `  while .stam < 240 { wait(6); }`, `  print("rw ", f() - rw);`] : []),
    `}`,
  ].join("\n") + "\n";
}

// ---- screen ------------------------------------------------------------------------------------------------------------
const contexts = (ctxArg ? ctxArg.split(",") : st.contexts ?? ["none"]).filter((c) => {
  if (!CONTEXTS[c]) throw new Error(`unknown context ${c}`);
  if (c !== "none" && !CONTEXTS[c](cat.el)) { console.error(`skip context ${c}: no applicator for a ${cat.el} carry`); return false; }
  return true;
});
const TPL = templateStrings();
const stage1 = only ? new Map([...gen(TOKENS, 1, Math.min(3, MAXLEN))].filter(([id]) => only.includes(id))) : gen(TOKENS, 1, Math.min(3, MAXLEN));
if (dry) {
  console.log(`rules ${JSON.stringify(RULES)}; runner ${batch ? "kodie-batch" : "gcsim.exe"}`);
  console.log(`${key}: ${cat.el} ${cat.wc}, N${N}, tokens ${TOKENS.join(" ")}; stage 1 ${stage1.size} strings; template strings ${[...TPL.keys()].join(" | ")}`);
  console.log(`stage 2 (all tokens, length ${MAXLEN}) would be ${MAXLEN > 3 ? gen(TOKENS, MAXLEN, MAXLEN).size : 0} strings; it is cut to the stage-1 top-8 tokens`);
  console.log(bench(stage1.values().next().value, CONTEXTS[contexts.at(-1)](cat.el)));
  process.exit(0);
}
const t0 = performance.now();
const result = { key, written: new Date().toISOString().slice(0, 10), gcsim: batch ? `kodie-batch (${path.basename(BATCH_EXE)})` : path.basename(exe), alphabet: TOKENS.map(tokId),
  bench: { duration: 90, window: { pre: st.pre, entry: st.entry, active: st.active, gate: st.gate }, screenIters, rescoreIters,
    reject: "carry failed-action time > 0.1 s per run (stamina, dash lockout, cooldowns) or a gcsim error",
    stamina: refill ? "each pass ends with a refill wait to full stamina, its time charged to the string (refill s/pass)" : "no refill wait (old bench)" }, contexts: {} };
const ok = (r) => !r.error && Object.values(r.failed).reduce((x, y) => x + y, 0) <= 0.1;
for (const c of contexts) {
  const app = CONTEXTS[c](cat.el);
  const tc = performance.now(), r0 = misses;
  const score = async (m, it) => { const o = []; for (const [id, s] of m) o.push({ id, s, ...(await scored(bench(s, app), it, 0)) }); return o; };
  const s1 = await score(stage1, screenIters);
  const top8 = s1.filter(ok).sort((a, b) => b.dps - a.dps).slice(0, 8);
  const toks = [...new Set(top8.flatMap((x) => x.s))];
  const stage2 = MAXLEN > 3 && !only ? gen(toks, 4, MAXLEN) : new Map();
  const extra = new Map([...TPL].filter(([id]) => !only && !stage1.has(id) && !stage2.has(id)).map(([id, v]) => [id, v.s]));
  const all = [...s1, ...(await score(stage2, screenIters)), ...(await score(extra, screenIters))];
  const good = all.filter(ok).sort((a, b) => b.dps - a.dps);
  const re = [];
  for (const x of good.slice(0, TOP)) re.push({ ...x, ...(await scored(bench(x.s, app), rescoreIters, 0)) });
  re.splice(0, re.length, ...re.filter(ok).sort((a, b) => b.dps - a.dps));
  const fmt = (x, i) => ({ rank: i + 1, id: x.id, acts: x.s.join(", "), dps: Math.round(x.dps), sd: Math.round(x.sd),
    hitsPerSec: +x.hitsPerSec.toFixed(2), actsPerSec: +x.actsPerSec.toFixed(2),
    dashPerSec: +((x.acts.dash ?? 0) / x.dur).toFixed(2), chargePerSec: +((x.acts.charge ?? 0) / x.dur).toFixed(2),
    refill: x.refill ?? 0, dpsCovered: Math.round(x.dpsCovered ?? x.dps) });
  const reIds = new Set(re.map((x) => x.id));
  const tplRank = Object.fromEntries([...TPL].map(([id, v]) => {
    const i = re.findIndex((x) => x.id === id), j = good.findIndex((x) => x.id === id), bad = all.find((x) => x.id === id && !ok(x));
    return [id, { window: v.window, rescoredRank: i >= 0 ? i + 1 : null, screenRank: j >= 0 ? j + 1 : null,
      screenDps: j >= 0 ? Math.round(good[j].dps) : null, rejected: bad ? (bad.error ?? JSON.stringify(bad.failed)) : null }];
  }));
  const rej = all.filter((x) => !ok(x));
  result.contexts[c] = {
    applicator: app ? `${app} Skill when ready, cast before the carry's entry each pass` : "none (carry alone)",
    tried: all.length, rejected: rej.length, stage1: stage1.size, stage2: stage2.size, stage2Tokens: toks.map(tokId),
    sims: misses - r0, seconds: +((performance.now() - tc) / 1000).toFixed(1),
    top: re.slice(0, KEEP).map(fmt), screenTop: good.slice(0, TOP).map((x, i) => `${i + 1}. ${x.id} ${Math.round(x.dps)}${reIds.has(x.id) ? "" : " (dropped at re-score)"}`),
    template: tplRank,
    rejectedExamples: rej.slice(0, 6).map((x) => `${x.id}: ${x.error ?? JSON.stringify(x.failed)}`),
  };
  const R = result.contexts[c];
  console.log(`${key} ${c}: ${R.tried} strings (${R.rejected} rejected), ${R.sims} sims, ${R.seconds}s; top: ${R.top.map((x) => `${x.id} ${x.dps}`).join(" | ")}`);
  console.log(`  template: ${Object.entries(tplRank).map(([id, v]) => `${id} re#${v.rescoredRank ?? "-"} screen#${v.screenRank ?? "-"}${v.rejected ? ` rejected ${v.rejected}` : ""}`).join(" | ")}`);
}
result.seconds = +((performance.now() - t0) / 1000).toFixed(1);
result.sims = misses; result.simSeconds = +simSec.toFixed(1);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${key}.json`), JSON.stringify(result, null, 1) + "\n");
fs.rmSync(tmp, { recursive: true, force: true });
batch?.close();
console.log(`${key}: ${result.seconds}s wall, ${misses} sims (${runs - misses} cached), wrote ${path.relative(REPO, path.join(outDir, `${key}.json`))}`);

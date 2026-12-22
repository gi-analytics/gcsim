// The rules a submitted config has to meet (standards.html), as code. One file for the browser, the Worker
// (worker/index.js) and the review tool (tools/submissions.mjs), so all three give the same answer.
//   checkConfig(text, roster, names) -> { errors, notes, config, members }
//     errors   what can't be accepted, in plain words; empty = accepted
//     notes    settings that differ from the site's and were switched to ours (talents, starting stacks, random delays...)
//     config   the config that is simulated: a clean header built from what was read, plus the rotation as written
//   runErrors(result, charName) -> why a simulated run is refused; runNotes(...) -> what is worth pointing out
// Nothing from the header is passed through as text, and the rotation may only use names listed here, so a config
// can't turn on anything these rules don't know about.

const MAX_CHARS = 60000;
const MIN_SECONDS = 90, MAX_SECONDS = 300;

// Average substat roll and artifact main stats at 5★ +20.
const ROLL = { hp: 253.94, "hp%": 0.0496, atk: 16.54, "atk%": 0.0496, def: 19.68, "def%": 0.062, em: 19.82, cr: 0.0331, cd: 0.0662, er: 0.0551 };
const FLOWER = 4780, PLUME = 311;
const ELEMENTAL = Object.fromEntries(["pyro%", "hydro%", "cryo%", "electro%", "anemo%", "geo%", "dendro%"].map((k) => [k, 0.466]));
const COMMON = { "hp%": 0.466, "atk%": 0.466, "def%": 0.583, em: 186.5 };
const SANDS = { ...COMMON, er: 0.518 };
const GOBLET = { ...COMMON, ...ELEMENTAL, "phys%": 0.583 };
const CIRCLET = { ...COMMON, cr: 0.311, cd: 0.622, heal: 0.359 };
// What a set of five pieces gives: scale of each piece's main stat (flower, plume, sands, goblet, circlet), scale of the
// substat rolls, and how many rolls there are. A 4★ piece has 0.8 times the stats and two rolls fewer.
const FULL = [{ main: [1, 1, 1, 1, 1], sub: 1, rolls: 40 }];
// 4★ sets: four 4★ pieces and one 5★ piece in any slot (KQM: 0.84 on average, 32 rolls), or five 4★ pieces.
// Many people type the 4★ main stats as shown in game (+16) instead of 0.8 times the 5★ ones; both are read.
const FOUR_STAR = [
  ...[true, false].flatMap((game) => [4, 3, 2, 1, 0].map((five) => ({ main: [0, 1, 2, 3, 4].map((i) => (i === five ? 1 : 0.8)), sub: 0.84, rolls: 32, game }))),
  { main: [0.8, 0.8, 0.8, 0.8, 0.8], sub: 0.8, rolls: 30 },
];
const GAME_4STAR = { hp: 3571, atk: 232, "hp%": 0.348, "atk%": 0.348, "def%": 0.435, em: 139.3, er: 0.387, cr: 0.232, cd: 0.464, heal: 0.268, "phys%": 0.435 };
const LABEL = { hp: "flat HP", "hp%": "HP%", atk: "flat ATK", "atk%": "ATK%", def: "flat DEF", "def%": "DEF%", em: "EM", cr: "CRIT Rate", cd: "CRIT DMG", er: "ER", heal: "Healing Bonus" };
const statName = (k) => LABEL[k] ?? `${k.charAt(0).toUpperCase()}${k.slice(1, -1)} DMG`;

const ACTIONS = new Set(["skill", "burst", "attack", "charge", "high_plunge", "low_plunge", "aim", "dash", "jump", "walk", "swap", "wait", "delay", "special_skill"]);
const KEYWORDS = new Set(["let", "while", "if", "else", "fn", "switch", "case", "default", "break", "continue", "fallthrough", "return", "for", "true", "false", "null"]);
const FUNCTIONS = new Set(["f", "print", "wait", "sleep", "delay", "type", "is_even", "sin", "cos", "asin", "acos", "is_target_dead",
  "rand", "pick_up_crystallize", // chance (does this plunge collide?) and walking onto a shard both exist in game
  "execute_action"]); // what every action goes through; a script can wrap it, but the simulator still checks each action
const REFUSED = {
  set_target_pos: "the enemy stays in place", set_player_pos: "positions are fixed", set_default_target: "there is one enemy",
  randnorm: "random delays aren't used on this site",
  set_swap_icd: "the swap cooldown can't be changed", set_particle_delay: "particle travel time can't be changed",
  kill_target: "the enemy can't be removed", set_starting_verdant_dew: "teams start with nothing built up",
  movement: "positions are fixed",
  set_on_tick: "scripts can't run on every frame",
};
const HEADERS = new Set(["options", "target", "energy", "hurt", "active"]);

const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------- reading ----------
function tokenize(text) {
  const out = [];
  const re = /(\r?\n)|[ \t\uFEFF]+|(#|\/\/)[^\n]*|"([^"\n]*)"|(\d*\.\d+|\d+\.?)|(\.[A-Za-z_][\w-]*|[A-Za-z_][A-Za-z0-9_]*%?)|(&&|\|\||[=!<>]=|[-+*/=<>!.,;:()[\]{}])|([\s\S])/g;
  let line = 1;
  for (const m of text.matchAll(re)) {
    const at = m.index, end = at + m[0].length;
    if (m[1]) line++;
    else if (m[3] != null) out.push({ t: "str", v: m[3], line, at, end });
    else if (m[4]) out.push({ t: "num", v: Number(m[4]), line, at, end });
    else if (m[5]) out.push({ t: m[5][0] === "." ? "field" : "word", v: m[5], line, at, end }); // field: .bennett.status.some-name
    else if (m[6]) out.push({ t: "sym", v: m[6], line, at, end });
    else if (m[7]) out.push({ t: "bad", v: m[7], line, at, end });
  }
  return out;
}

// Splits "key=value" pairs of a header statement; value is a list of tokens up to the next key.
function pairs(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], plus = t.v === "+" && tokens[i + 1]?.t === "word" && tokens[i + 2]?.v === "=";
    if (plus) { // +params=[stacks=5]
      const p = { key: `+${tokens[i + 1].v}`, val: [] };
      for (i += 3; i < tokens.length; i++) { p.val.push(tokens[i]); if (tokens[i].v === "]") break; }
      out.push(p);
      continue;
    }
    if (t.t === "word" && tokens[i + 1]?.v === "=") { out.push({ key: t.v.toLowerCase(), val: [] }); i++; continue; }
    if (out.length) out.at(-1).val.push(t); else out.push({ key: null, val: [t] });
  }
  return out;
}
const number = (val) => { // 12, -3, 0.0496*2, 0.0551*12*0.8
  let sign = 1, v = [...val];
  if (v[0]?.v === "-") { sign = -1; v = v.slice(1); }
  const clean = v.length % 2 === 1 && v.every((t, i) => (i % 2 ? t.v === "*" : t.t === "num"));
  return clean ? v.reduce((x, t, i) => (i % 2 ? x : x * t.v), sign) : NaN;
};
const text1 = (val) => val.map((t) => t.v).join("");

// ---------- artifacts ----------
// The stat lines only give totals, so every sands / goblet / circlet is tried and the one that leaves clean average
// rolls is the build. When none does, the closest one explains what is off.
// The Worker runs this too and has little CPU time, so only main stats the totals can contain are tried, and the
// sentences are written for the closest build alone.
const ROLLS = Object.entries(ROLL);
function readArtifacts(total, pieces) {
  const single = Object.keys(total).filter((k) => !ROLL[k] && total[k]); // elemental, physical or healing: one main stat each
  const pick = (table) => { const own = Object.entries(table).filter(([k]) => single.includes(k)); return own.length ? own : Object.entries(table).filter(([k]) => ROLL[k]); };
  const goblets = pick(GOBLET), circlets = pick(CIRCLET);
  let best = null;
  search: for (const kind of pieces) for (const s of Object.entries(SANDS)) for (const g of goblets) for (const c of circlets) {
    const slots = [["hp", FLOWER], ["atk", PLUME], s, g, c];
    const bad = compare(total, kind, slots, best?.bad);
    if (!best || bad < best.bad) best = { bad, kind, slots };
    if (!bad) break search;
  }
  const issues = [], subs = {};
  compare(total, best.kind, best.slots, Infinity, issues, subs);
  return { bad: best.bad, issues, subs, kind: best.kind, mains: best.slots.slice(2).map(([k]) => k) };
}
// How far the totals are from one set of main stats; 0 = a clean build. With issues/subs given, says why and which rolls.
// Stops counting once it is worse than `limit`.
function compare(total, kind, slots, limit = Infinity, issues = null, subs = null) {
  const given = (k) => slots.reduce((sum, [m, v], i) => (m !== k ? sum : sum + (kind.game && kind.main[i] < 1 ? GAME_4STAR[k] ?? 0.348 : v * kind.main[i])), 0);
  let bad = 0, sum = 0;
  for (const k of new Set([...Object.keys(total), ...slots.map(([m]) => m)])) {
    if (ROLL[k] || Math.abs((total[k] ?? 0) - given(k)) <= 0.002) continue;
    bad += 60; issues?.push(`${statName(k)} doesn't match one main stat`);
  }
  if (bad >= limit) return bad;
  for (const [k, avg] of ROLLS) {
    const n = ((total[k] ?? 0) - given(k)) / (avg * kind.sub), whole = Math.round(n);
    let same = 0;
    for (const [m] of slots) if (m === k) same++;
    const slack = 0.06 + 0.03 * same, cap = 12 - 2 * same; // main stats are often typed rounded (187 EM for 186.5)
    if (subs) subs[k] = whole;
    sum += whole;
    if (bad >= limit) return bad;
    if (n < -slack) { bad += 40 - n; issues?.push(`${statName(k)} is lower than its main stat gives`); continue; }
    if (Math.abs(n - whole) > slack) { bad += 8; issues?.push(`${statName(k)} isn't a whole number of average rolls (${n.toFixed(1)})`); }
    if (whole < 2) { bad += 3 * (2 - whole); issues?.push(`${statName(k)} has ${whole} substat roll${whole === 1 ? "" : "s"}; every stat starts with 2`); }
    if (whole > cap) { bad += 3 * (whole - cap); issues?.push(`${statName(k)} has ${whole} substat rolls; the most possible here is ${cap}`); }
  }
  if (sum !== kind.rolls) { bad += Math.abs(sum - kind.rolls); issues?.push(`${sum} substat rolls in total; it has to be ${kind.rolls}`); }
  return bad;
}
const fix = (x) => String(Number(x.toFixed(6)));
function artifactLines(key, { mains, subs, kind }) {
  const table = [SANDS, GOBLET, CIRCLET];
  const main = mains.map((m, i) => `${m}=${fix(table[i][m] * kind.main[i + 2])}`).join(" ");
  const rolls = Object.entries(ROLL).map(([s, v]) => `${s}=${fix(v * kind.sub)}*${subs[s]}`).join(" ");
  return `${key} add stats hp=${fix(FLOWER * kind.main[0])} atk=${fix(PLUME * kind.main[1])} ${main}; #main\n${key} add stats ${rolls};`;
}

// ---------- the check ----------
export function checkConfig(text, roster, names = {}) {
  const errors = [], notes = [], members = new Map();
  const err = (m) => { if (!errors.includes(m)) errors.push(m); };
  const note = (m) => { if (!notes.includes(m)) notes.push(m); };
  const done = (config = "") => ({ ok: !errors.length, errors, notes, config, members: [...members.values()] });
  text = String(text ?? "").replace(/^\uFEFF/, "");
  if (!text.trim()) { err("The config is empty."); return done(); }
  if (text.length > MAX_CHARS) { err(`The config is too long (${text.length.toLocaleString("en-US")} characters, the most is ${MAX_CHARS.toLocaleString("en-US")}).`); return done(); }

  const lookup = (kind, raw) => {
    for (const k of [raw, raw.toLowerCase(), fold(raw)]) {
      if (Object.hasOwn(roster[kind], k)) return k;
      if (Object.hasOwn(roster.alias[kind], k)) return roster.alias[kind][k];
    }
    return null;
  };
  const label = (kind, k) => names[kind]?.[k] ?? k;
  const who = (k) => label("character_names", k);
  const tokens = tokenize(text);
  for (const t of tokens) if (t.t === "bad") err(`Line ${t.line}: unexpected character "${t.v}".`);

  // Split into header statements and the rotation.
  const script = [], cut = [], swap = [];
  let depth = 0, start = true, active = null, seconds = null, targets = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (start && t.t === "word") {
      const key = lookup("chars", t.v), next = tokens[i + 1];
      const isChar = next?.t === "word" && (next.v === "char" || next.v === "add");
      if (isChar || HEADERS.has(t.v)) {
        let j = i;
        while (j < tokens.length && tokens[j].v !== ";") j++;
        const body = tokens.slice(i + 1, j);
        if (depth) err(`Line ${t.line}: "${t.v}" has to be outside of any block.`);
        else if (isChar && !key) err(`Line ${t.line}: gcsim doesn't know the character "${t.v}".`);
        else if (isChar) member(key, body, t.line);
        else if (t.v === "active") active = body.length === 1 ? body[0].v : "";
        else if (t.v === "options") options(body);
        else if (t.v === "target") { targets++; target(body); }
        else if (t.v === "energy") { if (body[0]?.v !== "every" || text1(body) !== "everyinterval=480,720amount=1") note("Enemy particles: replaced with ours, one every 8 to 12 seconds."); }
        else if (t.v === "hurt") note("The enemy doesn't attack here, so the hurt line is left out.");
        cut.push([t.at, tokens[j]?.end ?? text.length]);
        i = j;
        continue;
      }
    }
    if (t.v === "{") depth++; else if (t.v === "}") depth--;
    start = t.v === ";" || t.v === "{" || t.v === "}";
    script.push(t);
  }
  if (depth) err("The rotation has a { without its }.");

  function get(key) {
    if (!members.has(key)) members.set(key, { key, sets: {}, total: {} });
    return members.get(key);
  }
  function member(key, body, line) {
    const m = get(key), at = `Line ${line}`;
    const kind = body[0].v === "char" ? "char" : body[1]?.v;
    const list = pairs(body.slice(body[0].v === "char" || kind === "stats" ? (kind === "stats" ? 2 : 1) : 1));
    for (const { key: k, val } of list) {
      if (k?.startsWith("+") && val.length > 2) note(`${who(key)}: starting values (${text1(val).slice(1, -1).replaceAll(",", ", ")}) are left out. Everyone starts fresh.`);
    }
    list.splice(0, list.length, ...list.filter((x) => !x.key?.startsWith("+")));
    if (kind === "char") {
      for (const { key: k, val } of list) {
        if (k === "lvl") m.lvl = text1(val);
        else if (k === "cons") m.cons = number(val);
        else if (k === "talent") m.talent = val.filter((t) => t.t === "num").map((t) => t.v).join("/");
        else err(`${at}: "${k ?? text1(val)}" isn't allowed on a character.`);
      }
    } else if (kind === "weapon") {
      if (m.weapon) err(`${who(key)} has two weapons.`);
      m.weapon = { raw: "" };
      for (const { key: k, val } of list) {
        if (k === "weapon") { m.weapon.raw = val.map((t) => t.v).join(" "); m.weapon.key = lookup("weapons", m.weapon.raw); }
        else if (k === "refine") m.weapon.refine = number(val);
        else if (k === "lvl") m.weapon.lvl = text1(val);
        else err(`${at}: "${k ?? text1(val)}" isn't allowed on a weapon.`);
      }
    } else if (kind === "set") {
      let set = null, count = 0;
      for (const { key: k, val } of list) {
        if (k === "set") set = val.map((t) => t.v).join(" ");
        else if (k === "count") count = number(val);
        else err(`${at}: "${k ?? text1(val)}" isn't allowed on a set.`);
      }
      const s = lookup("sets", set ?? "");
      if (!s) err(`${who(key)}: gcsim doesn't know the set "${set}".`);
      else m.sets[s] = (m.sets[s] ?? 0) + count;
    } else if (kind === "stats") {
      for (const { key: k, val } of list) {
        const v = number(val);
        if (k && (ROLL[k] || ELEMENTAL[k] || k === "phys%" || k === "heal") && Number.isFinite(v)) m.total[k] = (m.total[k] ?? 0) + v;
        else if (k === "dmg%" || k === "atkspd%") err(`${who(key)}: artifacts don't give ${k}. Remove it.`);
        else err(`${at}: can't read "${k ?? ""}${k ? "=" : ""}${text1(val)}" as an artifact stat.`);
      }
    } else err(`${at}: "add ${kind ?? ""}" isn't allowed.`);
  }
  // gcsim's documented recipe for random delays runs every action through a function that waits randnorm() frames first.
  // We use a fixed swap delay instead, so a function that uses randnorm() is emptied; anywhere else randnorm() becomes
  // its average, 0. Wrappers that do something else (walking onto shards) stay as they are.
  function dropRandomDelays() {
    let found = false;
    const block = (i) => { // index range of the { } that follows script[i]
      let a = i, open = 0;
      while (a < script.length && script[a].v !== "{") a++;
      for (let b = a; b < script.length; b++) { if (script[b].v === "{") open++; else if (script[b].v === "}" && !--open) return [a, b]; }
      return null;
    };
    const put = (from, to, text, tokens) => {
      swap.push([script[from].at, script[to].end, text]);
      script.splice(from, to - from + 1, ...tokens.map((v) => ({ t: typeof v === "number" ? "num" : /^\w/.test(v) ? "word" : "sym", v, line: script[from].line, at: script[from].at, end: script[to].end })));
    };
    for (let i = 0; i < script.length; i++) {
      if (script[i].v !== "fn" || script[i + 1]?.v === "execute_action") continue;
      const b = block(i);
      if (b && script.slice(...b).some((t) => t.v === "randnorm")) { put(b[0], b[1], "{ return 0; }", ["{", "return", 0, ";", "}"]); found = true; }
    }
    for (let i = 0; i < script.length; i++) if (script[i].v === "randnorm" && script[i + 1]?.v === "(" && script[i + 2]?.v === ")") { put(i, i + 2, "0", [0]); found = true; }
    if (found) note("Random delays are left out. We use a fixed 12-frame swap delay.");
  }
  function options(body) {
    for (const { key: k, val } of pairs(body)) {
      if (k === "duration") seconds = number(val);
      else if (k === "iteration" || (k === "swap_delay" && number(val) === 12) || k === "workers" || k === "debug") { /* same as ours, or no effect on the result */ }
      else note(`Option "${k ?? text1(val)}": replaced with ours.`);
    }
  }
  function target(body) {
    for (const { key: k, val } of pairs(body)) {
      if ((k === "lvl" && number(val) === 100) || (k === "resist" && number(val) === 0.1) || k === "radius" || k === "pos" || k === "freeze_resist" || k === "hp") continue;
      note("Enemy: replaced with ours, level 100 with 10% resistance.");
    }
  }

  // Members
  const off = {};
  if (members.size !== 4) err(`A team has 4 characters; this one has ${members.size}.`);
  for (const m of members.values()) {
    const c = roster.chars[m.key], name = who(m.key);
    if (m.lvl == null) { err(`${name} has no "char" line.`); continue; }
    if (m.lvl !== "90/90") note(`${name} is set to level 90.`);
    if (m.talent !== "10/10/10") (off.talents ??= []).push(name);
    if (!Number.isInteger(m.cons) || m.cons < 0 || m.cons > 6) err(`${name}: constellations go from 0 to 6.`);
    else if (c.rarity === 4 && m.cons !== 6) { note(`${name} is set to C6, like every 4★.`); m.cons = 6; }
    const w = m.weapon;
    if (!w) err(`${name} has no weapon.`);
    else if (!w.key) err(`${name}: gcsim doesn't know the weapon "${w.raw}".`);
    else {
      const wn = label("weapon_names", w.key), info = roster.weapons[w.key];
      if (info.weapon && c.weapon && info.weapon !== c.weapon) err(`${name} can't use ${wn}. It's a ${info.weapon}, and they use a ${c.weapon}.`);
      if (w.lvl !== "90/90" && info.rarity >= 3) note(`${name}'s weapon is set to level 90.`);
      if (info.rarity < 3) err(`${name}: ${wn} is below 3★.`);
      if (!Number.isInteger(w.refine) || w.refine < 1 || w.refine > 5) err(`${name}: weapon refinement goes from 1 to 5.`);
      else if (info.rarity === 3 && w.refine !== 5) { note(`${wn} is set to R5, like every 3★ weapon.`); w.refine = 5; }
    }
    const counts = Object.values(m.sets), pieces = counts.reduce((a, n) => a + n, 0);
    if (!pieces) err(`${name} has no artifact set.`);
    else if (counts.some((n) => !Number.isInteger(n) || n < 1) || pieces > 5) err(`${name} wears more than 5 set pieces, or a set count can't be read.`);
    const four = Object.entries(m.sets).some(([s, n]) => n >= 4 && roster.sets[s].max === 4);
    if (!Object.keys(m.total).length) err(`${name} has no artifact stats.`);
    else {
      const build = readArtifacts(m.total, four ? FOUR_STAR : FULL);
      if (build.bad) err(`${name}'s artifacts: ${build.issues.slice(0, 3).join("; ")}.${four ? " A 4★ set has four 4★ pieces and one 5★ piece, so substats are 0.84 times as high." : ""}`);
      m.build = build;
    }
  }
  if (off.talents) note(off.talents.length === members.size ? "Talents are set to 10/10/10." : `${off.talents.join(" and ")}: talents are set to 10/10/10.`);
  const held = {};
  for (const m of members.values()) if (m.weapon?.key && roster.weapons[m.weapon.key].once) (held[m.weapon.key] ??= []).push(who(m.key));
  for (const [w, list] of Object.entries(held)) if (list.length > 1) err(`${list.join(" and ")} both hold ${label("weapon_names", w)}. A team has one copy of it.`);
  if (targets > 1) err("Use one enemy.");
  if (seconds != null && !(seconds >= MIN_SECONDS)) err(`The fight has to last at least ${MIN_SECONDS} seconds (options duration=${MIN_SECONDS}).`);
  if (seconds > MAX_SECONDS) err(`The fight can last at most ${MAX_SECONDS} seconds.`);
  if (active == null) err('Say who starts, for example "active bennett;".');
  else if (!members.has(lookup("chars", active))) err(`"active ${active}" isn't one of the team.`);

  dropRandomDelays();

  // Rotation: every name has to be a team member, an action, a known function, or something the script itself declares.
  const own = new Set();
  script.forEach((t, i) => {
    if (t.t !== "word") return;
    const prev = script[i - 1];
    if (prev?.v === "let" || prev?.v === "fn") own.add(t.v);
    if ((prev?.v === "fn" || script[i - 2]?.v === "fn") && script[prev?.v === "fn" ? i + 1 : i - 1]?.v === "(") {
      for (let j = script.findIndex((x, n) => n >= i - 1 && x.v === "("); script[j] && script[j].v !== ")"; j++) if (script[j].t === "word") own.add(script[j].v);
    }
  });
  let acts = 0, square = 0;
  script.forEach((t, i) => {
    if (t.v === "[") square++; else if (t.v === "]") square--;
    if (t.t !== "word") return; // numbers, printed text and .character.state (read-only) are fine
    const next = script[i + 1], v = t.v;
    if (Object.hasOwn(REFUSED, v)) { err(`Line ${t.line}: ${v} isn't allowed; ${REFUSED[v]}.`); return; }
    if (square > 0 && next?.v === "=") return; // attack[travel=10]
    if (KEYWORDS.has(v)) return;
    if (own.has(v)) return;
    if (next?.v === "(") { if (!FUNCTIONS.has(v) && !ACTIONS.has(v)) err(`Line ${t.line}: ${v}() isn't allowed.`); return; }
    if (ACTIONS.has(v)) { acts++; return; }
    if (FUNCTIONS.has(v)) return;
    const c = lookup("chars", v);
    if (c && members.has(c)) return;
    err(c ? `Line ${t.line}: ${who(c)} isn't in the team.` : `Line ${t.line}: "${v}" isn't allowed in a rotation.`);
  });
  if (!acts) err("The rotation has no actions.");
  if (errors.length) return done();

  // The config that gets simulated.
  let rotation = "", at = 0;
  const edits = [...cut.map(([a, b]) => [a, b, ""]), ...swap].sort((x, y) => x[0] - y[0]);
  for (const [a, b, put] of edits) { if (a < at) continue; rotation += text.slice(at, a) + put; at = b; }
  rotation = (rotation + text.slice(at)).split(/\r?\n/).map((l) => l.replace(/\s+$/, "")).filter((l) => !/^\s*#/.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const head = [...members.values()].map((m) => [
    `${m.key} char lvl=90/90 cons=${m.cons} talent=10,10,10;`,
    `${m.key} add weapon="${m.weapon.key}" refine=${m.weapon.refine} lvl=90/90;`,
    ...Object.entries(m.sets).map(([s, n]) => `${m.key} add set="${s}" count=${n};`),
    artifactLines(m.key, m.build),
  ].join("\n")).join("\n\n");
  return done(`${head}

options iteration=300 duration=${seconds ?? MIN_SECONDS} swap_delay=12;
target lvl=100 resist=0.1 radius=2 pos=0,2.4 freeze_resist=1;
energy every interval=480,720 amount=1;
active ${lookup("chars", active)};
${rotation}
`);
}

// ---------- after the simulation ----------
// gcsim's own counters. Not enough energy or stamina means the rotation can't be played as written, so it's refused.
// Waiting for a cooldown only costs the team its own damage, so that and a Burst that isn't used in every run are
// pointed out but allowed. Waiting for the 1 s swap cooldown is normal play and isn't counted.
const BLOCKING = { insufficient_energy: "waits for energy", insufficient_stamina: "runs out of stamina" };
const COSTLY = { skill_cd: "waits for their Skill cooldown", burst_cd: "waits for their Burst cooldown" };
const WAIT_LIMIT = 0.1; // mean seconds per run
function waits(result, charName, kinds) {
  return result.character_details.flatMap((c, i) => Object.entries(kinds)
    .map(([k, text]) => [text, result.statistics.failed_actions?.[i]?.[k]?.mean ?? 0]).filter(([, m]) => m > WAIT_LIMIT)
    .map(([text, m]) => `${charName(c.name)} ${text} (${m.toFixed(1)} s in total)`));
}
const same = (k) => k;
export function runErrors(result, charName = same) {
  const st = result.statistics, out = waits(result, charName, BLOCKING);
  if (!(st.dps?.mean > 0)) out.push("The team did no damage");
  if (st.duration?.mean < MIN_SECONDS - 1) out.push(`The fight ended after ${st.duration.mean.toFixed(0)} seconds; it has to last ${MIN_SECONDS}`);
  return out;
}
export function runNotes(result, charName = same) {
  const out = waits(result, charName, COSTLY);
  result.character_details.forEach((c, i) => {
    const q = result.statistics.character_actions?.[i]?.sources?.burst;
    if (q && q.min !== q.max) out.push(`${charName(c.name)} bursts ${q.min} to ${q.max} times, depending on the run`);
  });
  return out;
}

// Main stats and substat rolls per member of a config in this site's format, for the cards (same as precompute.mjs).
export function gearOf(cfg, key) {
  const lines = String(cfg ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith(`${key} add stats `));
  const read = (l) => l.replace(/#.*$/, "").replace(/;\s*$/, "").trim().split(/\s+/).slice(3).map((p) => p.split("="));
  const main = lines.find((l) => /#\s*main\b/.test(l)), sub = lines.find((l) => l !== main && /\*\d+/.test(l)), out = {};
  if (main) { const p = read(main); if (p[0]?.[0] === "hp" && p[1]?.[0] === "atk" && p.length === 5) out.mains = p.slice(2).map(([k]) => k); }
  if (sub) for (const [k, v] of read(sub)) { const n = Number(v?.split("*")[1]); if (Number.isInteger(n)) (out.subs ??= {})[k] = (out.subs[k] ?? 0) + n; }
  return out;
}

// Wiki and endgame pages. wiki.html answers every /wiki/<section>/<entry>/<tab> and /endgame/<mode>/<season>/<part> address.
// Data: index.json and one JSON per entry under wiki/ on the data host (kodie/tools/build-wiki.mjs), plus the team list
// for the best sims.
import { DATA_BASE, loadData } from "./config.js";
import { menu, setPage } from "./shell.js";
import { still } from "./motion.js";
import { readAddress } from "./address.js";
import { copy, esc, int } from "./cards.js";
import { drawUnit, prefetch, unitHtml, unitSlices } from "./breakdown.js";
import { consGroups, DEFAULT_PRESET, onePerTeam, passes } from "./presets.js";
import { elementColor, openShare } from "./share.js";

const BASE = `${DATA_BASE}wiki/`;
const view = document.getElementById("wiki");
const $ = (s, el = view) => el.querySelector(s), $$ = (s, el = view) => [...el.querySelectorAll(s)];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const pic = (file) => (file ? `${BASE}a/${file}` : "");
const img = (file, cls = "", alt = "") => (file ? `<img${cls ? ` class="${cls}"` : ""} src="${pic(file)}" alt="${esc(alt)}" loading="lazy">` : "");
const load = async (name, hash) => { const r = await fetch(`${BASE}${name}${hash ? `?v=${hash}` : ""}`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };

const ELEMENTS = ["pyro", "hydro", "anemo", "electro", "dendro", "cryo", "geo"], WEAPONS = ["sword", "claymore", "polearm", "catalyst", "bow"];
const RARE = { 5: "#F5B942", 4: "#A86AF0", 3: "#4A90E2" };
const TYPES = { ELEMENTAL: "Elemental", HILICHURL: "Hilichurl", ABYSS: "Abyss", FATUI: "Fatui", AUTOMATRON: "Automaton", HUMAN: "Human", BEAST: "Mystical Beast", BOSS: "Boss" };
const elColor = (e) => `var(--el-${e})`;
const icon = (name) => `images/wiki/${name}.webp`;
const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';

// ---------- game text ----------
// {kind|text} from build-wiki.mjs -> spans; plain numbers are highlighted unless they only count things ("3 hits").
const COUNTED = /^\s+(?:attacks?|hits?|strikes?|instances?|stacks?|times?|opponents?|enemies|targets?|characters?|shots?|points?|types?|pieces?|different|additional|or more)\b/i;
const NUMBER = /(?<![\w.,])[+-]?\d+(?:[.,]\d+)*(?:%|s\b)?(?:\/\d+(?:\.\d+)?(?:%|s\b)?)*(?!\w)/g;
const numbers = (s) => s.replace(NUMBER, (v, at, all) => (/^\d+$/.test(v) && COUNTED.test(all.slice(at + v.length)) ? v : `<span class="n">${v}</span>`));
function rich(text) {
  let s = esc(text);
  for (let i = 0; i < 4 && s.includes("{"); i++) s = s.replace(/\{(\w+)\|([^{}]*)\}/g, '<span class="$1">$2</span>');
  return s.split(/(<[^>]+>|&\w+;|&#\d+;)/).map((part, i) => (i % 2 ? part : numbers(part))).join("").replace(/\n/g, "<br>");
}
const text = (t) => (t ? `<p class="w-text">${rich(t)}</p>` : "");
const upgraded = (p) => text(p.d) + (p.base ? more("Before the upgrade", text(p.base)) : "");

// ---------- pieces ----------
const box = (title, body, side = "", line = false) => `<section class="w-box">${title || side ? `<div class="w-top${line ? " line" : ""}">${title ? (title.startsWith("<") ? title : `<h3>${title}</h3>`) : ""}${side}</div>` : ""}${body}</section>`;
const select = (id, label, options, now) => `<label class="w-level">${label} <select id="${id}">${options.map(([v, t]) => `<option value="${v}"${String(v) === String(now) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const strip = (pairs) => `<div class="w-strip">${pairs.map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join("")}</div>`;
const table = (head, rows, cls = "") => `<div class="w-scroll"><table class="w-table ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const more = (title, body) => `<details class="w-more"><summary>${title}${CHEV}</summary>${body}</details>`;
const stars = (r) => `<span class="w-stars r${r}" aria-label="${r} stars">${"★".repeat(r)}</span>`;
const typeTag = (w) => `<span><img class="wt" src="${icon(w)}" alt="">${cap(w)}</span>`;
const copyLink = '<button type="button" class="btn" data-share>copy link</button>', shareCard = '<button type="button" class="btn" data-card>share</button>';
const charLink = (c, note = "") => `<a class="w-link" href="/wiki/characters/${c.k}" style="--tint:${elColor(c.e)}">${img(c.t)}${esc(c.n)}${note ? ` <small>${note}</small>` : ""}</a>`;

let splashOn = true;
try { splashOn = localStorage.getItem("wiki-splash") !== "off"; } catch { /* storage blocked: the switch just isn't remembered */ }

function hero({ name, sub, face, item, card, splash, at: [x, y] = [], mark, tint, tags = [], facts = [] }) {
  const art = splash && splashOn; // the splash art, on the soft namecard (the Traveler has none)
  return `<header class="w-hero${art ? " art" : ""}" style="--tint:${tint}">
    ${art ? `<div class="w-art">${card ? `<i style="background-image:url(${pic(card)})"></i>` : ""}<img src="${pic(splash)}" alt="" style="--fx:${x};--fy:${y}"></div>` : mark ? `<i class="w-mark" style="--mark:url(${mark})"></i>` : ""}${art ? "" : face ? img(face, `w-face${item ? " item" : ""}`) : ""}
    <div class="w-meta"><h2>${esc(name)}</h2>${sub ? `<p class="w-sub">${esc(sub)}</p>` : ""}
      ${tags.length ? `<div class="w-tags">${tags.join("")}</div>` : ""}
      ${facts.length ? `<div class="w-facts">${facts.map(([k, v]) => `<span>${k}: <b>${v}</b></span>`).join("")}</div>` : ""}</div></header>`;
}

// ---------- index and teams ----------
let INDEX;
const by = {}; // section -> slug -> entry
const CATS = [["characters", "Characters"], ["weapons", "Weapons"], ["artifacts", "Artifacts"], ["enemies", "Enemies"]];
const cats = (now) => `<nav class="w-cats" aria-label="Wiki sections">${CATS.map(([k, l]) => `<a class="w-cat" href="/wiki/${k}"${k === now ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;

// The leaderboard's own rows: its default cost rules and one run per team, so both pages show the same numbers.
let teamsReady;
const teams = () => (teamsReady ??= (async () => {
  const [rows, cat, names] = await Promise.all([loadData("summary.json", []), loadData("catalog.json", {}), loadData("names.json", {})]);
  const char = {}, weapon = {}, set = {};
  for (const [k, c] of Object.entries(cat.chars ?? {})) {
    char[k] = INDEX.chars.find((e) => (/Player/.test(e.i) ? /Player/.test(c.icon) && c.element === e.e : c.icon === e.i));
  }
  for (const [map, names2, list] of [[weapon, names.weapon_names, INDEX.weapons], [set, names.artifact_names, INDEX.sets]]) {
    const find = Object.fromEntries(list.map((e) => [fold(e.n), e]));
    for (const [k, n] of Object.entries(names2 ?? {})) map[k] = find[fold(n)];
  }
  const all = rows.filter((t) => t.dps?.mean).sort((a, b) => b.dps.mean - a.dps.mean);
  return { all, base: onePerTeam(all.filter((t) => passes(t, DEFAULT_PRESET, false))).sort((a, b) => b.dps.mean - a.dps.mean), char, weapon, set, known: new Set(Object.keys(cat.chars ?? {})), name: (k) => char[k]?.n ?? names.character_names?.[k] ?? cap(k) };
})());
const pickRuns = (T, has) => { const base = T.base.filter(has); return base.length ? { runs: base, note: "C0R0" } : { runs: onePerTeam(T.all.filter(has)), note: "Uncapped" }; };
const runRow = (T, t, i) => `<a class="w-run${i ? "" : " base"}" href="/#${encodeURIComponent(t.id)}"><i>${i + 1}</i><span class="w-team">${t.members.map((m) => {
  const c = T.char[m.key];
  return `<span class="w-mem" style="--tint:${elColor(c?.e ?? "physical")}" title="${esc(T.name(m.key))} C${m.cons}">${img(c?.t, "", T.name(m.key))}<small>C${m.cons}</small></span>`;
}).join("")}</span><span class="w-dps">${t.version === "beta" ? '<span class="chip beta">Beta</span>' : ""}${i ? "" : "Baseline "}<b>${int(t.dps.mean)}</b> DPS</span></a>`;

// Best teammates: the best run with each one, next to the character's best run.
function options(runs, keyOf) {
  const best = new Map();
  for (const t of runs) for (const k of keyOf(t)) if (!best.has(k)) best.set(k, t.dps.mean);
  return [...best].map(([k, dps]) => ({ k, gap: dps / runs[0].dps.mean - 1 }));
}
const gap = (v) => (Math.abs(v) < 0.0005 ? '<b class="top">0%</b>' : `<b${v > 0 ? ' class="up"' : ""}>${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%</b>`);
// A weapon can wear another set than the run (gear.json): the better of the two for it.
// Constellation gain: the same team and gear at each level that has a run. Only with a run at C0 or the default level.
const consBody = (T, g) => {
  const [c, m] = [T.char[g.member.key], g.member], base = g.rows[0].run.dps.mean, prev = g.rows.length > 2, none = '<b class="top">—</b>';
  const face = (x) => `<img class="face" src="${pic(T.char[x.key]?.t)}" alt="" style="--tint:${elColor(T.char[x.key]?.e ?? "physical")}">${esc(T.name(x.key))}`, gear = (e) => (e ? `<img src="${pic(e.i)}" alt="${esc(e.n)}" title="${esc(e.n)}">` : "");
  return `<div class="w-cg-team"><span>${face(m)}${gear(T.weapon[m.weapon?.key])}<small>R${m.weapon?.refine ?? 1}</small>${((sets) => two(sets) + sets.map((s) => (s.plain ? "" : gear(s))).join(""))(parts(Object.keys(m.sets ?? {}).map((k) => T.set[k]).filter(Boolean)))}</span>${g.run.members.filter((x) => x !== m).map((x) => `<span>${face(x)}<small>C${x.cons}R${x.weapon?.refine ?? 1}</small></span>`).join("")}</div>
    <div class="w-cg-row head"><span></span>${prev ? "<i>vs prev</i>" : ""}<i>vs base</i></div>${g.rows.map((r, i) => `<${r.run.id ? `a href="/#${encodeURIComponent(r.run.id)}"` : "div"} class="w-cg-row" title="${esc(`${c?.n ?? ""} C${r.cons}`)}"><span><em>C${r.cons}</em>${int(r.run.dps.mean)}</span>${prev ? (i ? gap(r.run.dps.mean / g.rows[i - 1].run.dps.mean - 1) : none) : ""}${i ? gap(r.run.dps.mean / base - 1) : none}</${r.run.id ? "a" : "div"}>`).join("")}`;
};
const consCard = (T, groups) => {
  if (!groups.length) return "";
  const seen = {}, names = groups.map((g) => { const n = g.run.members.filter((x) => x !== g.member).map((x) => `${T.name(x.key)} C${x.cons}R${x.weapon?.refine ?? 1}`).join(" · "); seen[n] = (seen[n] ?? 0) + 1; return seen[n] > 1 ? `${n} (${seen[n]})` : n; });
  return box("Constellation gain", `<div id="cons-gain">${consBody(T, groups[0])}</div>`, groups.length > 1 ? `<select id="cons-team" aria-label="Team">${names.map((n, i) => `<option value="${i}">${esc(n)}</option>`).join("")}</select>` : "");
};
// The 2-pieces of a pair: one that is only a stat goes by the stat, any set with it will do (`p` in the index).
const parts = (sets) => (sets.length < 2 ? sets : sets.map((s) => (s.p ? { n: `2pc ${s.p}`, plain: INDEX.sets.filter((x) => x.p === s.p).map((x) => x.n).join(", ") } : s)));
const two = (list) => (list.length && list.every((e) => e.plain) ? `<em class="w-two" title="${esc(list.map((e) => e.n).join(" + "))}">2+2</em>` : ""); // in place of their pictures
const onSet = (o) => (o.on ? `with ${parts(o.on).map((s) => s.n).join(" + ")}` : "");
const itemRow = (section, list, o, tint, tag) => `<div class="w-item" style="--tint:${tint}">${two(list)}${list.map((e) => (e.plain ? "" : img(e.t ?? e.i))).join("")}<span>${list.map((e) => (e.plain ? `<u title="${esc(e.plain)}">${esc(e.n)}</u>` : `<a href="/wiki/${section}/${e.k}" title="${esc(e.n)}">${esc(e.n)}</a>`)).join(" + ")}${o.how || o.on ? `<i>${esc([o.how, onSet(o)].filter(Boolean).join(" · "))}</i>` : ""}</span>${o.refine ? `<small>R${o.refine}</small>` : ""}${tag && o.worn ? "<small>worn</small>" : ""}${gap(o.gap)}</div>`;
const optionCard = (title, rows, note = "vs peak") => (rows.length ? box(title, rows.slice(0, 5).join(""), `<small>${note}</small>`) : "");
const SUBSTATS = { cr: "CRIT Rate", cd: "CRIT DMG", "atk%": "ATK%", "hp%": "HP%", "def%": "DEF%", em: "Elemental Mastery", er: "Energy Recharge", atk: "Flat ATK", hp: "Flat HP", def: "Flat DEF" };

// ---------- lists ----------
const shown = {}; // section -> {q, on: {filter: Set}}
const texts = (key, label, of, names) => ({ key, label, buttons: names.map(([v, t]) => ({ v: String(v), t })), of });
const HUBS = {
  characters: { list: () => INDEX.chars, noun: "Characters", words: (c) => `${c.n} ${c.e} ${c.w}`, switch: true,
    tile: (c) => ({ img: c.t, face: true, tint: elColor(c.e), chips: `<span class="w-chip bl" title="${cap(c.e)}"><img src="${icon(c.e)}" alt=""></span><span class="w-chip br" title="${cap(c.w)}"><img src="${icon(c.w)}" alt=""></span>` }),
    filters: [{ key: "e", label: "Element", buttons: ELEMENTS.map((v) => ({ v, i: icon(v) })) }, { key: "w", label: "Weapon", buttons: WEAPONS.map((v) => ({ v, i: icon(v) })) }, texts("r", "Rarity", null, [[5, "5★"], [4, "4★"]])] },
  weapons: { list: () => INDEX.weapons, noun: "Weapons", words: (w) => `${w.n} ${w.w} ${w.s}`,
    tile: (w) => ({ img: w.i, tint: RARE[w.r], chips: `<span class="w-chip bl" title="${cap(w.w)}"><img src="${icon(w.w)}" alt=""></span>` }),
    filters: [{ key: "w", label: "Weapon", buttons: WEAPONS.map((v) => ({ v, i: icon(v) })) }, texts("r", "Rarity", null, [[5, "5★"], [4, "4★"], [3, "3★"]])] },
  artifacts: { list: () => INDEX.sets, noun: "Artifacts", words: (s) => s.n, tile: (s) => ({ img: s.i, tint: RARE[s.r] }), filters: [] },
  enemies: { list: () => INDEX.enemies, noun: "Enemies", words: (e) => `${e.n} ${TYPES[e.c]}`, tile: (e) => ({ img: e.i, tint: "var(--text-dim)" }), filters: [texts("c", "Type", null, Object.entries(TYPES))] },
};
function hub(section) {
  const H = HUBS[section], list = H.list(), noun = H.noun.toLowerCase();
  const st = (shown[section] ??= { q: "", on: Object.fromEntries(H.filters.map((f) => [f.key, new Set()])) });
  view.innerHTML = `<div class="w-head">${cats(section)}<p class="w-count"><b></b> ${H.noun}</p></div>
    <div class="w-bar"><label class="w-search">${SEARCH}<input type="search" placeholder="Search ${noun}…" autocomplete="off" aria-label="Search ${noun}"></label>
      ${H.filters.map((f) => `<div class="w-group" role="group" aria-label="${f.label}">${f.buttons.map((b) => `<button type="button" data-f="${f.key}" data-v="${b.v}" aria-pressed="false" title="${esc(b.t ?? cap(b.v))}"${b.i ? "" : ' class="text"'}>${b.i ? `<img src="${b.i}" alt="${cap(b.v)}">` : esc(b.t)}</button>`).join("")}</div>`).join("")}
      ${H.switch ? `<button type="button" class="w-switch" role="switch" aria-checked="${splashOn}" data-splash>Splash art<i></i></button>` : ""}
      <button type="button" class="btn" data-clear hidden>clear</button></div>
    <div class="w-grid">${list.map((e) => { const t = H.tile(e); return `<a class="w-card ${t.face ? "face" : "item"}" href="/wiki/${section}/${e.k}" style="--tint:${t.tint}"><div class="w-tile">${img(t.img)}${e.b ? '<span class="w-new">Beta</span>' : ""}${t.chips ?? ""}</div><p class="w-name">${esc(e.n)}</p></a>`; }).join("")}</div>
    <p class="w-empty" hidden>No ${noun} match.<button type="button" class="btn" data-clear>clear</button></p>`;
  const cards = $$(".w-card"), q = $("input"), hay = list.map((e) => fold(H.words(e)));
  const apply = () => {
    st.q = q.value;
    const words = q.value.trim().split(/\s+/).map(fold).filter(Boolean);
    for (const b of $$("[data-f]")) b.setAttribute("aria-pressed", st.on[b.dataset.f].has(b.dataset.v));
    let n = 0;
    list.forEach((e, i) => { const ok = words.every((w) => hay[i].includes(w)) && Object.entries(st.on).every(([k, s]) => !s.size || s.has(String(e[k]))); cards[i].hidden = !ok; n += ok; });
    $(".w-count b").textContent = n;
    $(".w-empty").hidden = n > 0;
    $(".w-bar [data-clear]").hidden = !words.length && Object.values(st.on).every((s) => !s.size);
  };
  q.value = st.q;
  q.oninput = apply;
  for (const b of $$("[data-f]")) b.onclick = () => { const s = st.on[b.dataset.f]; s.delete(b.dataset.v) || s.add(b.dataset.v); apply(); };
  for (const b of $$("[data-clear]")) b.onclick = () => { q.value = ""; Object.values(st.on).forEach((s) => s.clear()); apply(); q.focus(); };
  apply();
}

// ---------- detail pages ----------
// Entries the beta changes have two versions; ?beta picks the second.
// The address keeps what a page is switched to: ?beta, ?as=support.
const query = (set) => { const p = new URLSearchParams(location.search); for (const [k, v] of Object.entries(set)) { if (v === null) p.delete(k); else p.set(k, v); } const s = p.toString().replace(/=(?=&|$)/g, ""); return s ? `?${s}` : ""; };
const wantBeta = (e) => Boolean(e.b2) && new URLSearchParams(location.search).has("beta");
const entry = (dir, e) => (wantBeta(e) ? load(`${dir}/${e.k}.beta.json`, e.b2) : load(`${dir}/${e.k}.json`, e.h));
const versions = (e) => (e.b2 ? `<div class="seg" role="group" aria-label="Version">${[[false, `Live ${INDEX.live}`], [true, `Beta ${INDEX.beta}`]].map(([b, t]) => `<button type="button" data-beta="${b ? 1 : ""}" aria-pressed="${wantBeta(e) === b}">${t}</button>`).join("")}</div>` : "");
const betaTag = (e) => (e.b ? ['<span class="chip beta">Beta</span>'] : []);
const at = {}; // remembered level choices
const levelBox = (id, rows, start, names) => {
  at[id] = rows.some((r) => r[0] === at[id]) ? at[id] : start;
  const show = () => { const now = rows.find((r) => r[0] === at[id]); return strip(names.map((n, i) => [n, typeof now[i + 1] === "number" ? int(now[i + 1]) : esc(now[i + 1])]).filter(([n]) => n)); };
  return { html: box("Base Stats", `<div id="${id}-out">${show()}</div>`, select(id, "Level", rows.map((r) => [r[0], r[0]]), at[id])), wire: () => { $(`#${id}`).onchange = (e) => { at[id] = e.target.value; $(`#${id}-out`).innerHTML = show(); }; } };
};

let charts = [], chartLib;
const loadCharts = () => (chartLib ??= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/chart.umd.min.js"; s.onload = ok; s.onerror = no; document.head.append(s); }));

// Characters who are played both ways: their Overview has a DPS / Support switch. The first member leads a run, as on the tier list.
const TWO_ROLES = new Set(["anastasya", "yaemiko", "mitya", "danica"]), ROLE = { dps: "DPS", support: "Support" };
const TABS = [["", "Overview"], ["talents", "Combat Talents"], ["stats", "Passives & Stats"], ["constellations", "Constellations"]];
async function character(c, tab) {
  const [d, T, gear] = await Promise.all([entry("c", c), teams(), INDEX.gear && !TABS.slice(1).some(([k]) => k === tab) ? load("gear.json", INDEX.gear).catch(() => ({})) : {}]);
  const is = (m) => T.char[m.key] === c;
  const pick = (role) => pickRuns(T, (t) => t.members.some(is) && (!role || is(t.members[0]) === (role === "dps"))), now = TABS.some(([k]) => k === tab) ? tab : "";
  const both = Object.keys(T.char).some((k) => T.char[k] === c && TWO_ROLES.has(k)) ? { dps: pick("dps"), support: pick("support") } : null, peak = (r) => both[r].runs[0]?.dps.mean ?? 0;
  // One role without runs: no switch. Otherwise the asked one, else the stronger.
  const role = !both || !peak("dps") || !peak("support") ? "" : both[new URLSearchParams(location.search).get("as")] ? new URLSearchParams(location.search).get("as") : peak("dps") >= peak("support") ? "dps" : "support";
  const { runs, note } = role ? both[role] : pick();
  const q = query({ beta: wantBeta(c) ? "" : null });
  const mates = runs.length ? options(runs, (t) => t.members.map((m) => T.char[m.key]).filter((x) => x && x !== c)) : [];
  let cons = consGroups(T.all.filter((t) => t.members.some(is) && (!role || is(t.members[0]) === (role === "dps"))), is);
  // Gear is compared by sims in the character's best team (gear.json). Without them there are no gear cards.
  let weapons = [], picks = [], sets = []; // picks: the weapons shown before "show all"
  const setsOf = (o) => o.k.split("+").map((k) => by.artifacts[k]);
  const lab = runs[0] && Object.entries(gear).find(([k]) => T.char[k.replace("-support", "")] === c && k.endsWith("-support") === (role === "support"))?.[1];
  // Constellations in that team come first; its site runs would only repeat them.
  if (lab?.cons) {
    const { levels, members, at } = lab.cons, team = [...lab.team].sort().join(), rows = levels.map(([c, dps]) => ({ cons: c, run: { dps: { mean: dps } } }));
    cons = [{ run: { members }, member: members[at], rows }, ...cons.filter((g) => g.run.members.map((m) => m.key).sort().join() !== team)];
  }
  const other = lab && [...lab.team].sort().join() !== runs[0].members.map((m) => m.key).sort().join() ? lab.team.map((k) => T.char[k]?.n ?? k).join(" · ") : ""; // not the team of the first run
  if (lab) {
    const list = (rows, worn, of) => [...(worn ? [{ ...of(worn), id: worn, gap: 0, worn: true }] : []), ...rows.map(([id, v, sets]) => ({ ...of(id), id, gap: v, on: sets && setOf(sets).k ? setsOf(setOf(sets)) : null }))].filter((o) => o.k).sort((a, b) => b.gap - a.gap);
    const weaponOf = (id) => { const [k, r] = id.split("@"); return { k: T.weapon[k], refine: Number(r) }; }, setOf = (id) => { const ks = id.split("+").map((k) => T.set[k.split(":")[0]]?.k); return { k: ks.every(Boolean) ? ks.sort().join("+") : "" }; };
    weapons = list(lab.weapons, lab.weapon, weaponOf);
    const how = new Map(lab.top); picks = weapons.filter((o) => how.has(o.id)).map((o) => ({ ...o, how: how.get(o.id) }));
    // One list: a character wears a 4-piece or two 2-pieces.
    sets = list([...lab.set4, ...lab.set2], /^[^+]+:4$|^[^+]+:2\+[^+]+:2$/.test(lab.sets) ? lab.sets : "", setOf);
    // Pairs with the same two stats are one row: the worn one, else the best.
    const same = new Map(), named = (o) => parts(setsOf(o)).map((s) => s.n).sort().join(); for (const o of sets) if (!same.has(named(o)) || o.worn) same.set(named(o), o);
    sets = sets.filter((o) => same.get(named(o)) === o);
  }
  const subs = (lab?.subs ?? []).filter(([, v]) => v > 0.0005);
  const weaponRows = (list) => list.map((o) => itemRow("weapons", [o.k], o, RARE[o.k.r], true)).join("");
  const bestRuns = () => box("Best sims", runs.slice(0, 5).map((t, i) => runRow(T, t, i)).join(""), `<small>${note}</small>`);
  const overview = () => (runs.length ? (lab ? bestRuns() + consCard(T, cons) : "") + `${other ? `<p class="w-text muted">Weapons, sets and substats tested in ${esc(other)}</p>` : ""}<div class="${lab ? `w-cols${subs.length ? "" : " three"}` : "w-duo"}">${lab ? "" : bestRuns()}${
    optionCard("Best teammates", mates.map((o) => itemRow("characters", [o.k], o, elColor(o.k.e))))}${
    picks.length ? box("Top Weapons", `<div id="picks">${weaponRows(picks)}</div>${weapons.length > picks.length ? `<button type="button" class="btn w-all" aria-expanded="false" aria-controls="picks">show all ${weapons.length}</button>` : ""}`, "<small>vs sim build</small>") : ""}${
    optionCard("Top Artifact sets", sets.map((o) => itemRow("artifacts", parts(setsOf(o)), o, RARE[setsOf(o)[0].r], true)), "vs sim build")}${
    subs.length ? box("Substat value", subs.map(([k, v]) => `<div class="w-item"><span>${SUBSTATS[k]}</span><b class="up">+${(v * 100).toFixed(2)}%</b></div>`).join(""), "<small>per roll</small>") : ""}</div>${lab ? "" : consCard(T, cons)}<div class="w-unit loading" id="unit">${unitHtml()}</div>`
    : box("Best sims", `<p class="w-text muted">No sims yet.</p>`));
  const stats = levelBox("lv", d.stats, "90/90", d.names), first = d.stats[0], top = d.stats.find(([l]) => l === "90/90");
  const panes = {
    "": overview,
    talents: () => box("Combat Talents", `<div class="w-top line"><div class="w-subs" role="group" aria-label="Talents">${d.talents.map((t, i) => `<button type="button" data-t="${i}">${t.t}</button>`).join("")}</div>${select("tl", "Level", [], 10)}</div><div id="talent"></div>`),
    stats: () => stats.html + box("Ascension", `<p class="w-gain">Level 1 → 90: ${[...["HP", "ATK", "DEF"].map((n, i) => [n, int(top[i + 1] - first[i + 1])]), d.bonus].map(([n, v]) => `<span>${esc(n)} <b>+${v}</b></span>`).join("")}</p>`)
      + box("Passives", d.passives.map((p) => `<h4>${p.u ? `<span class="w-no">${p.u}</span> ` : ""}${esc(p.n)}</h4>${upgraded(p)}`).join('<hr class="w-rule">')),
    constellations: () => box("Constellations", `<div class="w-cons">${d.cons.map((x, i) => `<div class="w-con"><h4><span class="w-no">C${i + 1}</span>${esc(x.n)}</h4>${upgraded(x)}</div>`).join("")}</div>`),
  };
  const row = (list) => (o) => { const es = list(o); return { icons: es.every((e) => e.plain) ? [""] : es.filter((e) => !e.plain).map((e) => pic(e.t ?? e.i)), names: es.map((e) => e.n), gap: o.gap, worn: o.worn, note: onSet(o) }; };
  return {
    title: c.n,
    card: async () => ({
      name: c.n, color: elementColor(c.e), tags: [icon(c.e), icon(c.w)], label: `${cap(c.e)} · ${cap(c.w)}${role ? ` · ${ROLE[role]}` : ""}`, splash: pic(c.a), face: c.f, mark: `images/wiki/mark-${c.e}.webp`, url: `gi.analytics.moe/wiki/characters/${c.k}`, mates: mates.slice(0, 5).map(row((o) => [o.k])),
      weapons: picks.map((o) => ({ ...row(() => [o.k])(o), names: [`${o.k.n} R${o.refine}`] })), sets: sets.slice(0, 5).map(row((o) => parts(setsOf(o)))), cons: (cons[$("#cons-team")?.value ?? 0]?.rows ?? []).map((r) => [r.cons, r.run.dps.mean]), subs: subs.slice(0, 6).map(([k, v]) => [{ em: "EM", er: "ER" }[k] ?? SUBSTATS[k], v]),
      ...(runs[0] ? unitSlices(await prefetch(runs[0].file), runs[0].members.findIndex(is)) : { cat: [] }), stats: d.names.map((n, i) => [n, typeof top[i + 1] === "number" ? int(top[i + 1]) : top[i + 1]]),
      runs: runs.slice(0, 5).map((t, i) => ({ dps: t.dps.mean, base: !i, faces: t.members.map((m) => ({ src: pic(T.char[m.key]?.t), color: elementColor(T.char[m.key]?.e ?? "physical"), cons: m.cons })) })),
    }),
    html: hero({ name: c.n, sub: d.title, face: c.t, card: c.c, splash: c.a, at: c.f, mark: `images/wiki/mark-${c.e}.webp`, tint: elColor(c.e), tags: [`<span class="el"><img src="${icon(c.e)}" alt="">${cap(c.e)}</span>`, typeTag(c.w), `<span>${stars(c.r)}</span>`, ...(d.region ? [`<span>${esc(d.region)}</span>`] : []), ...betaTag(c)],
      facts: runs.length ? [["Sims", int(runs.length)], ["Peak DPS", int(runs[0].dps.mean)]] : [] })
      + `<div class="w-tabs"><nav aria-label="${esc(c.n)}">${TABS.map(([k, l]) => `<a class="w-tab" href="/wiki/characters/${c.k}${k ? `/${k}` : ""}${q}"${k === now ? ' aria-current="page"' : ""}>${esc(l)}</a>`).join("")}</nav><span class="w-tools">${role && !now ? `<div class="seg" role="group" aria-label="Role">${Object.entries(ROLE).map(([k, l]) => `<button type="button" data-as="${k}" aria-pressed="${k === role}">${l}</button>`).join("")}</div>` : ""}${versions(c)}${shareCard}</span></div><div class="w-pane">${panes[now]()}</div>`,
    wire() {
      if (now === "stats") stats.wire();
      const all = $(".w-all"), team = $("#cons-team");
      if (team) team.onchange = () => { $("#cons-gain").innerHTML = consBody(T, cons[team.value]); };
      if (all) all.onclick = () => { const open = all.getAttribute("aria-expanded") === "false", box = $("#picks"); all.setAttribute("aria-expanded", open); all.textContent = open ? "show less" : `show all ${weapons.length}`; box.classList.toggle("open", open); box.innerHTML = weaponRows(open ? weapons : picks); };
      const unit = $("#unit");
      if (unit) {
        const base = runs[0], mine = turn;
        Promise.all([prefetch(base.file), loadCharts(), document.fonts.load("600 11px Inter"), document.fonts.load('500 11px "JetBrains Mono"')]).then(([result]) => { if (mine !== turn) return; unit.classList.remove("loading"); charts = drawUnit(unit, result, base.members.findIndex(is), base.members, T.name, T.known); })
          .catch((err) => { console.error(err); unit.remove(); });
      }
      if (now !== "talents") return;
      at.talent = Math.min(at.talent ?? 0, d.talents.length - 1);
      const lv = $("#tl");
      const show = () => {
        const t = d.talents[at.talent], n = Math.min(at.tl ?? 10, t.lv), v = (x, i) => esc(Array.isArray(x) ? x[i] : x);
        lv.innerHTML = Array.from({ length: t.lv }, (_, i) => `<option${i + 1 === n ? " selected" : ""}>${i + 1}</option>`).join("");
        lv.parentElement.hidden = t.lv < 2;
        for (const b of $$("[data-t]")) b.setAttribute("aria-pressed", Number(b.dataset.t) === at.talent);
        const grows = t.r.filter(([, x]) => Array.isArray(x));
        $("#talent").innerHTML = `<h4>${esc(t.n)}</h4>${text(t.d)}${t.r.length ? table(["Attribute", t.lv > 1 ? `Lv. ${n}` : ""], t.r.map(([l, x]) => [esc(l), v(x, n - 1)]), "nums") : ""}${
          grows.length ? more("All levels", table(["Attribute", ...Array.from({ length: t.lv }, (_, i) => `<span${i + 1 === n ? ' class="now"' : ""}>Lv. ${i + 1}</span>`)], grows.map(([l, x]) => [esc(l), ...x.map((y, i) => (i + 1 === n ? `<span class="now">${esc(y)}</span>` : esc(y)))]), "nums levels")) : ""}`;
      };
      for (const b of $$("[data-t]")) b.onclick = () => { at.talent = Number(b.dataset.t); show(); };
      lv.onchange = () => { at.tl = Number(lv.value); show(); };
      show();
    },
  };
}

const tools = (e) => `<span class="w-tools">${versions(e)}${copyLink}</span>`;
async function weapon(w) {
  const d = await entry("w", w), stats = levelBox("wlv", d.stats, "90/90", ["Base ATK", d.sub]), top = d.stats.at(-1);
  at.ref = Math.min(at.ref ?? 0, Math.max(0, d.texts.length - 1));
  const passive = () => `${d.passive ? `<h4>${esc(d.passive)}</h4>` : ""}${text(d.texts[at.ref])}`;
  return {
    title: w.n, tools: tools(w),
    html: hero({ name: w.n, face: w.i, item: true, tint: RARE[w.r], tags: [typeTag(w.w), `<span>${stars(w.r)}</span>`, ...betaTag(w)], facts: [["Base ATK", int(top[1])], ...(d.sub ? [[d.sub, top[2]]] : [])] })
      + (d.desc ? box("", text(d.desc)) : "")
      + (d.texts.length ? box("Refinement", `${d.texts.length > 1 ? `<div class="w-top line"><div class="w-subs" role="group" aria-label="Refinement">${d.texts.map((_, i) => `<button type="button" data-r="${i}" aria-pressed="${i === at.ref}">R${i + 1}</button>`).join("")}</div></div>` : ""}<div id="ref-out">${passive()}</div>`) : "") + stats.html,
    wire() {
      stats.wire();
      for (const b of $$("[data-r]")) b.onclick = () => { at.ref = Number(b.dataset.r); for (const x of $$("[data-r]")) x.setAttribute("aria-pressed", x === b); $("#ref-out").innerHTML = passive(); };
    },
  };
}
async function artifact(s) {
  const d = await entry("s", s);
  return {
    title: s.n, tools: tools(s),
    html: hero({ name: s.n, face: s.i, item: true, tint: RARE[s.r], tags: [`<span>${stars(s.r)}</span>`, ...betaTag(s)] })
      + `<div class="w-bonus">${d.fx.map(([n, t]) => box(`${n}-Piece Bonus`, text(t))).join("")}</div>`
      + box("Pieces", `<div class="w-parts">${d.parts.map(([slot, n, i]) => `<div class="w-part">${img(i)}<div><span>${slot}</span><b>${esc(n)}</b></div></div>`).join("")}</div>`),
  };
}
const RES = ["Pyro", "Hydro", "Dendro", "Electro", "Anemo", "Cryo", "Geo", "Physical"];
async function enemy(e) {
  const [d, curves] = await Promise.all([load(`e/${e.k}.json`, e.h), load("curves.json", INDEX.curves)]);
  at.foe ??= 100;
  const show = () => strip(["HP", "ATK", "DEF"].map((n, i) => [n, int(d.base[i] * (curves[d.curve[i]]?.[at.foe - 1] ?? 1))]));
  const seen = d.seen.map(([mode, id, lv, hp]) => [mode, INDEX.endgame[mode].find((s) => s.id === id), lv, hp]).filter(([, s]) => s);
  return {
    title: e.n, tools: tools(e),
    html: hero({ name: e.n, face: e.i, item: true, tint: "var(--text-dim)", tags: [`<span>${TYPES[e.c]}</span>`, ...betaTag(e)] })
      + box("Base Stats", `<div id="foe-out">${show()}</div>`, select("foe", "Level", Array.from({ length: 120 }, (_, i) => [i + 1, i + 1]), at.foe))
      + box("Resistances", d.res.length > 1 ? table(["", ...RES], d.res.map((r, i) => [i ? `Form ${i + 1}` : "Form 1", ...r.map((v) => `${v}%`)]), "nums") : strip(RES.map((n, i) => [n, `${d.res[0][i]}%`])))
      + (seen.length ? box("Endgame", table(["Mode", "Season", "Lv.", "HP"], seen.map(([mode, s, lv, hp]) => [MODES[mode].short, `<a href="/endgame/${mode}/${s.id}">${esc(seasonName(s))}</a>`, lv, hp ? int(hp) : "–"]), "nums two")) : ""),
    wire() { $("#foe").onchange = (ev) => { at.foe = Number(ev.target.value); $("#foe-out").innerHTML = show(); }; },
  };
}

// ---------- endgame ----------
// Season dates are server time. The countdown uses the server nearest the visitor's own clock.
const hours = -new Date().getTimezoneOffset() / 60;
const SERVER = hours <= -2 ? ["America", "-05:00"] : hours < 5 ? ["Europe", "+01:00"] : ["Asia", "+08:00"];
const time = (s) => Date.parse(`${s.replace(" ", "T")}${SERVER[1]}`);
const day = (s) => new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const seasonName = (s) => [s.n, s.start && day(s.start), s.b && `Beta ${INDEX.beta}`].filter(Boolean).join(" · ");
const resist = (m) => { // as on endgame.moe: what it takes more and less damage from
  if (!m.res) return "";
  const part = (name, list) => (list.length ? `<p class="g-res"><small>${name}</small>${list.map(([e, v]) => `<span title="${cap(e)} RES ${v}%">${e === "physical" ? "Phys" : `<img src="${icon(e)}" alt="${cap(e)}">`}${v >= 900 ? "immune" : `${v}%`}</span>`).join("")}</p>` : "");
  return part("Weak", m.res.filter(([, v]) => v < 10)) + (part("Resist", m.res.filter(([, v]) => v > 10)) || '<p class="g-res"><small>Resist</small>None</p>');
};
const foe = (m, lv) => { const inner = `${img(m.i) || '<span class="g-nopic"></span>'}<div><h4>${esc(m.n)}</h4><p>${m.hp ? `<b>${int(m.hp)}</b> HP` : `Lv. ${lv}`}</p>${m.def ? `<p>${int(m.def)} DEF</p>` : ""}${resist(m)}</div>`; return m.k ? `<a class="g-foe" href="/wiki/enemies/${m.k}">${inner}</a>` : `<div class="g-foe">${inner}</div>`; };
const buffs = (list) => { const rows = list.filter(([, t]) => t); return rows.length ? `<div class="g-buffs">${rows.map(([k, t]) => `<p class="w-text">${k ? `<strong>${k}</strong>` : ""}${rich(t)}</p>`).join("")}</div>` : ""; };
const boss = (m, note, body) => `<section class="w-box g-boss">${img(m.i)}<div class="g-who"><h4>${m.k ? `<a href="/wiki/enemies/${m.k}">${esc(m.n)}</a>` : esc(m.n)}</h4><p>${note}${m.hp ? ` · ${int(m.hp)} HP` : ""}${m.def ? ` · ${int(m.def)} DEF` : ""}</p>${resist(m)}${m.rec ? `<p class="g-res"><small>Recommended</small>${m.rec.map((e) => `<span><img src="${icon(e)}" alt="">${cap(e)}</span>`).join("")}</p>` : ""}</div><div class="g-what">${body}</div></section>`;
const people = (title, list) => (list.length ? box(title, `<div class="w-chips">${list.map((k) => (by.characters[k] ? charLink(by.characters[k]) : '<span class="w-link">&nbsp;Not known yet</span>')).join("")}</div>`) : "");
const MODES = {
  abyss: { name: "Spiral Abyss", short: "Abyss", parts: (d) => d.floors.map((f) => [String(f.f), `Floor ${f.f}`]), part: (d, p) => {
    const f = d.floors.find((x) => String(x.f) === p);
    return buffs([["Blessing of the Abyssal Moon", d.text], ...f.buffs.map((b) => ["Ley Line Disorder", b]), ["First half", f.halves[0]], ["Second half", f.halves[1]]])
      + f.rooms.map((r, i) => `<section class="g-room"><header><h3>Chamber ${i + 1}</h3><span>Lv. ${r.lv}</span><span>${r.goal === "time" ? "Time left" : "Monolith HP"} ${r.stars.map((x, n) => `<i>${"★".repeat(n + 1)}</i> ${x}${r.goal === "time" ? "s" : "%"}`).join(" ")}</span></header>
        <div class="g-halves">${[["First half", r.a], ["Second half", r.b]].filter(([, l]) => l.length).map(([n, l]) => `<div class="g-half"><small>${n}</small><div class="g-foes">${l.map((m) => foe(m, r.lv)).join("")}</div></div>`).join("")}</div></section>`).join("");
  } },
  theater: { name: "Imaginarium Theater", short: "Theater", parts: (d) => d.modes.map((m) => [m.n.toLowerCase(), m.n]), part: (d, p) => {
    const m = d.modes.find((x) => x.n.toLowerCase() === p);
    const acts = [...m.rooms.filter((r) => r.m.length).map((r) => [`Act ${r.n}`, r]), ...m.arcana.map((r, i) => [`Arcana Challenge ${["I", "II", "III"][i]}`, r])];
    return `<div class="w-cols three">${box("Elements", `<div class="w-chips">${d.el.map((e) => `<span class="w-link" style="--tint:${elColor(e)}"><img src="${icon(e)}" alt="">${cap(e)}</span>`).join("")}</div>`)}${people("Opening characters", d.open)}${people("Special guest stars", d.guest)}</div>`
      + acts.map(([n, r]) => r.m.length > 1 ? `<section class="g-room"><header><h3>${n}</h3><span>Lv. ${r.lv}</span></header>${text(r.d)}<div class="g-foes">${r.m.map((x) => foe(x, r.lv)).join("")}</div></section>` : boss(r.m[0] ?? { n: r.t }, `${n} · Lv. ${r.lv}`, text(r.d))).join("");
  } },
  stygian: { name: "Stygian Onslaught", short: "Stygian", parts: (d) => d.modes.map((m) => [m.n.toLowerCase(), m.n]), part: (d, p) => {
    const m = d.modes.find((x) => x.n.toLowerCase() === p);
    return m.bosses.map((b) => boss(b, `Lv. ${m.lv}`, b.fx.map(([n, t]) => `<p class="w-text"><strong>${esc(n)}</strong>${rich(t)}</p>`).join(""))).join("");
  } },
};
let clock = 0;
async function endgame(mode, id, part) {
  mode = MODES[mode] ? mode : "abyss";
  const M = MODES[mode], list = INDEX.endgame[mode], now = Date.now();
  const s = list.find((x) => x.id === id) ?? list.find((x) => x.start && time(x.start) <= now && now < time(x.end)) ?? list.findLast((x) => x.start && time(x.start) <= now) ?? list[0];
  const d = await load(`g/${mode}-${s.id}.json`, s.h), parts = M.parts(d), p = parts.some(([k]) => k === part) ? part : parts[0][0];
  const i = list.indexOf(s), step = (x, cls, label) => `<a class="g-step ${cls}" aria-label="${label}"${x ? ` href="/endgame/${mode}/${x.id}"` : ' aria-disabled="true"'}>${CHEV}</a>`;
  return {
    title: `${M.name} · ${seasonName(s)}`,
    html: `<div class="g-head"><h2>${M.name}</h2>${s.start ? `<aside class="g-clock"><span></span><div class="g-digits">${["Days", "Hours", "Minutes", "Seconds"].map((u) => `<div><b>00</b><small>${u}</small></div>`).join("")}</div><p>${day(s.start)} – ${day(s.end)} · ${SERVER[0]} server</p></aside>` : ""}</div>
      <div class="w-head"><nav class="w-cats" aria-label="Endgame mode">${Object.entries(MODES).map(([k, x]) => `<a class="w-cat" href="/endgame/${k}"${k === mode ? ' aria-current="page"' : ""}>${x.name}</a>`).join("")}</nav></div>
      <div class="g-bar"><div><small>Season</small><strong>${esc(seasonName(s))}</strong></div><div class="g-pick"><select id="season" aria-label="Season">${[...list].reverse().map((x) => `<option value="${x.id}"${x === s ? " selected" : ""}>${esc(seasonName(x))}</option>`).join("")}</select>${step(list[i - 1], "back", "Previous season")}${step(list[i + 1], "", "Next season")}${copyLink}</div></div>
      <div class="w-tabs"><nav aria-label="${M.name}">${parts.map(([k, l]) => `<a class="w-tab" href="/endgame/${mode}/${s.id}/${k}"${k === p ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav></div>
      <div class="w-pane">${M.part(d, p)}</div>`,
    wire() {
      $("#season").onchange = (e) => go(`/endgame/${mode}/${e.target.value}`);
      if (!s.start) return;
      const tick = () => {
        const t = Date.now(), before = t < time(s.start), left = Math.max(0, Math.floor(((before ? time(s.start) : time(s.end)) - t) / 1000));
        $(".g-clock > span").textContent = before ? "Starts in" : left ? "Ends in" : "Ended";
        const v = [Math.floor(left / 86400), Math.floor((left % 86400) / 3600), Math.floor((left % 3600) / 60), left % 60];
        $$(".g-digits b").forEach((b, n) => { b.textContent = String(v[n]).padStart(2, "0"); });
      };
      tick(); clock = setInterval(tick, 1000);
    },
  };
}

// ---------- addresses ----------
const PAGES = { characters: character, weapons: weapon, artifacts: artifact, enemies: enemy };
const spots = new Map(); // address -> scroll position, for going back to a list
let turn = 0, here = "", card = null; // card: what the open character page puts on its share card
async function route() {
  const me = ++turn, [area, a, b, c] = location.pathname.split("/").filter(Boolean);
  const isGame = area === "endgame", section = PAGES[a] ? a : "characters", place = isGame ? `endgame/${a}/${b}` : `${section}/${b ?? ""}`;
  if (here) spots.set(here, scrollY);
  setPage(isGame ? "endgame" : "wiki", isGame ? "Endgame" : "Wiki");
  let page;
  try {
    INDEX ??= await load("index.json");
    if (!by.characters) for (const [k, list] of [["characters", INDEX.chars], ["weapons", INDEX.weapons], ["artifacts", INDEX.sets], ["enemies", INDEX.enemies]]) by[k] = Object.fromEntries(list.map((e) => [e.k, e]));
    const at = readAddress(INDEX, location.pathname);
    const canon = document.querySelector('link[rel="canonical"]'); if (canon) canon.href = at.found ? `https://gi.analytics.moe${at.path}` : "";
    if (!at.found) page = { title: "Not found", html: `<p class="w-empty">Nothing here.<a class="btn" href="${isGame ? "/endgame" : `/wiki/${section}`}">${isGame ? "endgame" : `all ${section}`}</a></p>` };
    else if (isGame) page = await endgame(a, b, c);
    else if (b) {
      const e = by[section][b];
      page = await PAGES[section](e, c);
      page.html = `<div class="w-head">${cats(section)}${page.tools ?? ""}</div>${page.html}`;
    }
  } catch (err) {
    console.error(err);
    page = { title: "Wiki", html: '<p class="w-empty">This page didn’t load.<button type="button" class="btn" data-retry>try again</button></p>' };
  }
  if (me !== turn) return; // a newer click won
  const address = location.pathname + location.search;
  // Another page or tab slides in; the same page redrawn (theme, version, role) doesn't.
  if (!here || still() || !document.startViewTransition || address.split("?")[0] === here.split("?")[0]) return put(page, section, place, address);
  const move = document.startViewTransition(() => { if (me === turn) put(page, section, place, address); });
  move.ready.catch(() => {}); // skipped by a newer click, or the tab is in the background
}
function put(page, section, place, address) {
  clearInterval(clock);
  charts.forEach((x) => x.destroy()); charts = [];
  card = page?.card ?? null;
  if (page) {
    view.innerHTML = page.html;
    page.wire?.();
    for (const n of $$("nav:has(> [aria-current])")) { const a = $("[aria-current]", n); n.scrollLeft = a.offsetLeft - n.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; } // narrow screens: keep the chosen tab in sight
    document.title = `${page.title} — GI Analytics`;
  } else { hub(section); document.title = `${HUBS[section].noun} — GI Analytics`; }
  if (place !== route.place) scrollTo(0, page ? 0 : spots.get(address) ?? 0);
  route.place = place; here = address;
}
const go = (href) => { if (new URL(href, location.origin).href !== location.href) history.pushState(null, "", href); route(); };
new MutationObserver(() => charts.length && route()).observe(document.documentElement, { attributeFilter: ["data-theme"] }); // chart colours follow the theme
history.scrollRestoration = "manual";
addEventListener("popstate", route);
document.addEventListener("click", (e) => {
  const t = e.target;
  if (t.closest("[data-share]")) return copy(location.href, t.closest("[data-share]"));
  if (t.closest("[data-card]") && card) return openShare(location.href, $(".w-meta h2").textContent, card());
  if (t.closest("[data-retry]")) return route();
  const version = t.closest("[data-beta]");
  if (version) { history.replaceState(null, "", location.pathname + query({ beta: version.dataset.beta ? "" : null })); return route(); }
  const as = t.closest("[data-as]");
  if (as) { history.replaceState(null, "", location.pathname + query({ as: as.dataset.as })); return route(); }
  const sw = t.closest("[data-splash]");
  if (sw) { splashOn = !splashOn; sw.setAttribute("aria-checked", splashOn); try { localStorage.setItem("wiki-splash", splashOn ? "on" : "off"); } catch { /* not remembered */ } return; }
  const a = t.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  const u = new URL(a.href);
  if (u.origin !== location.origin || !/^\/(wiki|endgame)(\/|$)/.test(u.pathname)) return;
  e.preventDefault();
  menu(false);
  go(u.pathname + u.search);
});
route();

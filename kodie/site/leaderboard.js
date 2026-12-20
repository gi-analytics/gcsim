// Team leaderboard: reads results/summary.json, catalog.json and names.json from kodie/tools/precompute.mjs.
// Filters live in the URL query, so "share view" is just the current address.
import { loadData, iconUrl } from "./config.js";
import { panelHtml, draw, prefetch } from "./breakdown.js";
import { PRESETS, DEFAULT_PRESET, passes, onePerTeam, readPreset, tipHtml, rulesLink, TIPS } from "./presets.js";
const tcHref = (file) => `tc.html?result=${encodeURIComponent(file)}`;
const IMG = iconUrl;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const int = (x) => Math.round(x).toLocaleString("en-US");
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

let TEAMS = [], CAT = { chars: {}, weapons: {}, sets: {} }, NAMES = {};
const name = (kind, key) => NAMES[kind]?.[key] ?? cap(key);
const charName = (k) => name("character_names", k);

// ---------- state <-> URL ----------
const DEFAULTS = { sort: "dps", beta: "include", preset: DEFAULT_PRESET, r5: false, inc: [], match: "all", exc: [], q: "" };
let S = { ...DEFAULTS };

function readURL() {
  const p = new URLSearchParams(location.search);
  const list = (k) => (p.get(k) ? p.get(k).split(",").filter((x) => CAT.chars[x]) : []);
  const num = (k, lo, hi, d) => { const n = Number(p.get(k)); return p.has(k) && n >= lo && n <= hi ? n : d; };
  S = {
    sort: p.get("sort") === "new" ? "new" : "dps",
    beta: ["only", "none"].includes(p.get("beta")) ? p.get("beta") : "include",
    ...readPreset(p),
    inc: list("inc"), match: p.get("match") === "any" ? "any" : "all", exc: list("exc"), q: p.get("q") ?? "",
  };
}
function writeURL() {
  const p = new URLSearchParams();
  if (S.sort !== "dps") p.set("sort", S.sort);
  if (S.beta !== "include") p.set("beta", S.beta);
  if (S.preset !== DEFAULT_PRESET) p.set("preset", S.preset);
  if (S.r5) p.set("r5", "1");
  if (S.inc.length) p.set("inc", S.inc.join(","));
  if (S.inc.length && S.match === "any") p.set("match", "any");
  if (S.exc.length) p.set("exc", S.exc.join(","));
  if (S.q.trim()) p.set("q", S.q.trim());
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}
const activeCount = () => [S.beta !== "include", S.preset !== DEFAULT_PRESET, S.r5, S.inc.length > 0,
  S.exc.length > 0].filter(Boolean).length;

// ---------- search: "wrio c6", "yae OR fischl", "-bennett" ----------
// Space-separated terms must all match; OR splits alternatives; "-term" excludes; "c0".."c6" right after a
// name narrows that name to members at that constellation.
function parseQuery(q) {
  return q.split(/\s+OR\s+/).map((alt) => {
    const terms = [];
    for (const raw of alt.trim().split(/\s+/).filter(Boolean)) {
      const t = raw.toLowerCase();
      const c = t.match(/^c([0-6])$/);
      if (c && terms.length && !terms.at(-1).cons) { terms.at(-1).cons = Number(c[1]); continue; }
      terms.push({ neg: t.startsWith("-") && t.length > 1, text: fold(t.replace(/^-/, "")) });
    }
    return terms.filter((t) => t.text);
  }).filter((alt) => alt.length);
}
const memberHit = (m, term) => (fold(charName(m.key)).includes(term.text) || m.key.includes(term.text))
  && (term.cons == null || m.cons === term.cons);
function searchHit(team, alts) {
  if (!alts.length) return true;
  return alts.some((terms) => terms.every((t) => team.members.some((m) => memberHit(m, t)) !== t.neg));
}

// ---------- filtering ----------
const five = (m) => CAT.chars[m.key]?.rarity === 5;
const fiveW = (m) => CAT.weapons[m.weapon.key]?.rarity === 5;
function visible() {
  const alts = parseQuery(S.q);
  const out = TEAMS.filter((t) => {
    if (S.beta === "only" && t.version !== "beta") return false;
    if (S.beta === "none" && t.version === "beta") return false;
    if (!passes(t, S.preset, S.r5)) return false;
    const keys = t.members.map((m) => m.key);
    if (S.inc.length && !(S.match === "all" ? S.inc.every((k) => keys.includes(k)) : S.inc.some((k) => keys.includes(k)))) return false;
    if (S.exc.some((k) => keys.includes(k))) return false;
    return searchHit(t, alts);
  });
  return onePerTeam(out).sort((a, b) => (S.sort === "new" ? b.date.localeCompare(a.date) : 0) || b.dps.mean - a.dps.mean);
}

// ---------- rendering ----------
const img = (icon, cls, alt) => (IMG(icon)
  ? `<img class="${cls}" src="${IMG(icon)}" alt="${esc(alt)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} noimg',textContent:'${esc(alt).slice(0, 1)}'}))">`
  : `<span class="${cls} noimg">${esc(alt).slice(0, 1)}</span>`);

function member(m) {
  const c = CAT.chars[m.key] ?? {};
  const w = CAT.weapons[m.weapon.key] ?? {};
  const el = c.element ?? m.element;
  const t = m.talents ?? {};
  const sets = Object.entries(m.sets);
  const setText = sets.map(([k, n]) => `${esc(name("artifact_names", k))} (${n})`).join(" / ") || "No set";
  return `<article class="member" data-el="${esc(el)}" style="--el:var(--el-${esc(el)})">
    <div class="mhead">
      <div class="mtext">
        <div class="mname"><span class="cons r${c.rarity ?? 4}">C${m.cons}</span> ${esc(charName(m.key))}</div>
        <div class="msub">${cap(el)} • ${cap(c.weapon ?? "")}${t.attack === 10 && t.skill === 10 && t.burst === 10 ? "" : ` • ${t.attack ?? "–"}/${t.skill ?? "–"}/${t.burst ?? "–"}`}</div>
        <div class="mshare">${pct(m.share)} DMG (${int(m.dps)} DPS)</div>
      </div>
      ${img(c.icon, "portrait", charName(m.key))}
    </div>
    <div class="gear">
      ${img(w.icon, "wicon", name("weapon_names", m.weapon.key))}
      <div class="gtext"><div class="wname" title="${esc(name("weapon_names", m.weapon.key))} R${m.weapon.refine}">${esc(name("weapon_names", m.weapon.key))} R${m.weapon.refine}</div>
        <div class="sets" title="${setText}">${setText}</div></div>
      <div class="seticons">${sets.map(([k]) => img(CAT.sets[k]?.icon, "sicon", name("artifact_names", k))).join("")}</div>
    </div>
    ${statBox(m)}
  </article>`;
}

// Main stats (sands / goblet / circlet) and substat roll counts, as on the ZZZ cards: only substats above the
// 2-roll baseline every stat gets, in a fixed order so cards compare at a glance.
const STAT = { "hp%": "HP%", "atk%": "ATK%", "def%": "DEF%", em: "EM", er: "ER", cr: "CR", cd: "CD", heal: "Heal",
  hp: "Flat HP", atk: "Flat ATK", def: "Flat DEF", "phys%": "Phys DMG" };
const SUB_ORDER = ["cr", "cd", "atk%", "hp%", "def%", "em", "er", "atk", "hp", "def"];
const statLabel = (k) => STAT[k] ?? (k.endsWith("%") ? `${cap(k.slice(0, -1))} DMG` : k.toUpperCase());
function statBox(m) {
  if (!m.mains && !m.subs) return "";
  const subs = Object.entries(m.subs ?? {}).filter(([, n]) => n > 2)
    .sort(([a], [b]) => (SUB_ORDER.indexOf(a) >>> 0) - (SUB_ORDER.indexOf(b) >>> 0))
    .map(([k, n]) => `${n} ${esc(statLabel(k))}`).join(" / ");
  return `<div class="stats">${m.mains ? `<div><span>Mainstats:</span> ${m.mains.map((k) => esc(statLabel(k))).join(" / ")}</div>` : ""}${
    subs ? `<div><span>Substats:</span> ${subs}</div>` : ""}</div>`;
}

// Gap between gcsim and the KodieCalcs engine on the same build and actions (shown in details; publishing follows t.held).
// Gap between our DPS and the first outside calc for the same team. Validation only; beyond REF_LIMIT it is flagged.
const REF_LIMIT = 0.15;
const refGap = (t) => (t.refDps ? t.dps.mean / t.refDps - 1 : null);
// Escaped text with each URL shown as a link labelled by its host.
const linkify = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${new URL(u.replace(/&amp;/g, "&")).hostname}</a>`);
const link = (u) => (/^https?:\/\//.test(u ?? "") ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname)}</a>` : esc(u ?? ""));

// Demo only: the "Held" badge stays hidden; set to true to show it again.
const SHOW_HELD = false;
const COST_HELP = "Pulls: each limited 5★ character counts 1 + constellations; each limited 5★ weapon counts its refinement, a standard-banner 5★ weapon half. 4★s, the Traveler, standard-banner 5★ characters, craftable, event and battle-pass weapons count 0.";

function team(t, open) {
  const chips = [
    t.version === "beta" ? `<span class="chip beta">Beta</span>` : "",
    t.warn ? `<span class="chip warn">Known engine issue</span>` : "",
    SHOW_HELD && t.held?.length ? `<span class="chip warn" title="${esc(t.held.join(" · "))}">Held: not publishable yet</span>` : "",
    refGap(t) != null && Math.abs(refGap(t)) > REF_LIMIT ? `<span class="chip warn">${refGap(t) > 0 ? "+" : ""}${pct(refGap(t), 0)} vs outside calc</span>` : "",
  ].join("");
  return `<section class="team${open ? " open" : ""}" id="${esc(t.id)}" aria-label="${esc(t.title)}">
    ${chips ? `<div class="thead">${chips}</div>` : ""}
    <div class="members">${t.members.map(member).join("")}</div>
    <div class="tfoot">
      <div class="actions">
        <button class="btn" data-share="${esc(t.id)}">share</button>
        <a class="btn" href="${tcHref(t.file)}">team calc</a>
        <a class="btn" href="${tcHref(t.file)}#config">config</a>
      </div>
      <div class="brand mono">gi.analytics.moe</div>
      <button class="score" data-toggle="${esc(t.id)}" aria-expanded="${open}">
        <span class="mono muted">cost: <b class="costv">${t.cost}</b> <span class="help" title="${esc(COST_HELP)}">?</span></span>
        <span class="dps mono">${int(t.dps.mean)} <small>DPS</small></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
    </div>
    ${open ? `<div class="bd-wrap">${panelHtml(t.id, t.members.map((m) => ({ ...m, label: charName(m.key) })))}<a class="btn" href="${tcHref(t.file)}">open full team calc →</a></div>` : ""}
  </section>`;
}

const opened = new Set();
function renderList() {
  const list = visible();
  const latest = TEAMS.map((t) => t.date).sort().at(-1) ?? "–";
  document.getElementById("count").innerHTML = `<b>${list.length}</b> simulation${list.length === 1 ? "" : "s"}`;
  document.getElementById("fstatus").textContent = `Seed data · Draft rotations · updated ${latest}`;
  document.getElementById("qcount").innerHTML = `<b class="cyan">${list.length}</b> runs`;
  document.getElementById("teams").innerHTML = list.length
    ? list.map((t) => team(t, opened.has(t.id))).join("")
    : `<p class="empty muted">No team matches these filters.</p>`;
  writeURL();
  mountOpen(list);
}

// Draw the charts of the one expanded card; the result JSON loads on expand (and on hover over the chevron).
let liveCharts = [];
async function mountOpen(list) {
  liveCharts.forEach((c) => c.destroy());
  liveCharts = [];
  const t = list.find((x) => opened.has(x.id));
  const root = t && document.querySelector(`[data-bd="${CSS.escape(t.id)}"]`);
  if (!root) return;
  try {
    const result = await prefetch(t.file);
    if (!root.isConnected) return;
    liveCharts = draw(root, result, t.members, charName, new Set(Object.keys(CAT.chars)));
  } catch (e) {
    root.innerHTML = `<p class="warntext">Could not load the breakdown (${esc(e)}).</p>`;
  }
}

// ---------- filter panel ----------
function seg(key, options) {
  return `<div class="seg" role="group">${options.map(([v, label]) =>
    `<button data-seg="${key}" data-v="${v}" aria-pressed="${S[key] === v}">${label}</button>`).join("")}</div>`;
}
function charOptions(placeholder) {
  const keys = Object.keys(CAT.chars).sort((a, b) => charName(a).localeCompare(charName(b)));
  return `<option value="">${placeholder}</option>` + keys.map((k) => `<option value="${k}">${esc(charName(k))}</option>`).join("");
}
const BETA_LABEL = "Beta"; // becomes "Kits" once the kit filter replaces the beta filter
const CHEV = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
const ICON_SHARE = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>`;
const ICON_RESET = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>`;
function pillSelect(label, key, options, title = "") {
  return `<label class="pill"${title ? ` title="${esc(title)}"` : ""}><span>${label}</span>
    <select data-sel="${key}" aria-label="${label}">${options.map(([v, l]) =>
      `<option value="${v}"${S[key] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${CHEV}</label>`;
}
function filters() {
  const chips = (key) => S[key].map((k) => `<button class="pick" data-drop="${key}" data-v="${k}" aria-label="Remove ${esc(charName(k))}">${esc(charName(k))} <span aria-hidden="true">×</span></button>`).join("");
  const presetTip = (TIPS[S.preset] ?? []).join(" ");
  return `
    <div class="frow2">
      <div class="fgrp">
        ${pillSelect(BETA_LABEL, "beta", [["include", "Include"], ["only", "Only"], ["none", "None"]])}
        ${pillSelect("Cost", "preset", PRESETS.map((p) => [p.id, p.label]), presetTip)}${rulesLink}
        <button class="pill" data-r5 role="switch" aria-checked="${S.r5}" aria-pressed="${S.r5}" title="${esc(TIPS.r5.join(" "))}">R5 4★ weapons<span class="sw"></span></button>
      </div>
      <div class="fgrp">
        <span class="seg2" role="group" aria-label="Sort">${[["dps", "DPS"], ["new", "Newest"]].map(([v, l]) =>
          `<button data-seg="sort" data-v="${v}" aria-pressed="${S.sort === v}">${l}</button>`).join("")}</span>
        <button class="pill" id="shareview">${ICON_SHARE}<span class="lbl">Share view</span></button>
        <button class="pill" id="clear">${ICON_RESET}<span class="lbl">Clear all</span></button>
      </div>
    </div>
    <div class="frow2">
      <div class="fgrp chars">
        <span class="flab">Characters</span>
        <span class="cg"><span class="flab sm">Include</span>
        <label class="sel"><span class="chips">${chips("inc")}</span><select data-add="inc" aria-label="Include character">${charOptions("Select character…")}</select>${CHEV}</label></span>
        <label class="sel match"><select data-match aria-label="Match"><option value="all"${S.match === "all" ? " selected" : ""}>Match all</option>
          <option value="any"${S.match === "any" ? " selected" : ""}>Match any</option></select>${CHEV}</label>
        <span class="cg"><span class="flab sm">Exclude</span>
        <label class="sel"><span class="chips">${chips("exc")}</span><select data-add="exc" aria-label="Exclude character">${charOptions("Select character…")}</select>${CHEV}</label></span>
      </div>
    </div>`;
}
function renderFilters() {
  document.getElementById("filterbody").innerHTML = filters();
}

function wire() {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.r5 !== undefined) { S.r5 = !S.r5; renderFilters(); renderList(); }
    else if (b.dataset.seg) { S[b.dataset.seg] = b.dataset.v; renderFilters(); renderList(); }
    else if (b.dataset.drop) { S[b.dataset.drop] = S[b.dataset.drop].filter((k) => k !== b.dataset.v); renderFilters(); renderList(); }
    else if (b.dataset.toggle) {
      const id = b.dataset.toggle;
      const wasOpen = opened.has(id);
      opened.clear();
      if (!wasOpen) opened.add(id);
      renderList();
    } else if (b.dataset.share) {
      await copy(`${location.origin}${location.pathname}#${b.dataset.share}`, b);
    } else if (b.id === "shareview") {
      await copy(location.href, b);
    } else if (b.id === "clear") {
      S = { ...DEFAULTS };
      document.getElementById("q").value = "";
      renderFilters(); renderList();
    }
  });
  document.addEventListener("mouseover", (e) => {
    const b = e.target.closest?.("[data-toggle]");
    const t = b && TEAMS.find((x) => x.id === b.dataset.toggle);
    if (t) prefetch(t.file).catch(() => {});
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.add && el.value) {
      const other = el.dataset.add === "inc" ? "exc" : "inc";
      S[other] = S[other].filter((k) => k !== el.value);
      if (!S[el.dataset.add].includes(el.value)) S[el.dataset.add].push(el.value);
      renderFilters(); renderList();
    } else if (el.dataset.match !== undefined) { S.match = el.value; renderList(); }
    else if (el.dataset.sel) { S[el.dataset.sel] = el.value; renderFilters(); renderList(); document.querySelector(`[data-sel="${el.dataset.sel}"]`)?.focus(); }
  });
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "q") { S.q = el.value; renderList(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "SELECT") {
      e.preventDefault();
      document.getElementById("q").focus();
    }
  });
}

async function copy(text, button) {
  const el = button.querySelector(".lbl") ?? button;
  const was = el.textContent;
  try { await navigator.clipboard.writeText(text); el.textContent = "copied"; }
  catch { el.textContent = "copy failed"; }
  setTimeout(() => (el.textContent = was), 1200);
}

export async function start() {
  const load = (f, empty) => loadData(f, empty);
  [TEAMS, CAT, NAMES] = await Promise.all([load("summary.json", []), load("catalog.json", CAT), load("names.json", {})]);
  readURL();
  document.getElementById("q").value = S.q;
  if (location.hash) opened.add(decodeURIComponent(location.hash.slice(1)));
  renderFilters();
  renderList();
  wire();
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}

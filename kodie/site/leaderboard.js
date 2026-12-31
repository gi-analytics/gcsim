// Team leaderboard: reads results/summary.json, catalog.json and names.json from kodie/tools/precompute.mjs.
// Filters live in the URL query, so "share view" is just the current address.
import { LOAD_FAILED, loadData, loadTeams } from "./config.js";
import { actionLabel, cardMaker, cleanConfig, copy, esc, int } from "./cards.js";
import { panelHtml, draw, prefetch } from "./breakdown.js";
import { foldAway, refresh, rise, unfold } from "./motion.js";
import { onePerTeam, teamKey } from "./presets.js";
import { FILTER_DEFAULTS, readFilters, writeFilters, passesFilters, filterHtml, wireFilters } from "./filters.js";

const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

let TEAMS = [], CAT = { chars: {}, weapons: {}, sets: {} }, NAMES = {};
let CARDS = cardMaker(CAT, NAMES);
const charName = (k) => CARDS.charName(k);

// ---------- state <-> URL ----------
const defaults = () => structuredClone({ sort: "dps", q: "", ...FILTER_DEFAULTS });
let S = defaults();
let LINKED = ""; // id from the address (#id), until the visitor filters or searches

function readURL() {
  const p = new URLSearchParams(location.search);
  S = { sort: p.get("sort") === "new" ? "new" : "dps", q: p.get("q") ?? "", ...readFilters(p, CAT.chars) };
}
function writeURL() {
  const p = new URLSearchParams();
  if (S.sort !== "dps") p.set("sort", S.sort);
  writeFilters(p, S);
  if (S.q.trim()) p.set("q", S.q.trim());
  history.replaceState(null, "", (p.size ? `?${p}` : location.pathname) + (LINKED ? `#${encodeURIComponent(LINKED)}` : ""));
}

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
  const out = TEAMS.filter((t) => passesFilters(t, S) && searchHit(t, alts));
  const list = onePerTeam(out), linked = TEAMS.find((t) => t.id === LINKED);
  // A linked sim shows in place of its team's best one, whatever the filters say.
  if (linked && !list.includes(linked)) {
    const same = list.findIndex((t) => teamKey(t) === teamKey(linked));
    if (same < 0) list.push(linked); else list[same] = linked;
  }
  return list.sort((a, b) => (S.sort === "new" ? b.date.localeCompare(a.date) : 0) || b.dps.mean - a.dps.mean);
}

// ---------- rendering ----------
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

// The open part of a card: the charts, then every number behind them (render.js) folded away.
const breakdown = (t) => `<div class="bd-fold"><div class="bd-wrap loading">${panelHtml(t.id, t.members.map((m) => ({ ...m, label: charName(m.key) })))}
  <details class="bd-more"><summary>Rotation, energy and all stats</summary><div class="sheet" data-sheet></div></details>
  <div class="bd-end"><a class="btn" href="tc.html?result=${encodeURIComponent(t.file)}">edit in loadout lab</a><button type="button" class="btn" data-toggle="${esc(t.id)}">collapse</button></div></div></div>`;

function team(t, open) {
  const chips = [
    t.version === "beta" ? `<span class="chip beta">Beta</span>` : "",
    ...(t.warn || []).map((w) => `<span class="chip warn">${esc(w.replace(/\.$/, ""))}</span>`),
    SHOW_HELD && t.held?.length ? `<span class="chip warn" title="${esc(t.held.join(" · "))}">Held: not publishable yet</span>` : "",
    refGap(t) != null && Math.abs(refGap(t)) > REF_LIMIT ? `<span class="chip warn">${refGap(t) > 0 ? "+" : ""}${pct(refGap(t), 0)} vs outside calc</span>` : "",
  ].join("");
  return `<section class="team${open ? " open" : ""}" id="${esc(t.id)}" aria-label="${esc(t.members.map((m) => charName(m.key)).join(", "))}">
    ${chips ? `<div class="thead">${chips}</div>` : ""}
    <div class="members">${t.members.map(CARDS.member).join("")}</div>
    <div class="tfoot">
      <div class="actions">
        <button class="btn" data-share="${esc(t.id)}" aria-label="Share">${actionLabel("share", "share")}</button>
        <button class="btn" data-config="${esc(t.file)}" aria-label="Copy config">${actionLabel("copy", "copy config")}</button>
      </div>
      <div class="brand mono">gi.analytics.moe</div>
      <button class="score" data-toggle="${esc(t.id)}" aria-expanded="${open}">
        <span class="mono muted">cost: <b class="costv">${t.cost}</b> <span class="help" title="${esc(COST_HELP)}">?</span></span>
        <span class="dps mono">${int(t.dps.mean)} <small>DPS</small></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
    </div>
    ${open ? breakdown(t) : ""}
  </section>`;
}

const opened = new Set();
// Cards are added in batches as the visitor scrolls.
const BATCH = 12;
let LIST = [], shown = BATCH;
const cardsHtml = (from, to) => LIST.slice(from, to).map((t) => team(t, opened.has(t.id))).join("");
function loadMore() {
  if (shown >= LIST.length) return false;
  document.getElementById("teams").insertAdjacentHTML("beforeend", cardsHtml(shown, shown + BATCH));
  shown += BATCH;
  return true;
}
function renderList() {
  const list = LIST = visible();
  shown = Math.max(BATCH, list.findIndex((t) => opened.has(t.id)) + 1);
  document.getElementById("count").innerHTML = `<b>${list.length}</b> sim${list.length === 1 ? "" : "s"}`;
  document.getElementById("qcount").innerHTML = `<b class="cyan">${list.length}</b> sim${list.length === 1 ? "" : "s"}`;
  document.getElementById("fshow").textContent = `${list.length} sim${list.length === 1 ? "" : "s"}`;
  document.getElementById("teams").innerHTML = list.length
    ? cardsHtml(0, shown)
    : `<p class="empty muted">No team matches these filters. <button type="button" class="btn" data-clear>clear all</button></p>`;
  writeURL();
  mountOpen(list);
}
// Opens one card and closes the last one, without redrawing the list.
function toggle(id, fromEnd = false) {
  const was = [...opened][0];
  opened.clear();
  if (id !== was) opened.add(id);
  for (const x of new Set([was, id])) {
    const card = x && document.getElementById(x), on = opened.has(x);
    if (!card) continue;
    card.classList.toggle("open", on);
    card.querySelector("[data-toggle]").setAttribute("aria-expanded", String(on));
    const old = card.querySelector(".bd-fold");
    if (old) { old.querySelector("[data-bd]").removeAttribute("data-bd"); foldAway(old).then(() => { if (fromEnd) card.scrollIntoView({ block: "nearest" }); }); }
    if (on) { card.insertAdjacentHTML("beforeend", breakdown(LIST.find((t) => t.id === x))); unfold(card.lastElementChild); }
  }
  mountOpen(LIST);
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
    root.parentElement.classList.remove("loading");
    const more = root.parentElement.querySelector(".bd-more");
    more.addEventListener("toggle", async () => (await import("./render.js")).render(result, more.querySelector("[data-sheet]"), NAMES), { once: true });
  } catch (e) {
    root.parentElement.classList.remove("loading");
    root.innerHTML = `<p class="warntext">Could not load the breakdown (${esc(e)}).</p>`;
  }
}

// ---------- filter panel (filters.js, shared with the tier list) ----------
function renderFilters() {
  document.getElementById("filterbody").innerHTML = filterHtml(S, { chars: CAT.chars, charName });
}

const refreshed = () => { refresh(document.getElementById("teams")); refresh(document.getElementById("count")); };

function wire() {
  wireFilters(() => S, (clear) => {
    if (clear) { S = defaults(); document.getElementById("q").value = ""; }
    LINKED = "";
    renderFilters(); renderList(); refreshed();
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) {
      // The whole card opens and closes, except its links, its charts and a text selection.
      const card = e.target.closest(".team");
      if (card && !e.target.closest("a, .bd-fold") && getSelection().isCollapsed) toggle(card.id);
      return;
    }
    if (b.dataset.toggle) {
      const end = b.closest(".bd-end"), card = b.closest(".team");
      toggle(b.dataset.toggle, Boolean(end));
      if (end) card.querySelector(".score").focus({ preventScroll: true });
    } else if (b.dataset.share) {
      await copy(`${location.origin}${location.pathname}#${b.dataset.share}`, b);
    } else if (b.dataset.config) {
      await copy(prefetch(b.dataset.config).then((r) => cleanConfig(r.config_file)), b);
    } else if (b.id === "shareview") {
      await copy(location.href, b);
    }
  });
  document.addEventListener("mouseover", (e) => {
    const b = e.target.closest?.("[data-toggle]");
    const t = b && TEAMS.find((x) => x.id === b.dataset.toggle);
    if (t) prefetch(t.file).catch(() => {});
  });
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "q") { S.q = el.value; LINKED = ""; renderList(); refreshed(); }
  });
  let escapes = 0, lastEscape = -Infinity;
  document.addEventListener("keydown", (e) => {
    const q = document.getElementById("q"), at = document.activeElement;
    if (e.key === "Escape") { // three in a row clear everything
      escapes = e.timeStamp - lastEscape < 500 ? escapes + 1 : 1; lastEscape = e.timeStamp;
      if (escapes === 3) { escapes = 0; document.getElementById("clear").click(); q.blur(); return; }
    }
    if (e.key === "Escape" && at === q) {
      if (q.value) { e.preventDefault(); q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true })); } else q.blur();
    }
    if (e.key === " " && /^(BUTTON|A|SUMMARY)$/.test(at?.tagName)) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(at?.tagName) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (e.key === "/" || e.key === " ") { e.preventDefault(); q.focus(); }
    if (e.key === "?") document.getElementById("syntax").togglePopover();
  });
  // The search bar makes room while scrolling down.
  const bar = document.querySelector(".searchbar");
  let y = scrollY;
  addEventListener("scroll", () => {
    if (Math.abs(scrollY - y) <= 6 && scrollY > 140) return;
    bar.classList.toggle("away", scrollY > y && scrollY > 140 && !bar.contains(document.activeElement));
    y = scrollY;
  }, { passive: true });
  bar.addEventListener("focusin", () => bar.classList.remove("away"));
  // Chart colours are read when they are drawn, so a theme switch draws them again.
  new MutationObserver(() => mountOpen(LIST)).observe(document.documentElement, { attributeFilter: ["data-theme"] });
}

export async function start() {
  const load = (f, empty) => loadData(f, empty);
  const main = document.getElementById("teams");
  try { TEAMS = await loadTeams(); } catch (e) { console.error(e); main.innerHTML = LOAD_FAILED; document.getElementById("filters").hidden = true; return; }
  [CAT, NAMES] = await Promise.all([ load("catalog.json", CAT), load("names.json", {})]);
  CARDS = cardMaker(CAT, NAMES);
  readURL();
  document.getElementById("q").value = S.q;
  if (location.hash) opened.add(LINKED = decodeURIComponent(location.hash.slice(1)));
  renderFilters();
  renderList();
  if (!LINKED) rise([...document.querySelectorAll("#teams > .team")]);
  wire();
  const more = document.getElementById("more");
  const seen = new IntersectionObserver((x) => {
    if (x.some((e) => e.isIntersecting) && loadMore()) { seen.unobserve(more); seen.observe(more); } // still in reach: ask again
  }, { rootMargin: "1000px" });
  seen.observe(more);
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}

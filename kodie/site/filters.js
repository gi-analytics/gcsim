// The filter bar shared by the leaderboard and the tier list, as on ZZZ Analytics: same controls, same URL parameters.
import { PRESETS, DEFAULT_PRESET, passes, readPreset, rulesLink, TIPS } from "./presets.js";
import { hasSustain } from "./sustain.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const FILTER_DEFAULTS = { beta: "include", sustain: "include", preset: DEFAULT_PRESET, r5: false, inc: [], match: "all", exc: [] };

export function readFilters(p, known) {
  const list = (k) => (p.get(k) ? p.get(k).split(",").filter((x) => known[x]) : []);
  return {
    beta: ["only", "none"].includes(p.get("beta")) ? p.get("beta") : "include",
    sustain: ["only", "none"].includes(p.get("sustain")) ? p.get("sustain") : "include",
    ...readPreset(p),
    inc: list("inc"), match: p.get("match") === "any" ? "any" : "all", exc: list("exc"),
  };
}
export function writeFilters(p, S) {
  if (S.beta !== "include") p.set("beta", S.beta);
  if (S.sustain !== "include") p.set("sustain", S.sustain);
  if (S.preset !== DEFAULT_PRESET) p.set("preset", S.preset);
  if (S.r5) p.set("r5", "1");
  if (S.inc.length) p.set("inc", S.inc.join(","));
  if (S.inc.length && S.match === "any") p.set("match", "any");
  if (S.exc.length) p.set("exc", S.exc.join(","));
}
export function passesFilters(t, S) {
  if (S.beta === "only" && t.version !== "beta") return false;
  if (S.beta === "none" && t.version === "beta") return false;
  if (S.sustain !== "include" && hasSustain(t) !== (S.sustain === "only")) return false;
  if (!passes(t, S.preset, S.r5)) return false;
  const keys = t.members.map((m) => m.key);
  if (S.inc.length && !(S.match === "all" ? S.inc.every((k) => keys.includes(k)) : S.inc.some((k) => keys.includes(k)))) return false;
  return !S.exc.some((k) => keys.includes(k));
}

// How many filters differ from the default, and the one-line summary phones show while the panel is folded.
const activeCount = (S) => (S.beta !== "include") + (S.sustain !== "include") + (S.preset !== DEFAULT_PRESET) + (S.r5 ? 1 : 0) + S.inc.length + S.exc.length;
const summary = (S, charName) => [PRESETS.find((p) => p.id === S.preset)?.label,
  { include: "beta included", only: "beta only", none: "no beta" }[S.beta], { only: "with sustain", none: "sustainless" }[S.sustain], S.r5 ? "R5 4★" : "",
  S.inc.length ? `with ${S.inc.map(charName).join(S.match === "any" ? " or " : ", ")}` : "",
  S.exc.length ? `without ${S.exc.map(charName).join(", ")}` : ""].filter(Boolean).join(" · ");

function charOptions(placeholder, chars, charName) {
  const keys = Object.keys(chars).sort((a, b) => charName(a).localeCompare(charName(b)));
  return `<option value="">${placeholder}</option>` + keys.map((k) => `<option value="${k}">${esc(charName(k))}</option>`).join("");
}
const BETA_LABEL = "Beta"; // becomes "Kits" once the kit filter replaces the beta filter
const CHEV = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
const ICON_SHARE = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>`;
const ICON_TUNE = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 6h9M18 6h3M15 4v4M3 12h3M12 12h9M9 10v4M3 18h9M18 18h3M15 16v4"/></svg>`;
const ICON_RESET = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>`;
function pillSelect(S, label, key, options, title = "") {
  return `<label class="pill"${title ? ` title="${esc(title)}"` : ""}><span>${label}</span>
    <select data-sel="${key}" aria-label="${label}">${options.map(([v, l]) =>
      `<option value="${v}"${S[key] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${CHEV}</label>`;
}
/** The panel. onTierList leaves out what only makes sense on a list of runs (sort, share view), as ZZZ Analytics does. */
export function filterHtml(S, { chars, charName, onTierList = false }) {
  const chips = (key) => S[key].map((k) => `<button class="pick" data-drop="${key}" data-v="${k}" aria-label="Remove ${esc(charName(k))}">${esc(charName(k))} <span aria-hidden="true">×</span></button>`).join("");
  const presetTip = (TIPS[S.preset] ?? []).join(" ");
  const open = document.getElementById("filters")?.classList.contains("is-open") ?? false, n = activeCount(S);
  return `
    <button type="button" class="pill ftoggle" data-ftoggle aria-expanded="${open}" aria-controls="filterbody">${ICON_TUNE}Filters${n ? `<b class="fcount">${n}</b>` : ""}${CHEV}</button>
    <div class="fsum">${esc(summary(S, charName))}</div>
    <div class="frow2">
      <div class="fgrp tray">
        ${pillSelect(S, BETA_LABEL, "beta", [["include", "Include"], ["only", "Only"], ["none", "None"]])}
        ${pillSelect(S, "Cost", "preset", PRESETS.map((p) => [p.id, p.label]), presetTip)}${rulesLink}
        <button class="pill" data-r5 role="switch" aria-checked="${S.r5}" aria-pressed="${S.r5}" title="${esc(TIPS.r5.join(" "))}">R5 4★ weapons<span class="sw"></span></button>
        <span class="seg2 tight" role="group" aria-label="Sustain" title="Sustain: someone in the team heals or shields">${[["include", "All"], ["only", "Sustain"], ["none", "Sustainless"]].map(([v, l]) =>
          `<button data-seg="sustain" data-v="${v}" aria-pressed="${S.sustain === v}">${l}</button>`).join("")}</span>
      </div>
      <div class="fgrp acts">
        ${onTierList ? "" : `<span class="seg2" role="group" aria-label="Sort">${[["dps", "DPS"], ["new", "Newest"]].map(([v, l]) =>
          `<button data-seg="sort" data-v="${v}" aria-pressed="${S.sort === v}">${l}</button>`).join("")}</span>
        <button class="pill" id="shareview" aria-label="Share view">${ICON_SHARE}<span class="lbl">Share view</span></button>`}
        <button class="pill" id="clear">${ICON_RESET}<span class="lbl">Clear all</span></button>
      </div>
    </div>
    <div class="frow2">
      <div class="fgrp chars tray">
        <span class="flab">Characters</span>
        <span class="cg inc"><span class="flab sm">Include</span>
        <label class="sel"><span class="chips">${chips("inc")}</span><select data-add="inc" aria-label="Include character">${charOptions("Select character…", chars, charName)}</select>${CHEV}</label></span>
        <label class="sel match"><select data-match aria-label="Match"><option value="all"${S.match === "all" ? " selected" : ""}>Match all</option>
          <option value="any"${S.match === "any" ? " selected" : ""}>Match any</option></select>${CHEV}</label>
        <span class="cg exc"><span class="flab sm">Exclude</span>
        <label class="sel"><span class="chips">${chips("exc")}</span><select data-add="exc" aria-label="Exclude character">${charOptions("Select character…", chars, charName)}</select>${CHEV}</label></span>
      </div>
    </div>
    <div class="fapply"><button type="button" class="clear" data-clear>Clear all</button>
      <button type="button" class="show" data-ftoggle>${onTierList ? "Show tier list" : `Show <b id="fshow"></b>`}</button></div>`;
}

/** Clicks and selects inside the bar. state() returns the current filters; change(clear) is called after each edit
 *  (clear: the Clear all button) and redraws the page. */
export function wireFilters(state, change) {
  const refocus = (at) => document.querySelector(`#filterbody ${at}`)?.focus({ preventScroll: true }); // the bar was redrawn
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"), S = state();
    if (!b || !(b.closest(".filters.fb") || b.dataset.clear !== undefined)) return; // "clear all" is also in the empty list
    if (b.dataset.ftoggle !== undefined) {
      const panel = b.closest(".filters"), open = panel.classList.toggle("is-open");
      panel.querySelector(".ftoggle").setAttribute("aria-expanded", String(open));
      if (!open) panel.scrollIntoView({ block: "nearest" });
      return;
    }
    if (b.dataset.r5 !== undefined) S.r5 = !S.r5;
    else if (b.dataset.seg) S[b.dataset.seg] = b.dataset.v;
    else if (b.dataset.drop) S[b.dataset.drop] = S[b.dataset.drop].filter((k) => k !== b.dataset.v);
    else if (b.id === "clear" || b.dataset.clear !== undefined) { change(true); return refocus("#clear"); }
    else return;
    change(false);
    refocus(b.dataset.r5 !== undefined ? "[data-r5]" : b.dataset.seg ? `[data-seg="${b.dataset.seg}"][data-v="${b.dataset.v}"]` : `[data-add="${b.dataset.drop}"]`);
  });
  document.addEventListener("change", (e) => {
    const el = e.target, S = state();
    if (el.dataset.add && el.value) {
      const other = el.dataset.add === "inc" ? "exc" : "inc";
      S[other] = S[other].filter((k) => k !== el.value);
      if (!S[el.dataset.add].includes(el.value)) S[el.dataset.add].push(el.value);
    } else if (el.dataset.match !== undefined) S.match = el.value;
    else if (el.dataset.sel) S[el.dataset.sel] = el.value;
    else return;
    const again = el.dataset.sel ? `[data-sel="${el.dataset.sel}"]` : el.dataset.match !== undefined ? "[data-match]" : `[data-add="${el.dataset.add}"]`;
    change(false);
    refocus(again);
  });
}

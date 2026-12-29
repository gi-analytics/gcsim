// Tier list: peak team DPS against partner reliance, after the ZZZ Analytics "Automated DPS vs Partner
// Dependency" chart (same formula, same K). Reads the leaderboard's files (summary.json, catalog.json, names.json).
//
// Genshin differences from ZZZ, kept here so they are easy to revisit:
//   - No agent classes. A team's driver is the character it was built around: the first member of its config; everyone else is a support.
//     Points are coloured and toggled by element instead of class.
//   - Four-member teams: a driver has three partners, so driver reliance runs 0-300 (midline 150).
//   - ZZZ's second chart ranks support duos. Genshin has three support slots, so the second chart ranks single
//     supports by their best team, with reliance on that team's driver (0-100).
// Entries with only one partner set are hidden (nothing to compare), as on ZZZ. The filter bar is the leaderboard's (filters.js).
const P = new URLSearchParams(location.search);
import { LOAD_FAILED, loadData, loadTeams, iconUrl } from "./config.js";
import { onePerTeam } from "./presets.js";
import { PRE_BUFF } from "./cards.js";
import { FILTER_DEFAULTS, readFilters, writeFilters, passesFilters, filterHtml, wireFilters } from "./filters.js";
const withData = (href) => href;
const IMG = iconUrl;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const int = (x) => Math.round(x).toLocaleString("en-US");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ELEMENTS = ["pyro", "hydro", "anemo", "electro", "dendro", "cryo", "geo"];

let TEAMS = [], CAT = { chars: {}, weapons: {}, sets: {} }, NAMES = {};
const charName = (k) => NAMES.character_names?.[k] ?? cap(k);
const element = (k, m) => CAT.chars[k]?.element ?? m?.element ?? "physical";
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const elColor = (el) => cssVar(`--el-${el}`, "#8B949E");

// ---------- scoring (computePartnerCoeff) ----------
const K = 0.25; // the fractional drop that reads as 50
export function partnerCoeff(peak, peakWithout, hasWithout) {
  if (!hasWithout) return null;
  const p = Math.max(peak, 1);
  const rel = Math.max(0, p - peakWithout) / p;
  return (100 * rel) / (rel + K);
}

// The character the team is built around: configs list it first.
const driverOf = (t) => t.members[0].key;
const keys = (t) => t.members.map((m) => m.key);

// Same filters and one-run-per-team rule (carry + members) as the leaderboard; default C0R0.
const pool = () => onePerTeam(TEAMS.filter((t) => passesFilters(t, S)));

// role "driver": a character's runs are the teams it drives; partners are the other three members.
// role "support": its runs are the teams it is in but does not drive; the partner is the driver.
function score(role) {
  const groups = new Map();
  for (const t of pool()) {
    const d = driverOf(t);
    for (const k of role === "driver" ? [d] : keys(t).filter((k) => k !== d)) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
  }
  const out = [];
  for (const [key, runs] of groups) {
    const best = runs.reduce((a, b) => (b.dps.mean > a.dps.mean ? b : a));
    const peak = best.dps.mean;
    const partners = role === "driver" ? keys(best).filter((k) => k !== key) : [driverOf(best)];
    let sum = 0, missing = 0;
    const detail = partners.map((p) => {
      const without = runs.filter((t) => !keys(t).includes(p));
      const peakWithout = Math.max(0, ...without.map((t) => t.dps.mean));
      const c = partnerCoeff(peak, peakWithout, without.length > 0);
      if (c === null) missing++; else sum += c;
      return { key: p, coeff: c, peakWithout, has: without.length > 0 };
    });
    const me = best.members.find((m) => m.key === key);
    out.push({
      key, role, runs, best, peak, partners: detail, reliance: sum, missing,
      share: me?.share ?? 0, el: element(key, me),
      comps: new Set(runs.map((t) => keys(t).filter((k) => k !== key).sort().join("|"))).size,
    });
  }
  return out;
}

// ---------- layout (getTierListLayout, same breakpoints) ----------
function layout() {
  const w = window.innerWidth || 1200;
  const dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 2));
  if (w <= 640) return { mobile: true, height: 380, radius: 11, ring: 2, labels: false, axis: 10, tick: 9, step: 50, dpr,
    pad: { top: 14, right: 12, bottom: 28, left: 4 } };
  if (w <= 900) return { mobile: false, height: 500, radius: 15, ring: 3, labels: true, axis: 11, tick: 10, step: 25, dpr,
    pad: { top: 24, right: 28, bottom: 40, left: 28 } };
  return { mobile: false, height: 650, radius: 20, ring: 3, labels: true, axis: 13, tick: 11, step: 25, dpr,
    pad: { top: 28, right: 56, bottom: 48, left: 56 } };
}

// ---------- state ----------
// Hidden elements are per chart, like separate class and duo legends (?hide=pyro,geo&shide=anemo).
const hiddenFrom = (k) => new Set((P.get(k) ?? "").split(",").filter((e) => ELEMENTS.includes(e)));
let S = { ...structuredClone(FILTER_DEFAULTS),
  hidden: { driver: hiddenFrom("hide"), support: hiddenFrom("shide") } };
const CHARTS = {};
const IMAGES = {};
function writeURL() {
  const p = new URLSearchParams();
  writeFilters(p, S);
  if (S.hidden.driver.size) p.set("hide", [...S.hidden.driver].join(","));
  if (S.hidden.support.size) p.set("shide", [...S.hidden.support].join(","));
  history.replaceState(null, "", `${location.pathname}${p.size ? "?" + p : ""}`);
}

// ---------- page ----------
function section(role, all) {
  const shown = all.filter((d) => d.comps > 1);
  const hiddenSingles = all.length - shown.length;
  const incomplete = shown.filter((d) => d.missing > 0).length;
  const isDriver = role === "driver";
  const els = new Set(shown.map((d) => d.el));
  const legend = ELEMENTS.map((el) => {
    const present = els.has(el), off = S.hidden[role].has(el);
    const tip = !present ? `${cap(el)}: nobody in the current data` : off ? `Click to show ${cap(el)}` : `Click to hide ${cap(el)}`;
    return `<button type="button" class="legend-item${present ? "" : " absent"}${off ? " off" : ""}" data-el="${el}" title="${tip}"
      style="--c:var(--el-${el})"${present ? "" : " disabled"}><i></i>${cap(el)}</button>`;
  }).join("");
  return `
    <section class="panel intro">
      <h2>${isDriver ? "Drivers" : "Supports"}</h2>
      <div class="meta">
        <span><b>${shown.length}</b> ${isDriver ? "drivers" : "supports"}</span>
        ${hiddenSingles ? `<span class="warn"><b>${hiddenSingles}</b> single-team entries hidden</span>` : ""}
        ${incomplete ? `<span class="warn"><b>${incomplete}</b> with a ${isDriver ? "partner" : "driver"} comparison missing (dashed ring)</span>` : ""}
        <span>X: <b class="orange">${isDriver ? "Partner reliance" : "Driver reliance"}</b></span>
        <span>Y: <b class="cyan">${isDriver ? "Peak DPS" : "Peak team DPS"}</b></span>
      </div>
      <details class="method">
        <summary>How reliance is scored</summary>
        <div class="formula">c<sub>p</sub> = 100 · ρ<sub>p</sub> / (ρ<sub>p</sub> + K), &nbsp; ρ<sub>p</sub> = max(0, P − W<sub>p</sub>) / P, &nbsp; K = 0.25</div>
        <p><b>P</b> = ${isDriver ? "the driver's peak DPS" : "the support's peak team DPS"}; <b>W<sub>p</sub></b> = best DPS without that ${isDriver ? "partner" : "driver"}.
          ${isDriver ? "A team's driver is the character it is built around." : "A support is anyone else on the team."}</p>
      </details>
    </section>
    <section class="panel chartcard">
      ${shown.length
        ? `<div class="chartwrap" style="height:${layout().height}px"><canvas id="chart-${role}" aria-label="${isDriver ? "Drivers" : "Supports"}: peak team DPS against reliance"></canvas></div>`
        : `<div class="empty muted">No ${isDriver ? "drivers" : "supports"} match these filters. <button type="button" class="btn" data-clear>clear all</button></div>`}
    </section>
    <section class="panel legend" data-role="${role}">${legend}</section>`;
}

function renderFilters() {
  document.getElementById("filterbody").innerHTML = filterHtml(S, { chars: CAT.chars, charName, onTierList: true });
}

function render() {
  const drivers = score("driver"), supports = score("support");
  document.getElementById("page").innerHTML = `
    ${section("driver", drivers)}
    ${section("support", supports)}`;
  document.querySelectorAll(".legend-item[data-el]").forEach((b) => (b.onclick = () => {
    const el = b.dataset.el, hidden = S.hidden[b.closest(".legend").dataset.role];
    if (hidden.has(el)) hidden.delete(el); else hidden.add(el);
    writeURL();
    render();
  }));
  for (const c of Object.values(CHARTS)) c.destroy();
  for (const [role, data] of [["driver", drivers], ["support", supports]]) {
    const shown = data.filter((d) => d.comps > 1 && !S.hidden[role].has(d.el));
    const canvas = document.getElementById(`chart-${role}`);
    if (canvas && shown.length) CHARTS[role] = chart(canvas, role, shown);
    else delete CHARTS[role];
  }
}

// ---------- chart ----------
function loadImage(key) {
  const icon = CAT.chars[key]?.icon;
  if (!icon) return Promise.resolve(null);
  if (!IMAGES[key]) IMAGES[key] = new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = IMG(icon);
  });
  return IMAGES[key];
}
function portrait(ctx, img, x, y, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  const s = Math.max((2 * r) / img.naturalWidth, (2 * r) / img.naturalHeight);
  ctx.drawImage(img, x - (img.naturalWidth * s) / 2, y - (img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  ctx.restore();
}

function chart(canvas, role, data) {
  const L = layout();
  const loaded = {};
  const muted = cssVar("--text-muted", "#8B949E"), grid = cssVar("--border-main", "#30363D"), lines = cssVar("--grid-line", "#21262D");
  // Axes fit the data (Genshin drivers bunch at low reliance on a 0-300 scale, which stacked the portraits).
  const fullX = role === "driver" ? 300 : 100, mid = fullX / 2;
  const rel = data.map((d) => d.reliance);
  const xStep = Math.max(...rel) - Math.min(...rel) > 120 ? 50 : 25;
  const xLo = Math.max(0, Math.floor((Math.min(...rel) - 8) / xStep) * xStep);
  const xHi = Math.min(fullX, Math.max(xLo + 2 * xStep, Math.ceil((Math.max(...rel) + 8) / xStep) * xStep));
  const dps = data.map((d) => d.peak).sort((a, b) => a - b);
  const median = dps[Math.floor(dps.length / 2)];
  const span = Math.max(dps[dps.length - 1] - dps[0], dps[0] * 0.2);
  const yMin = Math.max(0, Math.floor((dps[0] - span * 0.12) / 10000) * 10000);
  const yMax = Math.ceil((dps[dps.length - 1] + span * 0.08) / 10000) * 10000;
  const c = new Chart(canvas, {
    type: "scatter",
    data: { datasets: [{ data: data.map((d) => ({ x: d.reliance, y: d.peak, d })), pointRadius: L.radius, pointHoverRadius: L.radius,
      backgroundColor: "rgba(0,0,0,0.001)", borderWidth: 0 }] },
    options: {
      devicePixelRatio: L.dpr, responsive: true, maintainAspectRatio: false, clip: false, animation: false,
      layout: { padding: L.pad }, events: [],
      scales: {
        // A little room past 0 and the max so portraits on the edges stay clear of the axis labels.
        x: { min: xLo - (xHi - xLo) * 0.04, max: xHi + (xHi - xLo) * 0.03, grid: { color: lines },
          afterBuildTicks: (s) => { s.ticks = Array.from({ length: (xHi - xLo) / xStep + 1 }, (_, i) => ({ value: xLo + i * xStep })); },
          title: { display: true, text: role === "driver" ? "Partner Reliance" : "Driver Reliance", color: muted,
            font: { family: "Inter", size: L.axis, weight: "600" } },
          ticks: { color: muted, font: { family: "JetBrains Mono", size: L.tick }, stepSize: xStep, maxRotation: 0 } },
        y: { min: yMin, max: yMax, grid: { color: lines },
          title: { display: !L.mobile, text: role === "driver" ? "Peak DPS" : "Peak Team DPS", color: muted, font: { family: "Inter", size: L.axis, weight: "600" } },
          ticks: { color: muted, font: { family: "JetBrains Mono", size: L.tick }, callback: (v) => `${Math.round(v / 1000)}K` } },
      },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
    },
    plugins: [{
      id: "quadrants",
      beforeDatasetsDraw: (ch) => {
        const { ctx, scales: { x, y } } = ch;
        ctx.save();
        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        if (mid > xLo && mid < xHi) { ctx.moveTo(x.getPixelForValue(mid), y.top); ctx.lineTo(x.getPixelForValue(mid), y.bottom); }
        ctx.moveTo(x.left, y.getPixelForValue(median));
        ctx.lineTo(x.right, y.getPixelForValue(median));
        ctx.stroke();
        ctx.restore();
      },
      afterDraw: (ch) => syncFocus(ch, data, L),
      afterDatasetsDraw: (ch) => {
        const ctx = ch.ctx;
        const active = ch.$active;
        ctx.save();
        const pts = ch.getDatasetMeta(0).data;
        const { r: radii, pos } = placePoints(ch, data, L);
        ch.$radii = radii; ch.$pos = pos;
        // Leader lines first, under every portrait.
        for (let i = 0; i < pts.length; i++) {
          if (Math.abs(pos[i].x - pts[i].x) < radii[i]) continue;
          ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pos[i].x, pos[i].y);
          ctx.strokeStyle = elColor(data[i].el); ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.stroke();
          ctx.globalAlpha = 1;
        }
        const drawOne = (i, r) => {
          const pt = pos[i], d = data[i], color = elColor(d.el);
          if (loaded[d.key]) portrait(ctx, loaded[d.key], pt.x, pt.y, r);
          else { ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r + 1.5, 0, Math.PI * 2);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5, L.ring * (r / L.radius));
          ctx.stroke();
          if (d.missing > 0) {
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r + 5, 0, Math.PI * 2);
            ctx.strokeStyle = muted;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.setLineDash([]);
          }
        };
        // Lowest DPS first so the higher-DPS point ends on top; the hovered point is full size on top.
        const order = pts.map((_, i) => i).sort((x, y) => data[x].peak - data[y].peak);
        for (const i of order) if (i !== active) drawOne(i, radii[i]);
        if (active != null && pts[active]) drawOne(active, L.radius + 3);
        drawLabels(ch, ctx, data, L, muted, active);
        ctx.restore();
      },
    }],
  });
  data.forEach((d) => loadImage(d.key).then((img) => { if (img) { loaded[d.key] = img; if (c.ctx) c.update("none"); } }));
  interact(c, canvas, data, L);
  return c;
}

// ---------- placement ----------
// A portrait's height is always its real DPS. Its reliance is exact too, unless two portraits would cover more than a third
// of each other (supports of the same best team share one spot): those slide sideways just enough, with a faint line back
// to the real spot. Only the names move out of the way. Cached per chart size.
const LABEL_FONT = "600 10px Inter", LABEL_H = 12, COVER = 0.67;
// A driver whose kit is still the one from before the Liyue buffs says so, as on the team cards.
const nameOf = (d) => charName(d.key) + (d.role === "driver" && PRE_BUFF.has(d.key) ? " (Pre-Buff)" : "");
const ringOf = (d, r) => r + 2 + (d.missing > 0 ? 5 : 0);
export function placePortraits(pts, rings, left, right) {
  const pos = [];
  // Room a pair needs sideways at its real height difference.
  const need = (i, j) => { const d = (rings[i] + rings[j]) * COVER, dy = pts[i].y - pts[j].y; return Math.abs(dy) >= d ? 0 : Math.sqrt(d * d - dy * dy); };
  // Highest DPS first: each takes the free place nearest to its real one.
  const order = pts.map((_, i) => i).sort((a, b) => pts[a].y - pts[b].y || pts[a].x - pts[b].x || a - b), done = [];
  for (const i of order) {
    const near = done.map((j) => [pos[j].x, need(i, j)]).filter(([, n]) => n > 0);
    const free = [pts[i].x, ...near.flatMap(([x, n]) => [x - n, x + n])]
      .filter((x) => x === pts[i].x || (x >= left + rings[i] && x <= right - rings[i]))
      .filter((x) => near.every(([o, n]) => Math.abs(x - o) >= n - 0.01));
    const x = free.length ? free.reduce((a, b) => (Math.abs(b - pts[i].x) < Math.abs(a - pts[i].x) ? b : a)) : pts[i].x;
    pos[i] = { x, y: pts[i].y };
    done.push(i);
  }
  return pos;
}
// Names: under the portrait when that is free, else above, beside, or one line further out.
export function placeNames(pos, rings, widths, area) {
  const at = (i) => { const { x, y } = pos[i], g = rings[i] + LABEL_H / 2 + 1, s = rings[i] + widths[i] / 2 + 3, d = rings[i] * 0.75 + widths[i] / 2, v = rings[i] * 0.75 + 4;
    return [[x, y + g], [x, y - g], [x + s, y], [x - s, y], [x, y + g + LABEL_H], [x, y - g - LABEL_H],
      [x + d, y + v], [x - d, y + v], [x + d, y - v], [x - d, y - v]]; };
  const over = (ax, aw, bx, bw) => Math.max(0, (aw + bw) / 2 - Math.abs(ax - bx));
  const spots = pos.map((_, i) => at(i)), pick = pos.map(() => 0);
  const cost = (i, k) => {
    const [x, y] = spots[i][k], w = widths[i];
    let c = k * 4;
    pos.forEach((p, j) => {
      // How deep the name reaches into a portrait.
      c += Math.max(0, rings[j] - Math.hypot(Math.max(0, Math.abs(p.x - x) - w / 2), Math.max(0, Math.abs(p.y - y) - LABEL_H / 2))) * 12;
      if (j !== i) { const [lx, ly] = spots[j][pick[j]]; c += over(x, w + 4, lx, widths[j]) * over(y, LABEL_H, ly, LABEL_H) * 4; }
    });
    const out = Math.max(0, area.left - (x - w / 2)) + Math.max(0, x + w / 2 - area.right) + Math.max(0, area.top - (y - 6)) + Math.max(0, y + 6 - area.bottom);
    return c + out * 40;
  };
  for (let it = 0; it < 12; it++) {
    let changed = false;
    pos.forEach((_, i) => { const best = spots[i].map((_, k) => cost(i, k)).reduce((b, c, k, a) => (c < a[b] - 0.01 ? k : b), pick[i]);
      if (best !== pick[i]) { pick[i] = best; changed = true; } });
    if (!changed) break;
  }
  return pos.map((_, i) => ({ x: spots[i][pick[i]][0], y: spots[i][pick[i]][1] }));
}
function placePoints(ch, data, L) {
  const pts = ch.getDatasetMeta(0).data, key = `${ch.width}x${ch.height}`;
  if (ch.$place?.key === key) return ch.$place;
  const r = pts.map(() => L.radius), rings = data.map((d) => ringOf(d, L.radius)), area = ch.chartArea;
  const pos = placePortraits(pts, rings, area.left, area.right);
  let names = null;
  if (L.labels) {
    ch.ctx.save(); ch.ctx.font = LABEL_FONT;
    const widths = data.map((d) => ch.ctx.measureText(nameOf(d)).width);
    ch.ctx.restore();
    names = placeNames(pos, rings, widths, area);
  }
  ch.$place = { key, r, pos, names };
  return ch.$place;
}

// ---------- names ----------
function drawLabels(ch, ctx, data, L, muted, active) {
  const names = ch.$place?.names;
  if (!L.labels || !names) return;
  const fg = cssVar("--text-main", "#fff"), bg = cssVar("--bg-card", "#212830");
  ctx.font = LABEL_FONT; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  names.forEach(({ x, y }, i) => {
    const text = nameOf(data[i]);
    ctx.lineWidth = 3; ctx.strokeStyle = bg; ctx.lineJoin = "round"; ctx.strokeText(text, x, y);
    ctx.fillStyle = i === active ? fg : muted; ctx.fillText(text, x, y);
  });
}

// Keyboard access: one focusable element per point, laid over the canvas. Focus shows the tooltip and name,
// Enter / Space pins it like a click. Names that are hidden on the canvas stay available through aria-label.
function syncFocus(ch, data, L) {
  const wrap = ch.canvas.parentElement;
  let layer = wrap.querySelector(".ptlayer");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "ptlayer";
    wrap.appendChild(layer);
    data.forEach((d, i) => {
      const el = document.createElement("span");
      el.className = "pt";
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", charName(d.key));
      el.onfocus = () => { if (!PINNED) { const p = ch.$pos?.[i] ?? ch.getDatasetMeta(0).data[i]; show(ch, data, { i, x: p.x, y: p.y }, null); } };
      el.onblur = () => { if (!PINNED) hide(ch); };
      el.onkeydown = (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        const p = ch.$pos?.[i] ?? ch.getDatasetMeta(0).data[i], h = { i, x: p.x, y: p.y };
        PINNED = { chart: ch, data, pin: { key: String(i), idx: 0, hits: [h] } };
        show(ch, data, h, PINNED.pin);
      };
      layer.appendChild(el);
    });
  }
  (ch.$pos ?? ch.getDatasetMeta(0).data).forEach((p, i) => {
    const el = layer.children[i];
    if (!el) return;
    const r = (ch.$radii?.[i] ?? L.radius) + 2;
    el.style.cssText = `left:${p.x - r}px;top:${p.y - r}px;width:${2 * r}px;height:${2 * r}px`;
  });
}

// ---------- tooltip: hover shows, click pins; repeated clicks on a cluster cycle through it ----------
let TIP = null, PINNED = null;
function tipEl() {
  if (TIP) return TIP;
  TIP = document.createElement("div");
  TIP.className = "tiptool";
  TIP.setAttribute("role", "tooltip");
  document.body.appendChild(TIP);
  TIP.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !PINNED) return;
    const pin = PINNED.pin;
    pin.idx = (pin.idx + (b.dataset.act === "next" ? 1 : pin.hits.length - 1)) % pin.hits.length;
    show(PINNED.chart, PINNED.data, pin.hits[pin.idx], pin);
  });
  document.addEventListener("pointerdown", (e) => {
    if (TIP.contains(e.target) || (PINNED && e.target === PINNED.chart.canvas)) return;
    unpin();
  }, true);
  return TIP;
}
function hide(chart) {
  if (chart) { chart.$active = null; chart.update("none"); }
  if (TIP) TIP.style.visibility = "hidden";
}
function unpin() { if (PINNED) { const c = PINNED.chart; PINNED = null; hide(c); } }

function tipHtml(d, pin) {
  const isDriver = d.role === "driver";
  const lines = d.partners.map((p) => p.has
    ? `<div class="pl"><span>${esc(charName(p.key))}</span><b>${Math.round(p.coeff)}</b><span class="muted">${int(d.peak)} vs ${int(p.peakWithout)} without</span></div>`
    : `<div class="pl"><span>${esc(charName(p.key))}</span><b class="muted">—</b><span class="muted">never simmed without</span></div>`).join("");
  const others = keys(d.best).filter((k) => k !== d.key).map(charName).join(", ");
  const nav = pin && pin.hits.length > 1
    ? `<button data-act="prev">Prev</button><span class="muted">${pin.idx + 1} / ${pin.hits.length}</span><button data-act="next">Next</button>` : "";
  return `<div class="tt">${esc(charName(d.key))}${PRE_BUFF.has(d.key) ? ` <span class="kit">Pre-Buff</span>` : ""} <span class="muted">(${cap(d.el)} · ${cap(CAT.chars[d.key]?.weapon ?? "")})</span></div>
    <div class="kv"><span>Peak team DPS</span><b class="cyan">${int(d.peak)}</b>
      <span>${isDriver ? "Damage share" : "Own share"}</span><b>${(d.share * 100).toFixed(1)}%</b>
      <span>Reliance</span><b class="orange">${d.missing === d.partners.length ? "— (nothing to compare)" : Math.round(d.reliance)}</b>
      <span>Teams</span><b>${d.runs.length} (${d.comps} partner sets)</b></div>
    <div class="muted small">Best team: ${esc(others)}</div>
    ${d.missing ? `<div class="warn small">${d.missing} ${isDriver ? "partner" : "driver"}${d.missing > 1 ? "s" : ""} excluded: no team without them</div>` : ""}
    <div class="plh">Reliance on best-team ${isDriver ? "partners" : "driver"}</div>${lines}
    ${pin
      ? `<div class="acts">${nav}<a class="btn" href="${withData(`index.html?inc=${d.key}`)}">Open in leaderboard</a>
          <a class="btn" href="${withData(`index.html#${encodeURIComponent(d.best.id)}`)}">Open best team</a></div>`
      : `<div class="muted small foot">Click to pin</div>`}`;
}

function show(chart, data, hit, pin) {
  const el = tipEl();
  chart.$active = hit.i;
  chart.update("none");
  el.innerHTML = tipHtml(data[hit.i], pin);
  el.classList.toggle("pinned", !!pin);
  const rect = chart.canvas.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight, gap = 16, pad = 8;
  let left = rect.left + hit.x + gap, top = rect.top + hit.y - h / 2;
  if (left + w > window.innerWidth - pad) left = rect.left + hit.x - w - gap;
  left = Math.max(pad, left);
  top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));
  Object.assign(el.style, { left: `${left}px`, top: `${top}px`, visibility: "visible" });
}

function interact(chart, canvas, data, L) {
  const near = (e, extra) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    return (chart.$pos ?? chart.getDatasetMeta(0).data)
      .map((pt, i) => { const dist = Math.hypot(pt.x - x, pt.y - y); return { i, x: pt.x, y: pt.y, dist, key: dist }; })
      .filter((h) => h.dist <= (chart.$radii?.[h.i] ?? L.radius) + extra).sort((a, b) => a.key - b.key);
  };
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || PINNED) return;
    const hits = near(e, 8);
    if (hits.length) show(chart, data, hits[0], null); else hide(chart);
  });
  canvas.addEventListener("pointerleave", () => { if (!PINNED) hide(chart); });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const hits = near(e, L.mobile ? 22 : 14);
    if (!hits.length) { unpin(); return; }
    const key = hits.map((h) => h.i).join("|");
    if (PINNED && PINNED.chart === chart && PINNED.pin.key === key) PINNED.pin.idx = (PINNED.pin.idx + 1) % hits.length;
    else { if (PINNED && PINNED.chart !== chart) hide(PINNED.chart); PINNED = { chart, data, pin: { key, idx: 0, hits } }; }
    show(chart, data, PINNED.pin.hits[PINNED.pin.idx], PINNED.pin);
  });
}

export async function start() {
  const load = (f, empty) => loadData(f, empty);
  try { TEAMS = await loadTeams(); } catch (e) { console.error(e); document.getElementById("page").innerHTML = LOAD_FAILED; document.getElementById("filters").hidden = true; return; }
  [CAT, NAMES] = await Promise.all([ load("catalog.json", CAT), load("names.json", {})]);
  S = { ...S, ...readFilters(P, CAT.chars) };
  renderFilters();
  render();
  wireFilters(() => S, (clear) => {
    unpin();
    if (clear) S = { ...structuredClone(FILTER_DEFAULTS), hidden: { driver: new Set(), support: new Set() } };
    renderFilters(); writeURL(); render();
  });
  // Redraw on theme switch (colours are read from CSS variables) and when the layout breakpoint changes.
  new MutationObserver(() => render()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  let last = JSON.stringify(layout());
  window.addEventListener("resize", () => {
    unpin();
    const now = JSON.stringify(layout());
    if (now !== last) { last = now; render(); }
  });
}

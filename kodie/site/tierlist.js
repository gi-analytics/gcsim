// Tier list: peak team DPS against partner reliance, after the ZZZ Analytics "Automated DPS vs Partner
// Dependency" chart (same formula, same K). Reads the leaderboard's files (summary.json, catalog.json, names.json).
//
// Genshin differences from ZZZ, kept here so they are easy to revisit:
//   - No agent classes. A team's driver is the character it was built around: the first member of its config; everyone else is a support.
//     Points are coloured and toggled by element instead of class.
//   - Four-member teams: a driver has three partners, so driver reliance runs 0-300 (midline 150).
//   - ZZZ's second chart ranks support duos. Genshin has three support slots, so the second chart ranks single
//     supports by their best team, with reliance on that team's driver (0-100).
// Entries with only one partner set are hidden (nothing to compare), as on ZZZ; a toggle shows them while the
// corpus is small.
const P = new URLSearchParams(location.search);
import { loadData, iconUrl } from "./config.js";
import { PRESETS, DEFAULT_PRESET, passes, onePerTeam, readPreset, tipHtml as presetTip, rulesLink } from "./presets.js";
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

// Same investment presets and one-run-per-team rule (carry + members) as the leaderboard (presets.js); default C0R0.
const pool = () => onePerTeam(TEAMS.filter((t) => passes(t, S.preset, S.r5)));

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
const S = { singles: P.get("singles") === "1", view: P.get("view") === "chart" ? "chart" : "tiers", ...readPreset(P),
  hidden: { driver: hiddenFrom("hide"), support: hiddenFrom("shide") } };
const CHARTS = {};
const IMAGES = {};
function writeURL() {
  const p = new URLSearchParams();
  if (S.singles) p.set("singles", "1");
  if (S.view === "chart") p.set("view", "chart");
  if (S.preset !== DEFAULT_PRESET) p.set("preset", S.preset);
  if (S.r5) p.set("r5", "1");
  if (S.hidden.driver.size) p.set("hide", [...S.hidden.driver].join(","));
  if (S.hidden.support.size) p.set("shide", [...S.hidden.support].join(","));
  history.replaceState(null, "", `${location.pathname}${p.size ? "?" + p : ""}`);
}

// ---------- tier rows ----------
// Screenshot view: every entry is a labelled portrait in a row, nothing needs hovering. Tiers cut peak team DPS
// against the top entry shown.
const TIERS = [["S", 0.95], ["A", 0.85], ["B", 0.75], ["C", 0.6], ["D", 0]];
const kfmt = (x) => `${(x / 1000).toFixed(x >= 100000 ? 0 : 1)}k`;
function avatar(key, cls) {
  const icon = CAT.chars[key]?.icon, el = element(key);
  return `<span class="${cls}" style="--c:var(--el-${el})">${icon ? `<img src="${IMG(icon)}" alt="" loading="lazy">` : ""}</span>`;
}
function tierRows(role, shown) {
  if (!shown.length) return "";
  const list = [...shown].sort((a, b) => b.peak - a.peak), top = list[0].peak;
  const rows = TIERS.map(([t, cut], i) => {
    const hi = i ? TIERS[i - 1][1] : Infinity;
    const inTier = list.filter((d) => d.peak >= top * cut && d.peak < top * hi);
    if (!inTier.length) return "";
    const cards = inTier.map((d) => {
      const team = keys(d.best).filter((k) => k !== d.key);
      const title = `${charName(d.key)}: ${int(d.peak)} DPS with ${team.map(charName).join(", ")}`;
      return `<div class="tcard" title="${esc(title)}">
        ${avatar(d.key, "tav")}
        <b>${esc(charName(d.key))}</b>
        <span class="tdps">${kfmt(d.peak)}</span>
        <span class="tteam">${team.map((k) => avatar(k, "tmini")).join("")}</span>
      </div>`;
    }).join("");
    return `<div class="trow"><div class="tlabel t-${t}">${t}</div><div class="tcards">${cards}</div></div>`;
  }).join("");
  return `<section class="panel tiers">${rows}
    <p class="tnote">Peak team DPS against the top ${role === "driver" ? "driver" : "support"}: S ≥95%, A ≥85%, B ≥75%, C ≥60%. Small icons: the rest of that team.</p></section>`;
}

// ---------- page ----------
function section(role, all) {
  const shown = all.filter((d) => S.singles || d.comps > 1);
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
        ${S.view === "chart" && incomplete ? `<span class="warn"><b>${incomplete}</b> with a ${isDriver ? "partner" : "driver"} comparison missing (dashed ring)</span>` : ""}
        ${S.view === "chart" ? `<span>X: <b class="orange">${isDriver ? "Partner reliance" : "Driver reliance"}</b></span>
        <span>Y: <b class="cyan">Peak team DPS</b></span>` : ""}
      </div>
      ${S.view === "chart" ? `<details class="method">
        <summary>How reliance is scored</summary>
        <div class="formula">c<sub>p</sub> = 100 · ρ<sub>p</sub> / (ρ<sub>p</sub> + K), &nbsp; ρ<sub>p</sub> = max(0, P − W<sub>p</sub>) / P, &nbsp; K = 0.25</div>
        <p><b>P</b> = ${isDriver ? "the driver's peak team DPS" : "the support's peak team DPS"}; <b>W<sub>p</sub></b> =
          ${isDriver ? "its best team DPS without partner p" : "its best team DPS with a different driver"}.
          ${isDriver ? "A driver's reliance is the sum over the three partners of its best team (0–300)." : "Reliance is on the driver of its best team (0–100)."}
          A ${isDriver ? "partner" : "driver"} it has never been simmed without gets no score and a dashed ring.</p>
        <p>${isDriver ? "A team's driver is the character it is built around (listed first in its config), not necessarily its top damage dealer." : "A support is any member other than the character the team is built around."}
          Same formula and K as ZZZ Analytics. Numbers come from our gcsim runs only (talents 10/10/10,
          standard substat rolls; iterations per team on its card).</p>
      </details>` : ""}
    </section>
    ${S.view === "tiers" ? tierRows(role, shown.filter((d) => !S.hidden[role].has(d.el))) : `<section class="panel chartcard">
      ${shown.length
        ? `<div class="chartwrap" style="height:${layout().height}px"><canvas id="chart-${role}" aria-label="${isDriver ? "Drivers" : "Supports"}: peak team DPS against reliance"></canvas></div>`
        : `<div class="empty muted">No ${isDriver ? "driver" : "support"} has more than one simmed partner set yet. Turn on “show single-team entries” to see them anyway.</div>`}
    </section>`}
    <section class="panel legend" data-role="${role}">${legend}</section>`;
}

function render() {
  const drivers = score("driver"), supports = score("support");
  document.getElementById("page").innerHTML = `
    <section class="panel bar">
      <span class="count"><b>${pool().length}</b> teams simmed</span>
      <span class="chip warn" title="Every rotation is a draft. Most entries have only a handful of teams, so reliance is an early read, not a ranking.">pilot</span>
      <span class="seg" role="group" aria-label="View"><button data-view="tiers" aria-pressed="${S.view === "tiers"}">Tiers</button><button data-view="chart" aria-pressed="${S.view === "chart"}">Reliance chart</button></span>
      <label class="toggle"><input type="checkbox" id="singles"${S.singles ? " checked" : ""}> show single-team entries</label>
      <span class="presetrow"><span class="seg" role="group" aria-label="Investment preset">${PRESETS.map(({ id: v, label }) =>
        `<button data-preset="${v}" aria-pressed="${S.preset === v}">${label}${presetTip(v, esc)}</button>`).join("")}</span>
        <button class="seg-toggle" id="r5" aria-pressed="${S.r5}">R5 4★ weapons${presetTip("r5", esc)}</button>${rulesLink}</span>
    </section>
    ${section("driver", drivers)}
    ${section("support", supports)}`;
  document.getElementById("singles").onchange = (e) => { S.singles = e.target.checked; writeURL(); render(); };
  document.querySelectorAll("[data-preset]").forEach((b) => (b.onclick = () => { S.preset = b.dataset.preset; writeURL(); render(); }));
  document.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { S.view = b.dataset.view; writeURL(); render(); }));
  document.getElementById("r5").onclick = () => { S.r5 = !S.r5; writeURL(); render(); };
  document.querySelectorAll(".legend-item[data-el]").forEach((b) => (b.onclick = () => {
    const el = b.dataset.el, hidden = S.hidden[b.closest(".legend").dataset.role];
    if (hidden.has(el)) hidden.delete(el); else hidden.add(el);
    writeURL();
    render();
  }));
  for (const c of Object.values(CHARTS)) c.destroy();
  for (const [role, data] of [["driver", drivers], ["support", supports]]) {
    const shown = data.filter((d) => (S.singles || d.comps > 1) && !S.hidden[role].has(d.el));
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
  const muted = cssVar("--text-muted", "#8B949E"), grid = cssVar("--border-main", "#30363D");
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
        x: { min: xLo - (xHi - xLo) * 0.04, max: xHi + (xHi - xLo) * 0.03, grid: { color: grid },
          afterBuildTicks: (s) => { s.ticks = Array.from({ length: (xHi - xLo) / xStep + 1 }, (_, i) => ({ value: xLo + i * xStep })); },
          title: { display: true, text: role === "driver" ? "Partner Reliance" : "Driver Reliance", color: muted,
            font: { family: "Inter", size: L.axis, weight: "600" } },
          ticks: { color: muted, font: { family: "JetBrains Mono", size: L.tick }, stepSize: xStep, maxRotation: 0 } },
        y: { min: yMin, max: yMax, grid: { color: grid },
          title: { display: !L.mobile, text: "Peak Team DPS (Highest Simmed)", color: muted, font: { family: "Inter", size: L.axis, weight: "600" } },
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
          if (Math.hypot(pos[i].x - pts[i].x, pos[i].y - pts[i].y) < radii[i]) continue;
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
// Like ZZZ Analytics: every portrait is full size with its name underneath, always drawn. Where two would overlap,
// the pair is pushed apart just enough (portrait + name box), then pulled back toward the true position; a portrait
// moved further than its radius keeps a faint line to where it belongs. Cached per chart size.
const GAP = 2, LABEL_FONT = "600 10px Inter", LABEL_H = 12;
function boxes(ch, data, L, pos, r) {
  ch.ctx.save(); ch.ctx.font = LABEL_FONT;
  const out = pos.map((p, i) => {
    const ring = r[i] + 2 + (data[i].missing > 0 ? 5 : 0);
    const w = L.labels ? Math.max(2 * ring, ch.ctx.measureText(charName(data[i].key)).width + 4) : 2 * ring;
    const h = 2 * ring + (L.labels ? LABEL_H + 2 : 0);
    return { w, h, dy: (h - 2 * ring) / 2 }; // box centre sits dy below the portrait centre
  });
  ch.ctx.restore();
  return out;
}
function placePoints(ch, data, L) {
  const pts = ch.getDatasetMeta(0).data, key = `${ch.width}x${ch.height}`;
  if (ch.$place?.key === key) return ch.$place;
  const n = pts.length, r = pts.map(() => L.radius);
  const pos = pts.map((p) => ({ x: p.x, y: p.y }));
  const bx = boxes(ch, data, L, pos, r);
  for (let it = 0; it < 400; it++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pos[j].x - pos[i].x, dy = (pos[j].y + bx[j].dy) - (pos[i].y + bx[i].dy);
      const ox = (bx[i].w + bx[j].w) / 2 + GAP - Math.abs(dx), oy = (bx[i].h + bx[j].h) / 2 + GAP - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      // Separate along the axis that needs the smaller move.
      if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * (ox / 2 + 0.1); pos[i].x -= s; pos[j].x += s; }
      else { const s = (dy > 0 || (dy === 0 && i < j) ? 1 : -1) * (oy / 2 + 0.1); pos[i].y -= s; pos[j].y += s; }
    }
    for (let i = 0; i < n; i++) {
      pos[i].x += (pts[i].x - pos[i].x) * 0.02; pos[i].y += (pts[i].y - pos[i].y) * 0.02;
      // Keep portrait + name inside the plot, off the axis ticks and titles.
      const ca = ch.chartArea, hw = bx[i].w / 2, top = bx[i].h / 2 - bx[i].dy, bot = bx[i].h / 2 + bx[i].dy;
      pos[i].x = Math.min(Math.max(pos[i].x, ca.left + hw), ca.right - hw);
      pos[i].y = Math.min(Math.max(pos[i].y, ca.top + top), ca.bottom - bot);
    }
    if (!moved) break;
  }
  ch.$place = { key, r, pos, bx };
  return ch.$place;
}

// ---------- names ----------
// Always under the portrait, in the space placePoints reserved for it.
function drawLabels(ch, ctx, data, L, muted, active) {
  if (!L.labels) return;
  const pts = ch.$pos ?? ch.getDatasetMeta(0).data, radii = ch.$radii ?? pts.map(() => L.radius);
  const fg = cssVar("--text-main", "#fff"), bg = cssVar("--bg-card", "#212830");
  ctx.font = LABEL_FONT; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  pts.forEach((pt, i) => {
    const y = pt.y + radii[i] + 2 + (data[i].missing > 0 ? 5 : 0) + LABEL_H / 2 + 1, text = charName(data[i].key);
    ctx.lineWidth = 3; ctx.strokeStyle = bg; ctx.lineJoin = "round"; ctx.strokeText(text, pt.x, y);
    ctx.fillStyle = i === active ? fg : muted; ctx.fillText(text, pt.x, y);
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
  return `<div class="tt">${esc(charName(d.key))} <span class="muted">(${cap(d.el)} · ${cap(CAT.chars[d.key]?.weapon ?? "")})</span></div>
    <div class="kv"><span>Peak team DPS</span><b class="cyan">${int(d.peak)}</b>
      <span>${isDriver ? "Damage share" : "Own share"}</span><b>${(d.share * 100).toFixed(1)}%</b>
      <span>Reliance</span><b class="orange">${d.missing === d.partners.length ? "— (nothing to compare)" : Math.round(d.reliance)}</b>
      <span>Teams</span><b>${d.runs.length} (${d.comps} partner sets)</b></div>
    <div class="muted small">Best team: ${esc(others)}</div>
    ${d.missing ? `<div class="warn small">${d.missing} ${isDriver ? "partner" : "driver"}${d.missing > 1 ? "s" : ""} excluded: no team without them</div>` : ""}
    <div class="plh">Reliance on best-team ${isDriver ? "partners" : "driver"}</div>${lines}
    ${pin
      ? `<div class="acts">${nav}<a class="btn" href="${withData(`index.html?inc=${d.key}`)}">Open in leaderboard</a>
          <a class="btn" href="${withData(`tc.html?result=${encodeURIComponent(d.best.file)}`)}">Best team calc</a></div>`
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
  [TEAMS, CAT, NAMES] = await Promise.all([load("summary.json", []), load("catalog.json", CAT), load("names.json", {})]);
  render();
  // Redraw on theme switch (colours are read from CSS variables) and when the layout breakpoint changes.
  new MutationObserver(() => render()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  let last = JSON.stringify(layout());
  window.addEventListener("resize", () => {
    unpin();
    const now = JSON.stringify(layout());
    if (now !== last) { last = now; render(); }
  });
}

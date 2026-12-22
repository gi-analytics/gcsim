// In-place breakdown panel for an expanded leaderboard card: pies, source ranking, per-unit splits and damage over
// time, drawn with Chart.js (MIT) from one team's result JSON (statistics.*, kodie_categories from precompute.mjs).
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// One colour per member, the same in every chart of a panel.
const MEMBER_COLORS = ["#FFB3E6", "#80E0D0", "#E05A5A", "#38BDF8"];
// Slice colours for categorical pies (reactions, categories, energy sources); Okabe-Ito based.
const SLICES = ["#E69F00", "#56B4E9", "#009E73", "#CC79A7", "#D55E00", "#8C6DDB", "#F0E442", "#4BC0C0", "#0072B2", "#E05A5A"];
const ELEMENT_COLORS = { pyro: "#EF7938", hydro: "#4CC2F1", anemo: "#74C2A8", electro: "#AF8EC1", dendro: "#A5C83B", cryo: "#9FD6E3", geo: "#FAB632", physical: "#9A9A9A" };
const CATEGORIES = [["normal", "Normal Attack"], ["charged", "Charged Attack"], ["plunge", "Plunging"],
  ["skill", "Elemental Skill"], ["burst", "Elemental Burst"], ["reaction", "Reaction"], ["conduct", "Stellar-Conduct"], ["lunar", "Lunar"], ["other", "Other"]];
const CATEGORY_COLORS = { normal: "#56B4E9", charged: "#E69F00", plunge: "#8C6DDB", skill: "#009E73", burst: "#D55E00", reaction: "#CC79A7", conduct: "#F0E442", lunar: "#4BC0C0", other: "#8B949E" };

// Reaction a source name belongs to ("Name (Stellar-Conduct)", "swirl-electro", ...); null for plain hits.
// Amplifying reactions (melt, vaporize) only multiply a hit, so they are not reaction damage.
const REACTIONS = [[/stellar[ -]?swirl/i, "Stellar Swirl"], [/stellar[ -]?conduct/i, "Stellar-Conduct"], [/lunar[ -]?charged?/i, "Lunar-Charged"],
  [/lunar[ -]?bloom/i, "Lunar-Bloom"], [/lunar[ -]?crystalli/i, "Lunar-Crystallize"], [/swirl/i, "Swirl"], [/overload/i, "Overloaded"],
  [/superconduct/i, "Superconduct"], [/electro-?charged/i, "Electro-Charged"], [/shatter/i, "Shatter"], [/burning/i, "Burning"],
  [/hyperbloom/i, "Hyperbloom"], [/burgeon/i, "Burgeon"], [/bloom/i, "Bloom"], [/crystallize/i, "Crystallize"]];
function reactionOf(source) {
  const suffix = source.match(/\(([^)]+)\)\s*$/)?.[1];
  for (const text of suffix ? [suffix] : [source]) for (const [re, label] of REACTIONS) if (re.test(text)) return label;
  return null;
}

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const theme = () => ({ text: css("--text-main"), muted: css("--text-muted"), border: css("--border-main"), card: css("--bg-subcard"), panel: css("--bg-nav"), accent: css("--accent") });
const int = (x) => Math.round(x).toLocaleString("en-US");
// Axis units: 5K, 1.5M, 20M.
const unit = (v) => (Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(2)}M` : Math.abs(v) >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : String(v));
// Phones: shorter chart labels, so nothing is cut off at the card's edge.
const narrow = () => window.innerWidth <= 760;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const pctLabel = (name, v, total) => `${narrow() ? clip(name, 16) : name}: ${(total > 0 ? (v / total) * 100 : 0).toFixed(narrow() ? 1 : 2)}%`;

import { fetchData } from "./config.js";
const cache = new Map();
export const prefetch = (file) => {
  if (!cache.has(file)) cache.set(file, fetchData(file).then((r) => (r.ok ? r.json() : Promise.reject(r.status))));
  return cache.get(file);
};

const card = (title, body, cls = "") => `<div class="bd-card ${cls}"><div class="bd-title">${esc(title)}</div>${body}</div>`;
const chartBox = (id, h) => `<div class="bd-chart" style="height:${h}px"><canvas id="${id}"></canvas></div>`;

// Markup of the panel; draw() fills the canvases afterwards.
export function panelHtml(id, members) {
  const n = members.length;
  const per = (prefix, label) => `<div class="bd-units">${members.map((m, i) => `<div class="bd-unit"><div class="bd-unit-name">${esc(label(m))}</div>${chartBox(`${prefix}-${id}-${i}`, 190)}</div>`).join("")}</div>`;
  return `<div class="breakdown" data-bd="${esc(id)}">
    <div class="bd-pies">
      ${card("Character DPS Distribution", chartBox(`bd-char-${id}`, 190))}
      ${card("Element DPS Distribution", chartBox(`bd-ele-${id}`, 190))}
      ${card("Reaction Damage Distribution", chartBox(`bd-react-${id}`, 190))}
    </div>
    ${card("Top skills by DPS", chartBox(`bd-src-${id}`, 330))}
    ${card("Damage Split per Unit by Category", per("bd-cat", (m) => m.label))}
    ${card("Energy Split per Unit by Source", per("bd-en", (m) => m.label))}
    ${card("Damage Over Time", chartBox(`bd-time-${id}`, 330))}
  </div>`;
}

function pie(canvas, entries, colors, t, unit) {
  const total = entries.reduce((a, [, v]) => a + v, 0);
  return new Chart(canvas, {
    type: "pie",
    data: { labels: entries.map(([n, v]) => pctLabel(n, v, total)), datasets: [{ data: entries.map(([, v]) => v), backgroundColor: colors, borderWidth: entries.filter(([, v]) => v > 0).length > 1 ? 1.5 : 0, borderColor: t.card, hoverBorderColor: t.accent }] },
    options: {
      devicePixelRatio: 2, responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: "right", labels: { color: t.text, font: { family: "Inter", size: 11 }, boxWidth: 10 } },
        tooltip: { backgroundColor: t.panel, titleColor: t.accent, bodyColor: t.text, borderColor: t.border, borderWidth: 1, padding: 10,
          callbacks: { title: (items) => entries[items[0]?.dataIndex]?.[0] ?? "", label: (c) => `${unit === "DPS" ? int(c.raw) + " DPS" : int(c.raw) + " " + unit}` } },
      },
    },
  });
}
const emptyNote = (canvas, text) => { canvas.closest(".bd-chart").innerHTML = `<div class="bd-empty">${esc(text)}</div>`; };

// Readable names for gcsim's energy source keys. Fixed keys were traced in the fork: "drop" is the enemy particle/orb
// drop (pkg/simulation/setup.go), "electro-res" the Electro resonance particle and "na-ca-on-hit" the chance of 1 energy
// on normal / charged attack hits (pkg/core/energy.go).
const ENERGY_NAMES = { drop: "Enemy drops", "electro-res": "Electro Resonance", "na-ca-on-hit": "Normal/Charged Attack hits",
  "scroll-2pc": "Scroll of the Hero of Cinder City (2pc)", "exaiphanes-blade": "Exaiphanes Blade", nagamasa: "Katsuragikiri Nagamasa",
  "frostbreath-energy": "Frostbreath" };
function energyName(key, charName, known) {
  if (ENERGY_NAMES[key]) return ENERGY_NAMES[key];
  const parts = key.split("-");
  const who = (p) => { const k = [...known].find((c) => c === p) ?? [...known].find((c) => c.startsWith(p)); return k ? charName(k) : p.charAt(0).toUpperCase() + p.slice(1); };
  if (parts[0] === "favonius" && parts[1]) return `Favonius (${who(parts[1])})`;
  if (/^c\d$/.test(parts.at(-1)) && parts.length > 1) return `${who(parts.slice(0, -1).join("-"))} ${parts.at(-1).toUpperCase()}`;
  return who(key);
}

export function draw(root, result, members, charName, known) {
  const st = result.statistics, t = theme(), charts = [];
  const nm = members.map((m, i) => ({ ...m, label: charName(m.key), color: MEMBER_COLORS[i % MEMBER_COLORS.length] }));
  const q = (prefix, i) => root.querySelector(`[id="${prefix}-${root.dataset.bd}${i == null ? "" : "-" + i}"]`);
  Chart.defaults.font.family = "Inter";

  // 1. character / element / reaction pies
  const chars = nm.map((m, i) => [m.label, st.character_dps[i]?.mean ?? 0]);
  charts.push(pie(q("bd-char"), chars, nm.map((m) => m.color), t, "DPS"));
  const ele = Object.entries(st.element_dps ?? {}).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1), v.mean]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  charts.push(pie(q("bd-ele"), ele, ele.map(([k], i) => ELEMENT_COLORS[k.toLowerCase()] ?? SLICES[i % SLICES.length]), t, "DPS"));
  const react = {};
  st.source_dps.forEach((c) => Object.entries(c.sources ?? {}).forEach(([name, v]) => { const r = reactionOf(name); if (r) react[r] = (react[r] ?? 0) + v.mean; }));
  const reactions = Object.entries(react).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (reactions.length) charts.push(pie(q("bd-react"), reactions, reactions.map((_, i) => SLICES[i % SLICES.length]), t, "DPS"));
  else emptyNote(q("bd-react"), "No reaction damage");

  // 2. top-10 sources
  const rows = nm.flatMap((m, i) => Object.entries(st.source_dps[i]?.sources ?? {}).map(([n, v]) => ({ label: `${m.label} - ${n}`, who: m.label, what: n, dps: v.mean, color: m.color })))
    .sort((a, b) => b.dps - a.dps).slice(0, 10);
  charts.push(new Chart(q("bd-src"), {
    type: "bar",
    data: { labels: rows.map((r) => (narrow() ? [clip(r.what.replace(/\s*\([^)]*\)\s*$/, ""), 20), r.who] : r.label)), datasets: [{ label: "Action DPS", data: rows.map((r) => r.dps), backgroundColor: rows.map((r) => r.color), borderWidth: 0, barThickness: 20 }] },
    options: {
      devicePixelRatio: 2, indexAxis: "y", responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { backgroundColor: t.panel, titleColor: t.accent, bodyColor: t.text, borderColor: t.border, borderWidth: 1,
        callbacks: { title: (items) => rows[items[0]?.dataIndex]?.label ?? "", label: (c) => ` ${int(c.raw)} DPS` } } },
      scales: { x: { grid: { color: t.border }, ticks: { color: t.muted, font: { family: "JetBrains Mono", size: 11, weight: "500" }, maxRotation: 0, callback: (v) => (narrow() ? unit(v) : int(v)) } },
        y: { grid: { display: false }, ticks: { color: t.text, autoSkip: false, font: { family: "Inter", size: narrow() ? 10 : 11, weight: "600" } } } },
    },
  }));

  // 3. damage split per unit by category (one sampled run)
  nm.forEach((m, i) => {
    const sums = result.kodie_categories?.chars?.[i] ?? {};
    const entries = CATEGORIES.map(([k, label]) => [label, sums[k] ?? 0, k]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const canvas = q("bd-cat", i);
    if (entries.length) charts.push(pie(canvas, entries.map(([a, b]) => [a, b]), entries.map(([, , k]) => CATEGORY_COLORS[k]), t, "DMG"));
    else emptyNote(canvas, "No attack data in this result");
  });

  // 4. energy split per unit by source
  nm.forEach((m, i) => {
    const entries = Object.entries(st.total_source_energy?.[i]?.sources ?? {}).map(([k, v]) => [energyName(k, charName, known), v.mean]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const canvas = q("bd-en", i);
    if (entries.length) charts.push(pie(canvas, entries, entries.map((_, j) => SLICES[j % SLICES.length]), t, "energy"));
    else emptyNote(canvas, "No energy received");
  });

  // 5. cumulative damage over time: damage_buckets hold damage per bucket (bucket_size frames at 60 fps); each member's
  // cumu_damage_contrib bucket is that member's share of the cumulative total at that time.
  const cc = st.cumu_damage_contrib, step = (cc?.bucket_size ?? 30) / 60, end = st.duration?.mean ?? 0;
  const totalAt = []; let run = 0;
  (st.damage_buckets?.buckets ?? []).forEach((b) => { run += b.mean; totalAt.push(run); });
  const keep = (j) => (j + 1) * step <= end + step;
  const perChar = (cc?.characters ?? []).map((c) => [{ x: 0, y: 0 }, ...c.buckets.flatMap((b, j) => (keep(j) ? [{ x: (j + 1) * step, y: b.mean * (totalAt[j] ?? 0) }] : []))]);
  const total = [{ x: 0, y: 0 }, ...totalAt.flatMap((y, j) => (keep(j) ? [{ x: (j + 1) * step, y }] : []))];
  const line = (label, data, color, extra = {}) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, stepped: true, tension: 0, ...extra });
  charts.push(new Chart(q("bd-time"), {
    type: "line",
    data: { datasets: [...perChar.map((d, i) => line(nm[i]?.label ?? `Unit ${i + 1}`, d, nm[i]?.color)), line("Total", total, "#FFFFFF", { borderDash: [5, 4] })] },
    options: {
      devicePixelRatio: 2, responsive: true, maintainAspectRatio: false, interaction: { mode: "nearest", intersect: false },
      plugins: {
        legend: { position: "bottom", labels: { color: t.text, font: { family: "Inter", size: 11 }, boxWidth: 10, usePointStyle: true } },
        tooltip: { backgroundColor: t.panel, titleColor: t.accent, bodyColor: t.text, borderColor: t.border, borderWidth: 1, padding: 10,
          callbacks: { title: (items) => (items.length ? `${Number(items[0].parsed.x).toFixed(1)}s` : ""), label: (c) => ` ${c.dataset.label}: ${int(c.parsed.y)}` } },
      },
      scales: {
        x: { type: "linear", min: 0, max: Math.ceil(end) || undefined, grid: { color: t.border }, ticks: { color: t.muted, font: { family: "JetBrains Mono", size: 10 }, callback: (v) => `${v}s` },
          title: { display: true, text: "Time (s)", color: t.muted, font: { family: "JetBrains Mono", size: 10 } } },
        y: { beginAtZero: true, grid: { color: t.border }, ticks: { color: t.muted, font: { family: "JetBrains Mono", size: 10 }, callback: (v) => unit(v) },
          title: { display: true, text: "Cumulative team damage", color: t.muted, font: { family: "JetBrains Mono", size: 10 } } },
      },
    },
  }));
  return charts;
}

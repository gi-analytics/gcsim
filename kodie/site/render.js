// Turns one gcsim result JSON (from flush(), kodie/tools/sim.mjs or gcsim.app) into a TC page.
// Everything shown is read from the result; nothing here models damage.

// gcsim's stat order (pkg/core/attributes/stats.go StatTypeString).
const STAT = ["n/a", "def%", "def", "hp", "hp%", "atk", "atk%", "er", "em", "cr", "cd", "heal", "pyro%", "hydro%",
  "cryo%", "electro%", "anemo%", "geo%", "dendro%", "phys%", "atkspd%", "dmg%", "", "base_hp", "base_atk", "base_def"];
const S = Object.fromEntries(STAT.map((k, i) => [k, i]));
// Element colours are CSS custom properties from site.css, so they follow the page theme.
const ELEMENT_COLOR = Object.fromEntries(["pyro", "hydro", "cryo", "electro", "anemo", "geo", "dendro", "physical"]
  .map((el) => [el, `var(--el-${el})`]));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const int = (x) => (x == null || Number.isNaN(x) ? "–" : Math.round(x).toLocaleString("en-US"));
const dec = (x, d = 1) => (x == null || Number.isNaN(x) ? "–" : x.toFixed(d));
const pct = (x, d = 1) => (x == null || Number.isNaN(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const title = (s) => s.replace(/(^|[\s-])\w/g, (c) => c.toUpperCase());
const mean = (o) => o?.mean ?? 0;
// Entries that would print as 0.0 are dropped (e.g. a reaction the team can trigger but never does).
const sortedSources = (o) => Object.entries(o?.sources ?? {}).filter(([, v]) => mean(v) >= 0.05)
  .sort((a, b) => mean(b[1]) - mean(a[1]));
const dot = (c) => `<span class="dot" style="background:${c.color}"></span>`;
const table = (html) => `<div class="tablewrap"><table>${html}</table></div>`;

// English display names, keyed like the result (names.json from precompute.mjs). Missing keys fall back to
// the raw key with capitals, so a new character still renders before the name tables are refreshed.
let NAMES = {};
const named = (kind, key) => NAMES[kind]?.[key] ?? title(key);
const charName = (c) => esc(named("character_names", c.name));

function section(id, heading, body, note = "") {
  return `<section id="${id}"><h2>${heading}</h2>${note ? `<p class="note">${note}</p>` : ""}${body}</section>`;
}

// Every bar fills on a 0-100% scale: 59.2% fills a bit under 3/5 of the track.
function bar(share, color) {
  const w = Math.max(0, Math.min(1, share)) * 100;
  return `<span class="bar"><span style="width:${w}%;background:${color}"></span></span>`;
}

function header(r, chars) {
  const st = r.statistics;
  const s = r.simulator_settings ?? {};
  const targets = r.target_details ?? [];
  const cards = chars.map((c) => `
    <div class="card" style="--el:${c.color}">
      <div class="name">${charName(c)} <span class="muted">C${c.cons ?? 0}</span></div>
      <div>${esc(named("weapon_names", c.weapon.name))} <span class="muted">R${c.weapon.refine ?? 1}</span></div>
      <div class="muted">${Object.entries(c.sets ?? {}).map(([k, n]) => `${esc(named("artifact_names", k))} ${n}pc`).join(", ") || "no set"}</div>
      <div class="muted">Talents ${c.talents?.attack ?? "–"}/${c.talents?.skill ?? "–"}/${c.talents?.burst ?? "–"}</div>
    </div>`).join("");
  const enemy = targets.map((t) => `Lv${t.level}, ${pct(t.resist?.pyro ?? 0, 0)} RES`).join("; ");
  return `<header>
    <div class="cards">${cards}</div>
    <p class="muted">${targets.length} target${targets.length === 1 ? "" : "s"} (${esc(enemy)}) ·
      ${int(st.iterations)} iterations · ${dec(st.duration.mean, 1)} s per run ·
      hitlag ${s.enable_hitlag ? "on" : "off"} · swap delay ${s.delays?.swap ?? "–"} f ·
      engine <code>${esc((r.sim_version ?? "").slice(0, 9))}</code></p>
  </header>`;
}

function histogram(d) {
  const h = d.histogram ?? [];
  if (!h.length) return "";
  const max = Math.max(...h);
  const w = 100 / h.length;
  const bars = h.map((n, i) => {
    const hgt = (n / max) * 38;
    return `<rect x="${i * w + 0.5}" y="${40 - hgt}" width="${w - 1}" height="${hgt}"><title>${n} runs</title></rect>`;
  }).join("");
  return `<figure class="hist"><svg viewBox="0 0 100 40" preserveAspectRatio="none">${bars}</svg>
    <figcaption class="muted">Spread of team DPS over iterations, ${int(d.min)} to ${int(d.max)}</figcaption></figure>`;
}

function summary(st, chars, entry) {
  const d = st.dps;
  // steady state (KodieCalcs headline, same number as the leaderboard card): first rotation excluded; members keep their share
  const steady = entry?.steady?.dps ?? null;
  const k = steady ? steady / d.mean : 1;
  const rows = chars.map((c) => `<tr><td>${dot(c)}${charName(c)}</td>
    <td>${int(c.dps.mean * k)}</td><td>${pct(c.share)}</td><td class="barcell">${bar(c.share, c.color)}</td>
    <td class="muted">± ${int(c.dps.sd)}</td></tr>`).join("");
  return section("summary", "Team DPS", `
    <div class="big">${int(steady ?? d.mean)} <span class="muted">DPS${steady ? " · steady state, first rotation excluded" : ""}</span></div>
    ${steady ? `<p class="muted">Whole run ${int(d.mean)} DPS (first rotation included); the spread below is the whole run.</p>` : ""}
    <p class="muted">SD ${int(d.sd)} · min ${int(d.min)} · quartiles ${int(d.q1)} / ${int(d.q2)} / ${int(d.q3)} · max ${int(d.max)}</p>
    ${histogram(d)}
    ${table(`<tr><th>Character</th><th>DPS</th><th>Share</th><th></th><th>SD</th></tr>${rows}`)}`);
}

function timeline(st) {
  const b = st.damage_buckets;
  if (!b?.buckets?.length) return "";
  const sec = b.bucket_size / 60;
  const win = Math.max(1, Math.round(2 / sec)); // 2 s rolling average
  const raw = b.buckets.map((x) => x.mean / sec);
  const dps = raw.map((_, i) => {
    const s = raw.slice(Math.max(0, i - win + 1), i + 1);
    return s.reduce((a, v) => a + v, 0) / s.length;
  });
  const peak = Math.max(...dps);
  // Y axis: round step (1-2-5 x 10^n) so there are about 4 labelled ticks; units K / M.
  const raw4 = peak / 4, mag = 10 ** Math.floor(Math.log10(raw4));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((v) => v >= raw4);
  const top = Math.ceil(peak / step) * step;
  const unit = (v) => (v >= 1e6 ? `${+(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : String(v));
  const n = dps.length;
  const x = (i) => (i / (n - 1)) * 100;
  const Y = (v) => 50 - (v / top) * 48;
  const pts = dps.map((v, i) => `${x(i).toFixed(2)},${Y(v).toFixed(2)}`).join(" ");
  const yt = [];
  for (let v = 0; v <= top + 1e-9; v += step) yt.push(v);
  const grid = yt.map((v) => `<line x1="0" x2="100" y1="${Y(v).toFixed(2)}" y2="${Y(v).toFixed(2)}" vector-effect="non-scaling-stroke" />`).join("");
  const ylab = yt.map((v) => `<span style="top:${(Y(v) / 50) * 100}%">${unit(v)}</span>`).join("");
  const ticks = [];
  for (let t = 0; t <= (n - 1) * sec; t += 10) ticks.push(`<span style="left:${x(t / sec)}%">${t}s</span>`);
  return section("timeline", "Damage over time", `
    <div class="chart"><div class="ytitle">Team DPS</div><div class="yticks">${ylab}</div>
      <svg viewBox="0 0 100 50" preserveAspectRatio="none">${grid}
      <polyline points="${pts}" vector-effect="non-scaling-stroke" /></svg>
      <div class="ticks">${ticks.join("")}</div></div>`,
    `Team DPS (damage per second) as a 2 s rolling average of ${dec(sec, 2)} s buckets, against time in seconds. Peak ${int(peak)}.`);
}

function sources(st, chars) {
  const blocks = chars.map((c, n) => {
    const srcs = sortedSources(st.source_dps?.[c.i]);
    const count = st.source_damage_instances?.[c.i]?.sources ?? {};
    const rows = srcs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${int(v.mean)}</td>
      <td>${pct(v.mean / c.dps.mean)}</td><td class="barcell">${bar(v.mean / c.dps.mean, c.color)}</td>
      <td class="muted">${dec(mean(count[k]), 1)}</td></tr>`).join("");
    return `<details ${n === 0 ? "open" : ""}><summary>${dot(c)}${charName(c)}
      <span class="muted">${int(c.dps.mean)} DPS from ${srcs.length} sources</span></summary>
      ${table(`<tr><th>Source</th><th>DPS</th><th>Of char</th><th></th><th>Hits per run</th></tr>${rows}`)}</details>`;
  }).join("");
  return section("sources", "Damage by source", blocks);
}

function rotation(st, chars) {
  const rows = chars.map((c) => {
    const acts = sortedSources(st.character_actions?.[c.i]).filter(([k]) => k !== "swap");
    const field = mean(st.field_time?.[c.i]);
    const reactions = sortedSources(st.source_reactions?.[c.i]);
    return `<tr><td>${dot(c)}${charName(c)}</td>
      <td>${dec(field, 1)} s <span class="muted">(${pct(field / st.duration.mean, 0)})</span></td>
      <td class="src">${acts.map(([k, v]) => `${esc(k)} ×${dec(v.mean, 1)}`).join(" · ")}</td>
      <td class="src">${reactions.map(([k, v]) => `${esc(k)} ×${dec(v.mean, 1)}`).join(" · ") || "–"}</td></tr>`;
  }).join("");
  const aura = (st.target_aura_uptime ?? []).map((t, i) =>
    `Target ${i + 1}: ${sortedSources(t).map(([k, v]) => `${esc(k)} ${dec(v.mean, 0)}%`).join(" · ") || "none"}`).join("<br>");
  return section("rotation", "Rotation",
    `${table(`<tr><th></th><th>Field time</th><th>Actions per run</th><th>Reactions triggered</th></tr>${rows}`)}
     <p class="muted">Aura uptime on the enemy. ${aura || "–"}</p>`);
}

function energy(st, chars) {
  const rows = chars.map((c) => {
    const got = sortedSources(st.total_source_energy?.[c.i]);
    const total = got.reduce((a, [, v]) => a + v.mean, 0);
    const waited = mean(st.failed_actions?.[c.i]?.insufficient_energy);
    const end = st.end_stats?.[c.i]?.ending_energy;
    return `<tr><td>${dot(c)}${charName(c)}</td>
      <td>${dec(total, 1)}</td><td class="src">${got.map(([k, v]) => `${esc(k)} ${dec(v.mean, 1)}`).join(" · ")}</td>
      <td>${dec(end?.mean, 1)}</td><td class="${waited > 0 ? "warn" : ""}">${dec(waited, 2)} s</td></tr>`;
  }).join("");
  return section("energy", "Energy",
    table(`<tr><th></th><th>Received</th><th>By source</th><th>At end</th><th>Waited for burst</th></tr>${rows}`),
    "Energy each character received per run, after ER. A non-zero wait means a burst was not ready when the rotation called for it.");
}

function stats(chars) {
  const cols = [
    ["HP", (s) => int(s[S.hp])], ["ATK", (s) => int(s[S.atk])], ["DEF", (s) => int(s[S.def])],
    ["EM", (s) => int(s[S.em])], ["Crit Rate", (s) => pct(s[S.cr])], ["Crit DMG", (s) => pct(s[S.cd])],
    ["ER", (s) => pct(s[S.er])], ["Elem DMG", (s, c) => pct(s[S[`${c.element}%`]] ?? 0)],
  ];
  const rows = chars.map((c) => `<tr><td>${dot(c)}${charName(c)}</td>
    ${cols.map(([, f]) => `<td>${f(c.snapshot ?? [], c)}</td>`).join("")}</tr>`).join("");
  return section("stats", "Character stats",
    table(`<tr><th></th>${cols.map(([h]) => `<th>${h}</th>`).join("")}</tr>${rows}`),
    "Stats at the start of a run: character, weapon, artifacts and static set or passive bonuses. Team buffs are not included.");
}

// Rotation checks from gcsim's counters (same rules as kodie/tools/precompute.mjs checks(); swap-cooldown waits are normal play).
const WAITS = { insufficient_energy: "waited for energy", skill_cd: "waited for skill cooldown",
  burst_cd: "waited for burst cooldown", insufficient_stamina: "ran out of stamina" };
function rotationChecks(st, chars) {
  const out = [];
  chars.forEach((c) => {
    const f = st.failed_actions?.[c.i] ?? {};
    for (const [k, label] of Object.entries(WAITS)) { const m = f[k]?.mean ?? 0; if (m > 0.1) out.push(`${charName(c)}: ${label}, ${dec(m, 2)} s per run`); }
    const q = st.character_actions?.[c.i]?.sources?.burst;
    if (q && q.min !== q.max) out.push(`${charName(c)}: burst count varies ${q.min}–${q.max} between runs`);
  });
  return out.length ? `<div class="warnbox">Rotation checks: ${out.join(" · ")}</div>` : "";
}
function warnings(st) {
  const w = Object.entries(st.warnings ?? {}).filter(([, v]) => v);
  if (!w.length) return "";
  return `<div class="warnbox">gcsim warnings: ${w.map(([k]) => esc(k.replace(/_/g, " "))).join(", ")}</div>`;
}

function config(r) {
  if (!r.config_file) return "";
  return section("config", "Config",
    `<details><summary>gcsim config for this page</summary><pre>${esc(r.config_file)}</pre></details>`,
    "Run this config in gcsim to reproduce every number on the page.");
}

export function render(r, root, names = {}, entry = null) {
  NAMES = names;
  const st = r.statistics;
  const chars = r.character_details.map((c, i) => ({
    ...c, i, color: ELEMENT_COLOR[c.element] ?? "var(--el-physical)", dps: st.character_dps[i],
    share: st.character_dps[i].mean / st.dps.mean,
  }));
  const byDps = [...chars].sort((a, b) => b.dps.mean - a.dps.mean);
  root.innerHTML = header(r, chars) + warnings(st) + rotationChecks(st, chars) + summary(st, byDps, entry) + timeline(st) +
    sources(st, byDps) + rotation(st, chars) + energy(st, chars) + stats(chars) + config(r);
}

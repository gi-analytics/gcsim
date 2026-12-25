// Investment presets shared by the leaderboard and the tier list (Cost row).
// Data-driven: one entry per preset, so a future one (e.g. C0R1) is one more object here plus a stamp in
// kodie/tools/presets.mjs. A run carries the presets it satisfies as strings in index.json "presets" ("c0r0",
// "c0r0-r5"; the "-r5" twin is the same rule with every 4★ weapon allowed, up to R5).
//   id     stamp written by presets.mjs and the ?preset= URL value
//   label  button text
//   tip    tooltip: [heading, ...lines]; a last line ending in "." renders as a muted note
//   rule   (run, r5) => boolean; "all" presets have no stamp
export const PRESETS = [
  {
    id: "c0r0", label: "C0R0",
    tip: ["C0R0", "Limited 5★ characters at C0, except the free-constellation event pool, which is C1 (for example Wriothesley, Yae Miko, Xianyun). Standard 5★ C2, 4★ C6.",
      "4★ weapons R5 if craftable, from a quest, fishing, the standard wish pool or a new event; battle pass R1. No weapon-banner or older event ones. No 5★ weapons except Exaiphanes Blade.",
      "Full rules: Standards page."],
    rule: (t, r5) => (t.presets ?? []).some((p) => p === "c0r0" || (r5 && p === "c0r0-r5")),
  },
  {
    id: "off", label: "Uncapped",
    tip: ["Uncapped", "Every run, including constellation and signature-weapon variants."],
    rule: () => true,
  },
];
export const DEFAULT_PRESET = "c0r0";
export const passes = (t, preset, r5) => (PRESETS.find((p) => p.id === preset) ?? PRESETS[0]).rule(t, r5);
// A team = its carry (listed first) + the members. The same four played around a different carry (Tsaritsa-driven vs
// Yae-driven) is a different rotation and build, so it keeps its own row.
export const teamKey = (t) => `${t.members[0].key}:${t.members.map((m) => m.key).sort().join("|")}`;
// One run per team (same carry and members): the highest-DPS one among those given.
export function onePerTeam(runs) {
  const best = new Map();
  for (const t of runs) { const k = teamKey(t); if (!best.has(k) || best.get(k).dps.mean < t.dps.mean) best.set(k, t); }
  return [...best.values()];
}
export const readPreset = (p) => ({ preset: PRESETS.some((x) => x.id === p.get("preset")) ? p.get("preset") : DEFAULT_PRESET, r5: p.get("r5") === "1" });
// Tooltip of the R5 toggle (not a preset: it widens whichever preset has "-r5" stamps).
const R5_TIP = ["R5 4★ weapons", "Also allow weapon-banner, older event and battle pass 4★ weapons, up to R5 (no effect under Uncapped)."];
export const TIPS = { ...Object.fromEntries(PRESETS.map((p) => [p.id, p.tip])), r5: R5_TIP };
export const tipHtml = (k, esc) => { const [h, ...lines] = TIPS[k]; return `<span class="tip" role="tooltip"><span class="h">${esc(h)}</span>${lines.map((l, i) => `<span class="tip-line${i === lines.length - 1 ? " note" : ""}">${esc(l)}</span>`).join("")}</span>`; };
// Link next to the preset row to the written rules.
export const rulesLink = `<a class="help rules" href="standards.html#conventions" title="Investment rules: Standards page" aria-label="Investment rules">?</a>`;

// Constellation gain, as ZZZ Analytics does its Mindscapes: runs that differ only in one member's constellation, from C0 or the default (C1 for the free event pool) up. One group per team and gear:
// {run, member, rows: [{cons, run}]}; the group with the most levels first, then the strongest.
export function consGroups(rows, is) {
  const sets = (m) => Object.entries(m.sets ?? {}).sort().join("+"), gear = (m) => [m.key, m.weapon?.key, m.weapon?.refine, sets(m)].join(), groups = new Map();
  for (const t of rows) {
    const me = t.members.find(is); if (!me) continue;
    const mates = t.members.filter((m) => m !== me).map((m) => `${gear(m)},${m.cons}`).sort(), id = [t.version === "beta", t.members[0] === me, gear(me), ...mates].join("|");
    const levels = groups.get(id) ?? groups.set(id, new Map()).get(id), old = levels.get(me.cons);
    if (!old || old.dps.mean < t.dps.mean) levels.set(me.cons, t);
  }
  return [...groups.values()].filter((g) => g.size > 1).map((g) => {
    const list = [...g].sort((a, b) => a[0] - b[0]).map(([cons, run]) => ({ cons, run })), run = list.at(-1).run;
    return { run, member: run.members.find(is), rows: list, peak: Math.max(...list.map((r) => r.run.dps.mean)) };
  }).filter((g) => !g.rows[0].cons || passes(g.rows[0].run, DEFAULT_PRESET, false)).sort((a, b) => b.rows.length - a.rows.length || b.peak - a.peak);
}

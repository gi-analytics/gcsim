// Small first-paint index for the leaderboard and the tier list: only what the cards, filters and charts read.
// Rotation text, checks, refs, gate and engine cross-check stay in index.json / the per-team result JSON.
// usage: node kodie/tools/summary.mjs <results dir>   (rebuilds summary.json from index.json; precompute.mjs calls summarize() itself)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function summarize(index) {
  return index.map((t) => ({
    id: t.id, file: t.file, title: t.title, date: t.date, version: t.version, status: t.status,
    presets: t.presets, cost: t.cost, iterations: t.iterations,
    dps: { mean: Math.round(t.dps.mean * 10) / 10 }, steady: t.steady ? { dps: Math.round(t.steady.dps * 10) / 10 } : null,
    held: t.held, warn: (t.warn ?? []).length, checks: (t.checks ?? []).length, refDps: t.ref?.[0]?.dps ?? null,
    members: t.members.map((m) => ({
      key: m.key, cons: m.cons, talents: m.talents,
      weapon: { key: m.weapon.key, refine: m.weapon.refine }, sets: m.sets, dps: Math.round(m.dps), share: +m.share.toFixed(4),
      mains: m.mains, subs: m.subs, // the cards' Mainstats / Substats lines
    })),
  }));
}
export const writeSummary = (dir, index) => fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summarize(index)));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  writeSummary(dir, JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")));
}

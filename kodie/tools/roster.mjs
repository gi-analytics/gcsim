#!/usr/bin/env node
// Writes kodie/site/roster.json: every character, weapon and set with the facts the submission rules (site/rules.js) and
// the Loadout Lab cards need, plus the names gcsim accepts for them. Re-run after gcsim or the conventions gain an entry.
// usage: node kodie/tools/roster.mjs --app <engine checkout>     (its conventions.ts lists where each weapon comes from)
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, charKeys, weaponKeys, charInfo, weaponInfo, setInfo, shortcuts } from "./catalog.mjs";

const app = process.argv[process.argv.indexOf("--app") + 1];
if (!process.argv.includes("--app") || !app) { console.error("usage: roster.mjs --app DIR"); process.exit(2); }
const { WEAPON_SOURCES, FOUR_STAR_SETS } = await import(pathToFileURL(path.join(app, "src/calcs/conventions.ts")).href);
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Weapons a team can hold only once: weapon-banner, event, quest and battle pass weapons, and every 5★.
const ONE_COPY = new Set(["gacha", "event", "battle pass", "five-star"]);
const source = Object.fromEntries(Object.entries(WEAPON_SOURCES).map(([n, s]) => [fold(n), s]));
const fourStar = new Set(FOUR_STAR_SETS.map(fold));

const alias = { chars: shortcuts("character.dm.go"), weapons: shortcuts("weapon.dm.go"), sets: shortcuts("artifact.dm.go") };
const sorted = (keys, f) => Object.fromEntries([...new Set(keys)].sort().map((k) => [k, f(k)]));
const chars = sorted(charKeys(), charInfo);
const weapons = sorted(weaponKeys(), (k) => {
  const w = weaponInfo(k), s = source[k] ?? (w.rarity === 5 ? "five-star" : null);
  return { ...w, ...(ONE_COPY.has(s) ? { once: true } : {}) };
});
const sets = sorted(Object.values(alias.sets), (k) => ({ ...setInfo(k), ...(fourStar.has(k) ? { max: 4 } : {}) }));
// Only the extra names: a canonical key always names itself.
const extra = (map, known, kind) => Object.fromEntries(Object.entries(map).filter(([n, k]) => {
  if (!known[k]) { console.error(`${kind}: ${n} -> ${k} has no catalog entry`); return false; }
  return n !== k;
}));
const roster = { chars, weapons, sets,
  alias: { chars: extra(alias.chars, chars, "chars"), weapons: extra(alias.weapons, weapons, "weapons"), sets: extra(alias.sets, sets, "sets") } };
for (const [k, w] of Object.entries(weapons)) if (w.rarity === 4 && !source[k]) console.error(`weapon ${k}: acquisition source not listed`);
for (const k of fourStar) if (!sets[k]) console.error(`4★ set ${k}: not in gcsim`);
fs.writeFileSync(path.join(ROOT, "kodie/site/roster.json"), JSON.stringify(roster));
console.log(`${Object.keys(chars).length} characters, ${Object.keys(weapons).length} weapons, ${Object.keys(sets).length} sets`);

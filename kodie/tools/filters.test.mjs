// The filter bar's rules. Run: node --test kodie/tools/filters.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { FILTER_DEFAULTS, passesFilters, readFilters, writeFilters } from "../site/filters.js";
import { consGroups } from "../site/presets.js";
import { hasSustain } from "../site/sustain.js";

const team = (...keys) => ({ version: "live", members: keys.map((key) => ({ key })) });
const withSustain = team("wriothesley", "yaemiko", "odette", "danica"), without = team("wriothesley", "yaemiko", "odette", "mitya");
const S = { ...FILTER_DEFAULTS, preset: "off" }; // no cost limit

test("a team has sustain when a member heals or shields", () => {
  assert.equal(hasSustain(withSustain), true);
  assert.equal(hasSustain(without), false);
  assert.equal(hasSustain(team("mitya", "odette", "anastasya", "lanyan")), true);
  assert.equal(hasSustain(team("danica", "odette", "anastasya", "yaemiko")), false, "Danica on the field makes no shield");
  assert.equal(hasSustain(team("cyno", "odette", "anastasya", "xilonen")), false, "Xilonen's heal is her Burst, which these teams skip");
});

test("the toggle shows all teams, only those with sustain, or only those without", () => {
  const shown = (sustain) => [withSustain, without].filter((t) => passesFilters(t, { ...S, sustain }));
  assert.deepEqual(shown("include"), [withSustain, without]);
  assert.deepEqual(shown("only"), [withSustain]);
  assert.deepEqual(shown("none"), [without]);
});

test("the choice is kept in the address and dropped at its default", () => {
  for (const sustain of ["only", "none"]) {
    const p = new URLSearchParams();
    writeFilters(p, { ...FILTER_DEFAULTS, sustain });
    assert.equal(p.get("sustain"), sustain);
    assert.equal(readFilters(p, {}).sustain, sustain);
  }
  const p = new URLSearchParams();
  writeFilters(p, FILTER_DEFAULTS);
  assert.equal(p.toString(), "");
  assert.equal(readFilters(new URLSearchParams("sustain=nonsense"), {}).sustain, "include");
});

test("constellation gain: only runs that differ in that member's constellation, from C0 or the default level up", () => {
  const run = (cons, dps, { weapon = "w", mate = 0, sets = { s: 4 }, version = "live", presets = [] } = {}) => ({ version, presets, dps: { mean: dps }, members: [{ key: "a", cons, weapon: { key: weapon, refine: 1 }, sets }, { key: "b", cons: mate, weapon: { key: "x", refine: 5 }, sets: {} }] });
  const is = (m) => m.key === "a", levels = (rows) => consGroups(rows, is).map((g) => g.rows.map((r) => [r.cons, r.run.dps.mean]));
  assert.deepEqual(levels([run(6, 300), run(0, 100), run(0, 90), run(2, 150)]), [[[0, 100], [2, 150], [6, 300]]]);
  // another weapon, set, teammate constellation or beta run is another comparison; without a C0 or default run, or with one level, there is none
  assert.deepEqual(levels([run(0, 100), run(1, 120, { weapon: "z" }), run(2, 130, { mate: 1 }), run(3, 140, { sets: { s: 2 } }), run(4, 150, { version: "beta" })]), []);
  assert.deepEqual(levels([run(1, 100), run(2, 120)]), []);
  assert.deepEqual(levels([run(1, 100, { presets: ["c0r0"] }), run(2, 120)]), [[[1, 100], [2, 120]]]);
  assert.deepEqual(levels([run(0, 100), run(1, 500), run(0, 80, { mate: 1 }), run(1, 90, { mate: 1 }), run(2, 95, { mate: 1 })]), [[[0, 80], [1, 90], [2, 95]], [[0, 100], [1, 500]]]);
});

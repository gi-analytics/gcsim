// The filter bar's rules. Run: node --test kodie/tools/filters.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { FILTER_DEFAULTS, passesFilters, readFilters, writeFilters } from "../site/filters.js";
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

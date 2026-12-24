// node --test kodie/tools/breakdown.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
globalThis.location = { hostname: "test" }; // breakdown.js loads the site's config, which looks at the address
const { unitSlices } = await import("../site/breakdown.js");

const result = (sources, categories) => ({
  statistics: { source_dps: [{ sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, { mean: v }])) }], character_dps: [{ mean: Object.values(sources).reduce((a, b) => a + b, 0) }] },
  kodie_categories: { chars: [categories] },
});
const pairs = (list) => Object.fromEntries(list.map(([name, v]) => [name, Math.round(v)]));

test("Stellar Swirl is not called Stellar-Conduct (Vesna)", () => {
  const { cat, react } = unitSlices(result({ "Spirit Blade (Stellar Swirl)": 900, "swirl-hydro": 60, "Normal 1": 30, "Charged Attack": 10 }, { conduct: 5000, reaction: 300, normal: 300, charged: 100 }), 0);
  assert.deepEqual(pairs(cat), { "Stellar Swirl": 900, Swirl: 60, "Normal Attack": 30, "Charged Attack": 10 });
  assert.deepEqual(pairs(react), { "Stellar Swirl": 900, Swirl: 60, "No reaction": 40 });
});

test("both charts give a reaction the same share (Yae Miko)", () => {
  const r = result({ "Sesshou Sakura (Stellar-Conduct)": 700, "Yae A1 (Stellar-Conduct)": 50, "Sesshou Sakura Tick": 250 }, { conduct: 71, skill: 29 }), { cat, react } = unitSlices(r, 0);
  assert.equal(pairs(cat)["Stellar-Conduct"], 750);
  assert.equal(pairs(react)["Stellar-Conduct"], 750);
  assert.equal(pairs(cat)["Elemental Skill"], pairs(react)["No reaction"]);
});

test("a vaporized hit stays with its talent, and is not counted as no reaction (Hu Tao)", () => {
  const { cat, react } = unitSlices(result({ "Charged Attack (vaporize)": 600, "Normal 0": 300, overload: 100 }, { charged: 6, normal: 3, reaction: 1 }), 0);
  assert.deepEqual(pairs(cat), { "Charged Attack": 600, "Normal Attack": 300, Overloaded: 100 });
  assert.deepEqual(pairs(react), { Vaporize: 600, Overloaded: 100, "No reaction": 300 });
});

test("a note in brackets does not hide the reaction, and a talent name does not fake one", () => {
  const { react } = unitSlices(result({ "Stellar Swirl (Mizuki C1)": 5, "swirl-pyro (aoe)": 4, lunarcharged: 3, electrocharged: 2, "Thundering Retribution (A4)": 1, "Big Swirl Kick": 1 }, { skill: 1 }), 0);
  assert.deepEqual(pairs(react), { "Stellar Swirl": 5, Swirl: 4, "Lunar-Charged": 3, "Electro-Charged": 2, "No reaction": 2 });
});

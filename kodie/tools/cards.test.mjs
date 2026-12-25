import test from "node:test";
import assert from "node:assert/strict";

globalThis.location = new URL("http://localhost/"); // config.js reads it
const { cardMaker } = await import("../site/cards.js");

const { member } = cardMaker({ chars: {}, weapons: {}, sets: {} }, { character_names: { hutao: "Hu Tao", columbina: "Columbina" } });
const card = (key) => member({ key, element: "pyro", cons: 1, weapon: { key: "deathmatch", refine: 1 }, sets: {}, share: 0.5, dps: 1000 });

test("only characters with a kit from before the Liyue buffs get the Pre-Buff label", () => {
  assert.match(card("hutao"), /Hu Tao<\/span><span class="kit">Pre-Buff<\/span>/);
  assert.doesNotMatch(card("columbina"), /Pre-Buff/);
});

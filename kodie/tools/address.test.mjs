// node --test kodie/tools/address.test.mjs : which wiki and endgame addresses exist (site/address.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readAddress } from "../site/address.js";

const index = { chars: [{ k: "yae-miko", n: "Yae Miko" }], weapons: [], sets: [], enemies: [],
  endgame: { abyss: [{ id: "99", n: "Contending Moon" }], theater: [{ id: "3", n: "" }], stygian: [] } };
const read = (path) => readAddress(index, path);

test("known addresses keep the parts that mean something", () => {
  for (const [path, title, to = path] of [
    ["/wiki", "Characters", "/wiki/characters"], ["/wiki/weapons/", "Weapons", "/wiki/weapons"],
    ["/wiki/characters/yae-miko", "Yae Miko"], ["/wiki/characters/yae-miko/talents", "Yae Miko"],
    ["/wiki/characters/yae-miko/nope", "Yae Miko", "/wiki/characters/yae-miko"],
    ["/endgame", "Endgame"], ["/endgame/abyss/99/12", "Spiral Abyss: Contending Moon", "/endgame/abyss/99"], ["/endgame/theater/3", "Imaginarium Theater"],
  ]) assert.deepEqual([read(path).found, read(path).title, read(path).path], [true, title, to], path);
});
test("unknown addresses are not found", () => {
  for (const path of ["/wiki/nope", "/wiki/constructor", "/wiki/characters/nope", "/wiki/weapons/yae-miko", "/endgame/nope", "/endgame/toString/1", "/endgame/abyss/1"]) assert.equal(read(path).found, false, path);
});

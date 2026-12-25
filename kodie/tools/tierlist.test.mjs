// The tier list's portraits stand on their numbers. Run: node --test kodie/tools/tierlist.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

globalThis.location = new URL("http://localhost/"); // config.js reads it
const { placePortraits, placeNames } = await import("../site/tierlist.js");

const R = 22, area = { left: 0, right: 1000, top: 0, bottom: 500 };
const covered = (a, b) => 2 * R - Math.hypot(a.x - b.x, a.y - b.y);

test("portraits that stand free or overlap a little stay on their exact spot", () => {
  const pts = [{ x: 200, y: 100 }, { x: 235, y: 100 }, { x: 210, y: 140 }, { x: 600, y: 300 }];
  assert.deepEqual(placePortraits(pts, pts.map(() => R), 0, 1000), pts);
});

test("portraits on the same spot slide sideways only, so the DPS stays exact", () => {
  const pts = [{ x: 0, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 100 }, { x: 5, y: 110 }, { x: 300, y: 100 }];
  const pos = placePortraits(pts, pts.map(() => R), -30, 1000);
  pos.forEach((p, i) => assert.equal(p.y, pts[i].y));
  assert.deepEqual(pos[4], pts[4]);
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) assert.ok(covered(pos[i], pos[j]) <= 0.34 * 2 * R, `${i} and ${j}`);
});

test("a name leaves the place under its portrait when another portrait stands there", () => {
  const pos = [{ x: 200, y: 100 }, { x: 205, y: 136 }];
  const names = placeNames(pos, [R, R], [60, 40], area);
  assert.ok(names[0].y < 100 - R);
  assert.deepEqual(names[1], { x: 205, y: 136 + R + 7 });
});

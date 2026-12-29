import assert from "node:assert/strict";
import test from "node:test";
import { holds } from "./holds.mjs";

const audit = { kits: ["raiden", "bennett", "kazuha"], open: [{ who: "kazuha", part: "C4", from: 4, why: "missing" }, { who: "bennett", part: "passive 1", from: 0, why: "missing" }] };
const team = (members, more = {}) => ({ dps: { mean: 100 }, explained: [], gate: { verdict: "pass", text: "" }, members: members.map(([key, cons]) => ({ key, cons })), ...more });

test("audited kits and a compared rotation are enough", () => {
  assert.deepEqual(holds(team([["raiden", 0], ["kazuha", 0]]), audit), []);
  assert.deepEqual(holds(team([["raiden", 0]], { gate: { verdict: "no-calc", text: "" } }), audit), []);
});
test("an open question holds the team only from its constellation on", () => {
  assert.equal(holds(team([["kazuha", 3]]), audit).length, 0);
  assert.equal(holds(team([["kazuha", 4]]), audit).length, 1);
  assert.equal(holds(team([["bennett", 0]]), audit).length, 1);
});
test("a kit without an audit, or no audit at all, holds the team", () => {
  assert.equal(holds(team([["klee", 0]]), audit).length, 1);
  assert.equal(holds(team([["raiden", 0]]), null).length, 1);
});
test("the rotation must have been compared, and a difference explained", () => {
  assert.equal(holds(team([["raiden", 0]], { gate: null }), audit).length, 1);
  assert.equal(holds(team([["raiden", 0]], { gate: { verdict: "fail", text: "" } }), audit).length, 1);
  assert.equal(holds(team([["raiden", 0]], { gate: { verdict: "fail", text: "" }, explained: ["shorter loop"] }), audit).length, 0);
});
test("engine teams follow the engine check alone", () => {
  assert.equal(holds(team([["klee", 0]], { gate: null, engineCheck: { dps: 100 } }), audit).length, 0);
  assert.equal(holds(team([["raiden", 0]], { engineCheck: { dps: 98 } }), audit).length, 1);
  assert.equal(holds(team([["raiden", 0]], { engineCheck: { dps: 90 }, steady: { dps: 90 } }), audit).length, 0);
});

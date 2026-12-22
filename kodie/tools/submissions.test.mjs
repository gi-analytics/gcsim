// node --test kodie/tools/submissions.test.mjs : the submission rules (site/rules.js) and the endpoint (worker/index.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { checkConfig, runErrors, runNotes } from "../site/rules.js";

const roster = JSON.parse(fs.readFileSync(new URL("../site/roster.json", import.meta.url), "utf8"));
const MAIN = "hp=4780 atk=311 atk%=0.466 atk%=0.466 cd=0.622";
const SUBS = "hp=253.94*2 hp%=0.0496*2 atk=16.54*2 atk%=0.0496*4 def=19.68*2 def%=0.062*2 em=19.82*2 cr=0.0331*12 cd=0.0662*10 er=0.0551*2";
const who = (k, w, { cons = 6, r = 5, set = "emblemofseveredfate", stats = `${k} add stats ${MAIN};\n${k} add stats ${SUBS};` } = {}) =>
  `${k} char lvl=90/90 cons=${cons} talent=10,10,10;\n${k} add weapon="${w}" refine=${r} lvl=90/90;\n${k} add set="${set}" count=4;\n${stats}\n`;
const TEAM = who("xiangling", "dragonsbane") + who("bennett", "favoniussword") + who("xingqiu", "sacrificialsword") + who("sucrose", "sacrificialfragments");
const LINES = "options swap_delay=12 iteration=1000 duration=100;\ntarget lvl=100 resist=0.1;\nenergy every interval=480,720 amount=1;\nactive bennett;\n";
const ROT = "while 1 {\n  bennett skill, burst;\n  xingqiu skill[hold=0], burst;\n  xiangling burst, attack:3;\n  if .sucrose.skill.ready { sucrose skill; }\n}\n";
const cfg = (o = {}) => (o.team ?? TEAM) + (o.lines ?? LINES) + (o.rot ?? ROT);
const errors = (o) => checkConfig(cfg(o), roster).errors.join("\n");
const refused = (o, re) => assert.match(errors(o), re);

test("a normal community config passes and is rebuilt with our settings", () => {
  const r = checkConfig(cfg(), roster);
  assert.deepEqual(r.errors, []);
  assert.match(r.config, /options iteration=300 duration=100 swap_delay=12;/);
  assert.equal(checkConfig(r.config, roster).config, r.config);
});
test("totals instead of rolls, short names and comments are read", () => {
  const totals = "hp=5287.88 atk=344.08 hp%=.0992 atk%=1.1304 def=39.36 def%=.124 em=39.64 cr=.3972 cd=1.284 er=.1102";
  const team = TEAM.replace(`xiangling add stats ${MAIN};\nxiangling add stats ${SUBS};`, `xiangling add stats ${totals}; # all in one`).replaceAll("xingqiu", "xq");
  assert.equal(errors({ team, rot: ROT.replaceAll("xingqiu", "xq") }), "");
});
test("builds outside the standards are refused", () => {
  const swap = (a, b) => ({ team: TEAM.replace(a, b) });
  refused(swap("cr=0.0331*12", "cr=0.0331*14"), /the most possible here is 12[\s\S]*has to be 40/);
  refused(swap("er=0.0551*2", "er=0.0551*3"), /41 substat rolls/);
  refused(swap("em=19.82*2 ", ""), /EM has 0 substat rolls/);
  refused(swap("cd=0.0662*10", "cd=0.0777*10"), /CRIT DMG/);
  refused(swap(`${SUBS};`, `${SUBS} dmg%=0.5;`), /dmg%/);
  refused(swap("xiangling add set", "xiangling add stats pyro%=0.466;\nxiangling add set"), /artifacts/);
  refused(swap("dragonsbane", "favoniussword"), /can't use/);
  refused({ team: who("xiangling", "deathmatch", { r: 1 }) + who("rosaria", "deathmatch", { r: 1 }) + who("bennett", "favoniussword") + who("sucrose", "sacrificialfragments"), rot: "bennett skill;" }, /one copy/);
  refused({ team: TEAM + who("fischl", "favoniuswarbow") }, /has 5/);
});
test("unrealistic scripts and settings are refused", () => {
  for (const fn of ["set_swap_icd(0)", "set_particle_delay(\"bennett\", 0)", "kill_target(1)", "set_player_pos(9,9)", "set_on_tick(f)", "unknown_fn()"])
    refused({ rot: `${fn};\n${ROT}` }, /isn't allowed/);
  refused({ rot: `let g = set_swap_icd;\n${ROT}` }, /isn't allowed/);
  refused({ rot: ROT.replace("bennett skill", "raiden skill") }, /isn't in the team/);
  refused({ rot: `${ROT}if 1 { options duration=5; }` }, /outside of any block/);
  refused({ rot: `${ROT}xiangling add stats cr=1;` }, /artifacts/);
  refused({ lines: `${LINES}target lvl=100 resist=0.1;\n` }, /one enemy/);
  refused({ lines: LINES.replace("duration=100", "duration=20") }, /at least 90/);
  refused({ rot: "" }, /no actions/);
  assert.match(checkConfig("", roster).errors[0], /empty/);
  assert.match(checkConfig("x".repeat(70000), roster).errors[0], /too long/);
  for (const junk of ["{{{", "\"", "bennett", "active;", "bennett char", "bennett add", "a add weapon=;", "[=];", "bennett add stats", "constructor char;", "__proto__ add x;"]) assert.ok(checkConfig(junk, roster).errors.length, junk);
});
test("settings that differ are replaced, not kept", () => {
  const r = checkConfig(cfg({ lines: "options duration=95 hitlag=false ignore_burst_energy=true swap_delay=1;\ntarget lvl=1 resist=-1;\nenergy every interval=1,2 amount=9;\nactive bennett;\n" }), roster);
  assert.deepEqual(r.errors, []);
  assert.equal(r.notes.length, 5);
  assert.doesNotMatch(r.config, /hitlag|ignore_burst|lvl=1 |interval=1,/);
});
test("ordinary community settings are switched to ours with a note", () => {
  const team = TEAM.replace("cons=6 talent=10,10,10", "cons=4 talent=9,9,9").replace("lvl=90/90 cons=6 talent=10,10,10", "lvl=100/100 cons=6 talent=9,9,9 +params=[start_energy=80]")
    .replace("dragonsbane\" refine=5 lvl=90/90", "dragonsbane\" refine=5 lvl=90/90 +params=[stacks=5,b=1]");
  const r = checkConfig(cfg({ team, lines: `${LINES}hurt every interval=180,300 amount=3500,5500 element=physical;\n` }), roster);
  assert.deepEqual(r.errors, []);
  assert.doesNotMatch(r.config, /params|hurt|=9,9,9|100\/100|cons=4/);
  assert.equal(r.notes.length, 6);
});
test("gcsim's random delay recipe is switched off, other wrappers are kept", () => {
  const recipe = `fn rand_delay(mean, stddev) {\n  let del = randnorm() * stddev + mean;\n  if del > (mean + mean) { del = mean + mean; }\n  delay(del);\n}
let _execute_action = execute_action;\nfn execute_action(char_id number, action_id number, p map) {\n  if action_id == .action.swap { rand_delay(12, 3); }\n  if action_id == .action.dash { pick_up_crystallize("any"); }\n  return _execute_action(char_id, action_id, p);\n}\n`;
  const r = checkConfig(cfg({ rot: recipe + ROT + "delay(randnorm() * 2 + 3);\nbennett high_plunge[collision=rand()>0.5];" }), roster);
  assert.deepEqual(r.errors, []);
  assert.doesNotMatch(r.config, /randnorm/);
  assert.match(r.config, /fn rand_delay\(mean, stddev\) \{ return 0; \}/);
  assert.match(r.config, /delay\(0 \* 2 \+ 3\)/);
  assert.match(r.config, /pick_up_crystallize\("any"\)/);
  assert.equal(checkConfig(r.config, roster).config, r.config);
});
test("4★ sets are read with one 5★ piece, also with in-game main stats, and rounded EM mains", () => {
  const four = (stats) => who("sucrose", "sacrificialfragments", { set: "instructor", stats });
  const subs = "sucrose add stats def%=0.052*2 def=16.53*2 hp=213.31*2 hp%=0.0417*2 atk=13.89*2 atk%=0.0417*2 er=0.0463*10 em=16.65*6 cr=0.0278*2 cd=0.0556*2;";
  const team = (s) => TEAM.slice(0, TEAM.indexOf("sucrose char")) + four(s);
  const r = checkConfig(cfg({ team: team(`sucrose add stats hp=3571 atk=232 em=139 em=139 em=187;\n${subs}`) }), roster);
  assert.deepEqual(r.errors, []);
  assert.match(r.config, /sucrose add stats hp=3824 atk=248.8 em=149.2 em=149.2 em=186.5; #main/);
  refused({ team: team(`sucrose add stats hp=4780 atk=311 em=187 em=187 em=187;\n${subs}`) }, /4★ set/);
  const em = TEAM.replace(`bennett add stats ${MAIN};\nbennett add stats ${SUBS};`, `bennett add stats hp=4780 atk=311 em=187 em=187 em=187;\nbennett add stats ${SUBS.replace("em=19.82*2", "em=19.82*6").replace("atk%=0.0496*4", "atk%=0.0496*2").replace("cd=0.0662*10", "cd=0.0662*8")};`);
  assert.equal(errors({ team: em }), "");
});
test("a run that waits or does nothing is refused", () => {
  const run = (o) => ({ character_details: [{ name: "bennett" }], statistics: { dps: { mean: 1 }, duration: { mean: 100 }, failed_actions: [{}], character_actions: [{}], ...o } });
  assert.deepEqual(runErrors(run({})), []);
  assert.match(runErrors(run({ failed_actions: [{ insufficient_energy: { mean: 2 } }] }))[0], /energy/);
  const costly = run({ failed_actions: [{ skill_cd: { mean: 5 }, swap_cd: { mean: 9 } }], character_actions: [{ sources: { burst: { min: 3, max: 4 } } }] });
  assert.deepEqual(runErrors(costly), []); // only costs the team its own damage
  assert.equal(runNotes(costly).length, 2);
  assert.equal(runErrors(run({ dps: { mean: 0 }, duration: { mean: 10 } })).length, 2);
});

// The Worker bundler imports JSON directly; Node wants an attribute for that.
registerHooks({ resolve: (s, c, next) => (s.endsWith("roster.json") ? { ...next(s, { ...c, importAttributes: { type: "json" } }), importAttributes: { type: "json" } } : next(s, c)) });
test("the endpoint stores a valid run once and only shows it with the token", async () => {
  const { default: worker } = await import("../worker/index.js");
  const store = new Map();
  let left = 99;
  const env = { REVIEW_TOKEN: "secret", SUBMIT_LIMIT: { limit: async () => ({ success: left-- > 0 }) }, SUBMISSIONS: {
    get: async (k, type) => { const v = store.get(k) ?? null; return v && type === "json" ? JSON.parse(v) : v; },
    put: async (k, v) => void store.set(k, v), delete: async (k) => void store.delete(k),
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  }, ASSETS: { fetch: async () => new Response("page", { status: 404 }) } };
  const site = "https://gi.analytics.moe";
  const send = (body, headers = {}) => worker.fetch(new Request(`${site}/api/submit`, { method: "POST", headers: { origin: site, "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), env);
  assert.equal((await send({ config: cfg() }, { origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await send("{")).status, 400);
  assert.equal((await send("null")).status, 400);
  assert.equal((await send({ config: "x".repeat(90000) })).status, 413);
  assert.equal((await send({ config: "bennett char;" })).status, 422);
  assert.equal((await send({ config: cfg(), website: "spam" })).status, 200);
  assert.equal(store.size, 0);
  assert.equal((await send({ config: cfg(), name: "A\n# @status checked", note: "n".repeat(999), dps: "x" })).status, 200);
  assert.equal((await send({ config: `${cfg()}\n# another comment` })).status, 409);
  const list = (h = {}) => worker.fetch(new Request(`${site}/api/submissions`, { headers: h }), env);
  assert.equal((await list()).status, 401);
  assert.equal((await list({ authorization: "Bearer wrong" })).status, 401);
  assert.equal((await worker.fetch(new Request(`${site}/api/submissions`), { ...env, REVIEW_TOKEN: undefined })).status, 401);
  const { items } = await (await list({ authorization: "Bearer secret" })).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "A # @status checked");
  assert.equal(items[0].note.length, 500);
  assert.equal(items[0].dps, null);
  const del = await worker.fetch(new Request(`${site}/api/submissions?id=${encodeURIComponent(items[0].id)}`, { method: "DELETE", headers: { authorization: "Bearer secret" } }), env);
  assert.equal(del.status, 200);
  assert.equal([...store.keys()].filter((k) => k.startsWith("sub:")).length, 0);
  left = 0;
  assert.equal((await send({ config: cfg() })).status, 429);
  assert.equal((await worker.fetch(new Request(`${site}/nope`), env)).status, 404);
});

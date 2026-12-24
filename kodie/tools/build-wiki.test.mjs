// node --test kodie/tools/build-wiki.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { abyss, character, clean, enemy, fill, monthAfter, plainStat, slug, stygian, stygianEnd, theater, traits, wanted, weapon } from "./build-wiki.mjs";

test("game text becomes {kind|text}, and nothing raw is left", () => {
  assert.equal(clean("<color=#FFD780FF>Normal Attack</color>\\nDeals <color=#FFACFFFF>Electro DMG</color>."), "{h|Normal Attack}\nDeals {electro|Electro DMG}.");
  assert.equal(clean("ATK is increased by <color=#99FFFFFF>28%</color>, dealing <color=#99FFFFFF>Cryo DMG</color>"), "ATK is increased by {n|28%}, dealing {cryo|Cryo DMG}");
  assert.equal(clean("#{LAYOUT_MOBILE#Tap}{LAYOUT_PC#Press}{LAYOUT_PS#Press} to enter {LINK#N1}Nightsoul's Blessing{/LINK}"), "Press to enter Nightsoul's Blessing");
  assert.equal(clean("Heals.\\n\\n<i>Some flavour text.</i>"), "Heals.");
  assert.equal(clean("<color=#FFD780FF>never closed"), "never closed");
  assert.throws(() => clean("{NEW_CODE#1} text"), /unknown code/);
  assert.throws(() => clean("<b>text</b>"), /unknown tag/);
  assert.throws(() => clean("<color=#123456FF>text</color>"), /unknown text colour/);
});

test("talent numbers are written as in the game", () => {
  assert.equal(fill("{param1:F1P}", [0.842011]), "84.2%");
  assert.equal(fill("{param1:P}/{param2:P}", [2.948, 3.6822]), "295%/368%");
  assert.equal(fill("{param1:F1}s", [10]), "10s");
  assert.equal(fill("{param1:F2P} ATK+{param2:I}/s", [0.0452, 387.6]), "4.52% ATK+388/s");
  assert.throws(() => fill("{param1:X}", [1]), /unknown number format/);
});

test("names make readable addresses", () => {
  assert.equal(slug("Yumemizuki Mizuki"), "yumemizuki-mizuki");
  assert.equal(slug("\"Ultimate Overlord's Mega Magic Sword\""), "ultimate-overlords-mega-magic-sword");
  assert.equal(slug("Traveler (Anemo)"), "traveler-anemo");
});

// Values of the game's own files; the expected ones are what the game shows at level 90.
const flat = (v) => Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, v]));
test("Varesa at level 90: 12,699 HP, 356 ATK, 782 DEF, 24.2% CRIT Rate with her ascension bonus", () => {
  const up = { fight_prop_base_hp: 4059.6965, fight_prop_base_defense: 249.8769, fight_prop_base_attack: 113.922714, fight_prop_critical: 0.192 };
  const talent = { name: "x", desc: "", promote: { 0: { level: 1, desc: ["DMG|{param1:P}", ""], param: [1] } } };
  const c = character({ name: "Varesa", chara_info: { region: "ASSOC_TYPE_NATLAN" }, base_hp: 988.59283, base_atk: 27.7438, base_def: 60.84711, crit_rate: 0.05, crit_dmg: 0.5, elemental_mastery: 0,
    stats_modifier: { hp: flat(8.739), atk: flat(8.739), def: flat(8.739), ascension: Array(6).fill(up) }, skills: [talent, talent, talent],
    passives: [{ unlock: 1, name: "A", desc: "old", special_desc: "new" }, { unlock: 0, name: "", desc: "" }], constellations: [{ name: "B", desc: "same" }] });
  assert.deepEqual(c.passives, [{ u: "A1", n: "A", d: "new", base: "old" }]); // the upgraded text first, blank entries left out
  assert.deepEqual(c.cons, [{ n: "B", d: "same" }]);
  assert.deepEqual(c.stats.find(([l]) => l === "90/90"), ["90/90", 12699, 356, 782, "0", "24.2%", "50%", "100%"]);
  assert.deepEqual(c.names, ["HP", "ATK", "DEF", "Elemental Mastery", "CRIT Rate", "CRIT DMG", "Energy Recharge"]);
  assert.deepEqual(c.bonus, ["CRIT Rate", "19.2%"]);
  assert.equal(c.region, "Natlan");
  assert.deepEqual(c.talents[0].r, [["DMG", "100%"]]);
});

test("Vivid Notions at level 90: 674 ATK, 44.1% CRIT DMG; one text per refinement", () => {
  const w = weapon({ stats_modifier: { atk: { base: 47.537, levels: flat(10.258) }, fight_prop_critical_hurt: { base: 0.096, levels: flat(4.594) } },
    ascension: Object.fromEntries([1, 2, 3, 4, 5, 6].map((a) => [a, { fight_prop_base_attack: 186.7 }])), refinement: { 1: { name: "P", desc: "a" }, 2: { name: "P", desc: "b" } } });
  assert.deepEqual(w.stats.at(-1), ["90/90", 674, "44.1%"]);
  assert.deepEqual(w.texts, ["a", "b"]);
});

test("a 2-piece bonus that is only a stat is named by it", () => {
  assert.deepEqual(["ATK +18%.", "Increases Elemental Mastery by 80.", "Cryo DMG Bonus +15%", "Gain a 15% Geo DMG Bonus.", "Plunging Attack DMG increased by 25%.", "Physical DMG is increased by 25%.", "Physical DMG +25%", "Increases Elemental Skill DMG by 20%.", "Character Healing Effectiveness +15%", "Max HP increased by 1,000."].map(plainStat),
    ["ATK +18%", "EM +80", "Cryo DMG +15%", "Geo DMG +15%", "Plunging Attack DMG +25%", "Physical DMG +25%", "Physical DMG +25%", "Skill DMG +20%", "Healing Bonus +15%", "HP +1,000"]);
  assert.deepEqual([undefined, "While the equipping character is in Nightsoul's Blessing and is on the field, their DMG dealt is increased by 15%.", "When a nearby party member triggers a Nightsoul Burst, the equipping character regenerates 6 Elemental Energy."].map(plainStat), [null, null, null]);
});

test("enemies list each resistance set once, the Archive entry first", () => {
  const res = (v) => ({ fire: v, water: 0.1, grass: 0.1, elec: 0.1, wind: 0.1, ice: 0.1, rock: 0.1, physical: 0.1 });
  const prop = [{ type: "FIGHT_PROP_BASE_HP", grow_curve: "GROW_CURVE_HP_2" }, { type: "FIGHT_PROP_BASE_ATTACK", grow_curve: "GROW_CURVE_ATTACK_2" }, { type: "FIGHT_PROP_BASE_DEFENSE" }];
  const e = enemy({ child: { 1: { sub_hurt: res(0.5), base: { hp: 1, atk: 1, def: 1 }, prop }, 2: { sub_hurt: res(0.1), base: { hp: 9, atk: 9, def: 9 }, prop }, 3: { sub_hurt: res(0.5), base: { hp: 1, atk: 1, def: 1 }, prop } } }, "2");
  assert.deepEqual(e.res.map((r) => r[0]), [10, 50]);
  assert.deepEqual(e.base, [9, 9, 9]);
  assert.deepEqual(e.curve, ["HP_2", "ATTACK_2", ""]);
});

test("an Abyss goal the page can't name stops the build", () => {
  const floor = (type) => ({ leyline: { desc: "" }, floor: { 12: { buff: [], room: { 1: { level: 95, type, cond: [[2, 180]], first: [], second: [] } } } } });
  assert.equal(abyss(floor("TOWER_COND_CHALLENGE_LEFT_TIME_MORE_THAN"), () => ({})).floors[0].rooms[0].goal, "time");
  assert.throws(() => abyss(floor("SOMETHING_NEW"), () => ({})), /unknown Abyss goal/);
});

test("endgame enemies list the resistances that are not 10%, and DEF at their level", () => {
  const t = traits({ sub_hurt: { fire: 0.1, water: 0.7, grass: 0.1, elec: 0.1, wind: 0.7, ice: 0.1, rock: 0.1, physical: 0 }, base: { def: 500 }, prop: [{ type: "FIGHT_PROP_BASE_DEFENSE", grow_curve: "GROW_CURVE_DEFENSE" }] }, 90);
  assert.deepEqual(t, { def: 950, res: [["hydro", 70], ["anemo", 70], ["physical", 0]] });
});

test("Stygian recommendations name the elements", () => {
  assert.deepEqual(wanted(["{SPRITE_PRESET#11022} Reactions | {SPRITE_PRESET#11001} Characters", "{SPRITE_PRESET#11007} characters"]), ["cryo", "dendro"]);
  assert.deepEqual(wanted(undefined), []);
});

test("Theater and Stygian enemies have the level the game shows, one above the file", () => {
  const seen = [], foe = (m, lv) => { seen.push(lv); return {}; };
  const t = theater({ avatar_config: { element_list: [], buff_avatar_list: [], invite_avatar_list: [] }, difficulty_config: { 1: { minimum_avatar_level: 60, room: { 3: { monster_level: 79, desc: "", monster_preview_list: [{}] } } } } }, foe, String);
  assert.equal(t.modes[0].rooms[0].lv, 80); // Easy, Act 3
  const s = stygian({ level: { 6: { difficulty_config: { name: "Dire" }, monster_level: 109, level_config: { 1: { name: "x", icon: "y", desc: "", monster_buff_name_list: [], monster_buff_desc_list: [] } } } } }, foe);
  assert.equal(s.modes[0].lv, 110);
  assert.deepEqual(seen, [80, 110]);
});

test("Stygian HP: base HP at the level times the difficulty, equal to the published numbers to seven digits", () => {
  const foe = (m, lv, hp) => ({ id: m.id, hp: Math.round(hp ?? 0) }), boss = { 1: { name: "x", icon: "y", desc: "", monster_buff_name_list: [], monster_buff_desc_list: [] } };
  const levels = Object.fromEntries([["Normal", 39], ["Hard", 89], ["Menacing", 99], ["Fearless", 104], ["Dire", 109]].map(([name, lv], i) => [i, { difficulty_config: { name }, monster_level: lv, level_config: boss }]));
  const hp = (row, base) => Object.fromEntries(stygian({ level: levels }, foe, [row], () => base).modes.map((m) => [m.n, m.bosses[0].hp]));
  const close = (a, b) => { for (const [k, v] of Object.entries(b)) assert.ok(Math.abs(a[k] - v) <= Math.max(1, v * 3e-7), `${k}: ${a[k]} / ${v}`); };
  close(hp(["a", 6.1, 10.6], 431.90787), { Dire: 23658108, Fearless: 12437830, Menacing: 7053480, Hard: 1415539, Normal: 0 }); // Lord of the Hidden Depths, January 2026
  close(hp(["b", 5.1, 10.5], 318.10358), { Dire: 17260005, Fearless: 7658830, Menacing: 5194944, Hard: 1042557, Normal: 0 }); // Hydro Tulpa, June 2025
  close(hp(["d", 5.6, 11.1], 305.21487), { Dire: 17506995, Fearless: 8068956, Normal: 0 }); // Veteran Wind Operative, August 2026
  assert.deepEqual(hp(["e"], 1), { Dire: 0, Fearless: 0, Menacing: 0, Hard: 0, Normal: 0 }); // boss known, HP not
  assert.deepEqual(hp([], 1), { Dire: 0, Fearless: 0, Menacing: 0, Hard: 0, Normal: 0 }); // a season nobody has looked at yet
  const ids = (row) => stygian({ level: levels }, foe, [row], () => 1).modes.map((m) => m.bosses[0].id);
  assert.deepEqual(ids(["c", 6, 11.6, 1]), ["c", "c", undefined, undefined, undefined]); // other resistances on the easier ones
});

test("Theater HP: HP at the level times the act's multiplier, on Visionary and Lunar only", () => {
  const act = (lv, n = 1) => ({ monster_level: lv, desc: "", monster_preview_list: Array.from({ length: n }, () => ({ id: "x" })) }), mode = { minimum_avatar_level: 70, room: { 3: act(89), 6: act(91, 2), 8: act(94) } };
  const t = theater({ avatar_config: { element_list: [], buff_avatar_list: [], invite_avatar_list: [] }, difficulty_config: { 1: mode, 2: mode, 3: mode, 4: mode, 5: mode } }, (m, lv, hp) => Math.round(hp), String, { 3: 2.1, 6: 3 }, (id, lv) => (lv === 90 ? 563924.4 : 100));
  assert.deepEqual(t.modes.map((m) => [m.n, ...m.rooms.map((r) => r.m[0])]), [["Lunar", 1184241, 300, 0], ["Visionary", 1184241, 300, 0], ["Hard", 0, 0, 0], ["Normal", 0, 0, 0], ["Easy", 0, 0, 0]]); // Act 3, May 2025
  const old = theater({ avatar_config: { element_list: [], buff_avatar_list: [], invite_avatar_list: [] }, difficulty_config: { 1: mode, 2: mode, 3: mode } }, (m, lv, hp) => Math.round(hp), String, { 3: 2 }, () => 100);
  assert.deepEqual(old.modes.map((m) => [m.n, m.rooms[0].m[0]]), [["Hard", 200], ["Normal", 0], ["Easy", 0]]);
});

test("a Stygian season closes 34 days after it opens", () => {
  assert.equal(stygianEnd("2025-06-25 10:00:00"), "2025-07-29 03:59:59");
  assert.equal(stygianEnd("2025-12-10 10:00:00"), "2026-01-13 03:59:59");
  assert.equal(stygianEnd("2026-12-23 10:00:00"), "2027-01-26 03:59:59");
});

test("undated Theater seasons are the months after the last dated one", () => {
  assert.equal(monthAfter("2027-02-01 03:59:59", 0), "February 2027");
  assert.equal(monthAfter("2027-12-01 03:59:59", 1), "January 2028");
  assert.equal(monthAfter("2027-02-16 03:59:59", 0), "");
});

test("a guest nobody knows is kept, not dropped", () => {
  const t = theater({ avatar_config: { element_list: [2], buff_avatar_list: [{ id: 1, desc: "" }], invite_avatar_list: [1, 999] }, difficulty_config: {} }, () => ({}), (id) => (id === 1 ? "venti" : "?"));
  assert.deepEqual(t.guest, ["venti", "?"]);
});

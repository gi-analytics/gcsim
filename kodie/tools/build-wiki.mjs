// Builds the wiki's data from Nanoka's game data (gi.nanoka.cc) into kodie/wiki/ (gitignored): index.json, one JSON per
// character (c/), weapon (w/), artifact set (s/), enemy (e/) and endgame season (g/), and enemy growth (curves.json).
//   node kodie/tools/build-wiki.mjs              fetch what the cache is missing, then build
//   node kodie/tools/build-wiki.mjs --offline    build from the cache only
//   node kodie/tools/build-wiki.mjs --refresh    fetch everything again (a hotfix can change a version in place)
//   --cache <dir>  --out <dir>                   defaults: kodie/cache/wiki, kodie/wiki
// Live numbers come from the live build. Entries only the beta build has are added and marked beta; a live character,
// weapon or set the beta changes keeps its live page and gets a second file, <slug>.beta.json.
// Pictures come from wiki-art.py, which writes art.json; upload with upload-r2.mjs --prefix wiki/ (see DEPLOY.md).
// Unknown markup, stats or number formats stop the build instead of reaching a page.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CDN = "https://static.nanoka.cc";
const FACES = JSON.parse(fs.readFileSync(path.join(here, "wiki-faces.json"), "utf8")); // where the face is in each splash, as fractions; the headers follow it
const FORMS = JSON.parse(fs.readFileSync(path.join(here, "wiki-forms.json"), "utf8")); // versions of enemies for endgame that are not in the enemy list: resistances and base stats by monster id, from the game's enemy table
// Stygian bosses per season, in battlefield order: [monster id, HP multiplier on Fearless, on Dire, 1 if the easier versions have other resistances].
// Only the id: the HP of that season is not known yet.
const STYGIAN = JSON.parse(fs.readFileSync(path.join(here, "wiki-stygian.json"), "utf8"));
// Theater bosses per season: {act: HP multiplier on the hardest modes}, where guides published the HP.
const THEATER_HP = JSON.parse(fs.readFileSync(path.join(here, "wiki-theater.json"), "utf8"));
const CURVES = JSON.parse(fs.readFileSync(path.join(here, "wiki-curves.json"), "utf8")); // enemy stat growth, levels 1-120
const KINDS = ["character", "weapon", "artifact", "monster", "tower", "rolecombat", "leyline"];

// ---------- text ----------
export const slug = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’".]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const TINT = { FF9999: "pyro", "80C0FF": "hydro", "80FFD7": "anemo", FFACFF: "electro", "99FF88": "dendro", FFE699: "geo",
  FFD780: "h", F39001: "h", F39000: "h", FF5E41: "h", D3BC8E: "h", FFFFFF: "" };
// The game marks both Cryo and plain values with 99FFFF.
const tint = (hex, inner) => {
  if (hex === "99FFFF") return /^[+-]?\d/.test(inner) ? "n" : /cryo|froz|frost|ice|melt|supercond/i.test(inner) ? "cryo" : "h";
  if (!(hex in TINT)) throw new Error(`unknown text colour ${hex}: ${inner.slice(0, 60)}`);
  return TINT[hex];
};
// Game markup -> {kind|text}, which the page turns into spans after escaping. Flavour paragraphs (<i>) are left out.
export function clean(src) {
  if (!src) return "";
  let s = String(src).replace(/^#/, "").replace(/\\n/g, "\n").replace(/<<color/g, "<color")
    .replace(/\{LAYOUT_PC#([^}]*)\}/g, "$1").replace(/\{LAYOUT_(?:MOBILE|PS)#[^}]*\}/g, "")
    .replace(/\{LINK#[^}]*\}|\{\/LINK\}|\{TIMEZONE\}|\{SPRITE_PRESET#\d+\}/g, "")
    .replace(/(^|\n)<i>[\s\S]*?<\/i>(?=\n|$)/g, "$1").replace(/<\/?i>/g, "");
  if (/[{}]/.test(s)) throw new Error(`unknown code in text: ${s.match(/.{0,30}[{}].{0,40}/)[0]}`);
  for (let i = 0; i < 4 && /<color/i.test(s); i++) {
    s = s.replace(/<color=#([0-9a-f]{6})(?:[0-9a-f]{2})?>((?:(?!<color)[\s\S])*?)<\/color>/gi, (_, hex, inner) => {
      const kind = tint(hex.toUpperCase(), inner), t = inner.trim();
      return kind && t ? inner.replace(t, () => `{${kind}|${t}}`) : inner;
    });
  }
  s = s.replace(/<\/?color[^>]*>/gi, ""); // the game's own unclosed tags
  if (/<\/?[a-z]/i.test(s)) throw new Error(`unknown tag in text: ${s.match(/<\/?[a-z][^>]{0,40}/i)[0]}`);
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------- numbers ----------
const trim = (v, d) => String(+(v + Number.EPSILON).toFixed(d));
const FORMAT = { I: (v) => trim(v, 0), F1: (v) => trim(v, 1), F2: (v) => trim(v, 2), P: (v) => trim(v * 100, 0) + "%", F1P: (v) => trim(v * 100, 1) + "%", F2P: (v) => trim(v * 100, 2) + "%" };
export const fill = (tpl, params) => tpl.replace(/\{param(\d+):([^}]*)\}/g, (_, i, f) => {
  if (!FORMAT[f]) throw new Error(`unknown number format ${f} in ${tpl}`);
  return FORMAT[f](params[i - 1]);
});
const share = (v) => trim(v * 100, 1) + "%";
const PROP = {
  hp_percent: ["HP%", share], attack_percent: ["ATK%", share], defense_percent: ["DEF%", share], critical: ["CRIT Rate", share],
  critical_hurt: ["CRIT DMG", share], charge_efficiency: ["Energy Recharge", share], element_mastery: ["Elemental Mastery", (v) => trim(v, 0)],
  heal_add: ["Healing Bonus", share], physical_add_hurt: ["Physical DMG", share], fire_add_hurt: ["Pyro DMG", share], water_add_hurt: ["Hydro DMG", share],
  grass_add_hurt: ["Dendro DMG", share], elec_add_hurt: ["Electro DMG", share], wind_add_hurt: ["Anemo DMG", share], ice_add_hurt: ["Cryo DMG", share], rock_add_hurt: ["Geo DMG", share],
};
const prop = (k) => PROP[k.toLowerCase().replace(/^fight_prop_/, "")] ?? (() => { throw new Error(`unknown stat ${k}`); })();
// [level, ascension] pairs the pages offer. Weapons stop at 90.
const STEPS = [[1, 0], [20, 0], [20, 1], [40, 1], [40, 2], [50, 2], [50, 3], [60, 3], [60, 4], [70, 4], [70, 5], [80, 5], [80, 6], [90, 6], [95, 6], [100, 6]];
const CAPS = [20, 40, 50, 60, 70, 80, 90];
const stepName = ([lv, asc]) => (lv > 90 ? `${lv}` : `${lv}/${CAPS[asc]}`);

// ---------- entries ----------
const WEAPON = { WEAPON_SWORD_ONE_HAND: "sword", WEAPON_CLAYMORE: "claymore", WEAPON_POLE: "polearm", WEAPON_CATALYST: "catalyst", WEAPON_BOW: "bow" };
const RARITY = { QUALITY_ORANGE: 5, QUALITY_ORANGE_SP: 5, QUALITY_PURPLE: 4 };
const DISPLAY = { Anastasya: "Tsaritsa" }; // the name the rest of the site uses
const REGION = { MONDSTADT: "Mondstadt", LIYUE: "Liyue", INAZUMA: "Inazuma", SUMERU: "Sumeru", FONTAINE: "Fontaine", NATLAN: "Natlan", NODKRAI: "Nod-Krai", SNEZHNAYA: "Snezhnaya", FATUI: "Snezhnaya" };

export function character(c) {
  const mod = c.stats_modifier, asc = mod.ascension;
  const bonusKey = Object.keys(asc[5]).find((k) => !/base_(hp|attack|defense)$/.test(k));
  const [bonus, show] = prop(bonusKey);
  // What every character has besides HP, ATK and DEF; the ascension stat adds to one of these or gets its own column.
  const flat = [["Elemental Mastery", c.elemental_mastery, (v) => trim(v, 0)], ["CRIT Rate", c.crit_rate, share], ["CRIT DMG", c.crit_dmg, share], ["Energy Recharge", 1, share]];
  const own = !flat.some(([name]) => name === bonus);
  const at = ([lv, a]) => {
    const up = a ? asc[a - 1] : {}, v = (base, m, k) => Math.round(base * m[lv] + (up[k] ?? 0));
    return [stepName([lv, a]), v(c.base_hp, mod.hp, "fight_prop_base_hp"), v(c.base_atk, mod.atk, "fight_prop_base_attack"), v(c.base_def, mod.def, "fight_prop_base_defense"),
      ...flat.map(([name, base, write]) => write(base + (name === bonus ? up[bonusKey] ?? 0 : 0))), ...(own ? [show(up[bonusKey] ?? 0)] : [])];
  };
  const kinds = c.skills.length === 4 ? ["Normal Attack", "Elemental Skill", "Alternate Sprint", "Elemental Burst"] : ["Normal Attack", "Elemental Skill", "Elemental Burst"];
  if (c.skills.length !== kinds.length) throw new Error(`${c.name}: ${c.skills.length} talents`);
  const talents = c.skills.map((s, i) => {
    const levels = Object.values(s.promote).sort((a, b) => a.level - b.level);
    const rows = levels[0].desc.map((d, r) => [d.split("|")[0], levels.map((l) => fill(l.desc[r].split("|").slice(1).join("|"), l.param))]).filter(([label]) => label);
    return { t: kinds[i], n: s.name, d: clean(s.desc), r: rows.map(([l, v]) => [clean(l), new Set(v).size === 1 ? v[0] : v]), lv: levels.length };
  });
  const when = { 1: "A1", 4: "A4" };
  // Characters with an upgraded kit have a second, complete text (special_desc) for some passives and constellations. It is the one
  // shown; the original stays as `base`.
  const both = (p) => ({ d: clean(p.special_desc || p.desc), ...(p.special_desc ? { base: clean(p.desc) } : {}) });
  return {
    title: c.chara_info.title || "", region: REGION[(c.chara_info.region || "").replace(/^ASSOC_TYPE_/, "")] ?? "", con: c.chara_info.constellation || "",
    names: ["HP", "ATK", "DEF", ...flat.map(([name]) => name), ...(own ? [bonus] : [])], bonus: [bonus, show(asc[5][bonusKey])], stats: STEPS.map(at), talents,
    passives: c.passives.filter((p) => p.name || p.desc).map((p) => ({ u: when[p.unlock] ?? "", n: p.name, ...both(p) })).sort((a, b) => (b.u ? 1 : 0) - (a.u ? 1 : 0) || a.u.localeCompare(b.u)),
    cons: c.constellations.map((p) => ({ n: p.name, ...both(p) })),
  };
}
export function weapon(w) {
  const mod = w.stats_modifier, subKey = Object.keys(mod).find((k) => k !== "atk"), [sub, show] = subKey ? prop(subKey) : ["", () => ""];
  const at = ([lv, a]) => [stepName([lv, a]), Math.round(mod.atk.base * mod.atk.levels[lv] + (a ? w.ascension[a].fight_prop_base_attack ?? 0 : 0)), subKey ? show(mod[subKey].base * mod[subKey].levels[lv]) : ""];
  const ref = Object.values(w.refinement ?? {});
  return { desc: clean(w.desc), sub, stats: STEPS.filter(([lv]) => lv <= 90).map(at), passive: ref[0]?.name ?? "", texts: ref.map((r) => clean(r.desc)) };
}
const SLOTS = [["equip_bracer", "Flower"], ["equip_necklace", "Feather"], ["equip_shoes", "Sands"], ["equip_ring", "Goblet"], ["equip_dress", "Circlet"]];
export function artifact(a, pic) {
  return { fx: a.affix.map((x, i) => [a.need[i], clean(x.desc)]), parts: SLOTS.filter(([k]) => a.parts[k]).map(([k, slot]) => [slot, a.parts[k].name, pic(a.parts[k].icon)]) };
}
// A 2-piece bonus that is only a stat, in short: "ATK +18%". Any set that gives it will do, so a pair is named by it. Null for one that does more.
export function plainStat(text) {
  const t = (text ?? "").trim().replace(/\.$/, ""), m = t.match(/^Gain a ([\d.]+%) (.+?) Bonus$/) ?? t.match(/^Increases ([^.]+?) by ([\d,.]+%?)$/) ?? t.match(/^([^.]+?) (?:is )?increased by ([\d,.]+%?)$/) ?? t.match(/^([^.]+?) \+([\d,.]+%?)$/);
  if (!m || /Nightsoul|while|when/i.test(t)) return null;
  const [name, value] = /^Gain/.test(t) ? [m[2], m[1]] : [m[1], m[2]];
  return `${name.replace(/ DMG Bonus$/, " DMG").replace("Character Healing Effectiveness", "Healing Bonus").replace("Elemental Mastery", "EM").replace(/^Elemental (Skill|Burst)/, "$1").replace(/^incoming healing$/, "Incoming Healing").replace(/^Max /, "")} +${value}`;
}
const RES = ["fire", "water", "grass", "elec", "wind", "ice", "rock", "physical"];
const CODEX = { ELEMENTAL: "Elemental", HILICHURL: "Hilichurl", ABYSS: "Abyss", FATUI: "Fatui", AUTOMATRON: "Automaton", HUMAN: "Human", BEAST: "Mystical Beast", BOSS: "Boss" };
export function enemy(m, id) {
  const forms = Object.entries(m.child), main = m.child[id] ?? forms[0][1];
  const res = (x) => RES.map((k) => Math.round((x.sub_hurt[k] ?? 0) * 1000) / 10);
  const seen = new Set(), rows = [main, ...forms.map(([, x]) => x)].map(res).filter((r) => { const k = r.join(); return seen.has(k) ? false : seen.add(k); });
  const curve = Object.fromEntries(main.prop.map((p) => [p.type, (p.grow_curve ?? "").replace("GROW_CURVE_", "")])); // "" = the same at every level
  return { base: [main.base.hp, main.base.atk, main.base.def], curve: [curve.FIGHT_PROP_BASE_HP, curve.FIGHT_PROP_BASE_ATTACK, curve.FIGHT_PROP_BASE_DEFENSE], res: rows };
}

// ---------- endgame ----------
const EL_OF = { fire: "pyro", water: "hydro", grass: "dendro", elec: "electro", wind: "anemo", ice: "cryo", rock: "geo", physical: "physical" };
// One enemy form at a level: DEF, and every resistance that is not the usual 10%.
export function traits(form, lv) {
  const grow = form.prop.find((p) => p.type === "FIGHT_PROP_BASE_DEFENSE")?.grow_curve?.replace("GROW_CURVE_", "");
  return { def: Math.round(form.base.def * (CURVES[grow]?.[lv - 1] ?? 1)), res: RES.map((k) => [EL_OF[k], Math.round((form.sub_hurt[k] ?? 0) * 1000) / 10]).filter(([, v]) => v !== 10) };
}
// The icons in front of "characters" in a Stygian recommendation, in the order of the game's card ids.
const ICON_EL = { 11001: "cryo", 11002: "hydro", 11003: "pyro", 11004: "electro", 11005: "anemo", 11006: "geo", 11007: "dendro" };
export const wanted = (list) => [...new Set((list ?? []).flatMap((s) => [...s.matchAll(/SPRITE_PRESET#(\d+)/g)].map((m) => ICON_EL[m[1]])).filter(Boolean))];
// A live season's dates are begin/end of the live file. Seasons only the beta has carry the test server's dates, so they get
// none. The beta file repeats the real dates of live seasons as live_begin/live_end, which checks them.
const dates = (x, next, note) => {
  if (next?.live_begin && (next.live_begin !== x.begin || next.live_end !== x.end)) note(`dates differ: ${x.en || ""} ${x.begin} / ${next.live_begin}`);
  return { start: x.begin, end: x.end };
};
// Stygian Onslaught closes 34 days after it opens, at 04:00 (every season so far). Its end in the file is when the next one opens.
export function stygianEnd(begin) {
  const [y, m, d] = begin.slice(0, 10).split("-").map(Number);
  return `${new Date(Date.UTC(y, m - 1, d + 34)).toISOString().slice(0, 10)} 03:59:59`;
}
// The files give Theater and Stygian enemies one level less than the game shows. Abyss levels are as shown.
const shownLevel = (x) => x.monster_level + 1;
const TIME = "TOWER_COND_CHALLENGE_LEFT_TIME_MORE_THAN", LEFT = "TOWER_COND_LEFT_HP_GREATER_THAN";
export function abyss(t, foe) {
  return {
    text: clean(t.leyline.desc),
    floors: Object.entries(t.floor).map(([f, x]) => ({
      f: Number(f), buffs: x.buff.map(clean), halves: [clean(x.first_half_buff), clean(x.second_half_buff)],
      rooms: Object.values(x.room).map((r) => {
        if (r.type !== TIME && r.type !== LEFT) throw new Error(`unknown Abyss goal ${r.type}`);
        return { lv: r.level, goal: r.type === TIME ? "time" : "hp", stars: r.cond.map((c) => c.at(-1)), a: r.first.map((m) => foe(m, r.level, m.hp)), b: (r.second ?? []).map((m) => foe(m, r.level, m.hp)) };
      }),
    })).sort((a, b) => b.f - a.f),
  };
}
const THEATER = ["Easy", "Normal", "Hard", "Visionary", "Lunar"], EL = { 2: "pyro", 3: "hydro", 4: "dendro", 5: "electro", 6: "cryo", 7: "anemo", 8: "geo" };
// HP = the boss's HP at its level times the season's multiplier for that act, always whole tenths. Visionary and Lunar use the same fights;
// the first two seasons ended at Hard.
export function theater(t, foe, who, known = {}, hpAt = () => 0) {
  const a = t.avatar_config, diff = Object.values(t.difficulty_config);
  if (diff.length > THEATER.length) throw new Error("unknown Theater difficulty");
  const hardest = diff.length > 3 ? ["Visionary", "Lunar"] : ["Hard"];
  const room = (mode) => ([n, r]) => ({ n: Number(n), lv: shownLevel(r), t: r.title ?? "", d: clean(r.desc), m: (r.monster_preview_list ?? []).map((m) => foe(m, shownLevel(r), known[n] && hardest.includes(mode) ? hpAt(m.id, shownLevel(r)) * known[n] : 0)) });
  return {
    el: a.element_list.filter(Boolean).map((e) => EL[e] ?? (() => { throw new Error(`unknown Theater element ${e}`); })()),
    open: a.buff_avatar_list.map((x) => who(x.id)), bonus: clean(a.buff_avatar_list[0]?.desc), guest: a.invite_avatar_list.map(who),
    modes: diff.map((d, i) => ({ n: THEATER[i], min: d.minimum_avatar_level, rooms: Object.entries(d.room).map(room(THEATER[i])), arcana: Object.entries(d.hard_room ?? {}).map(room()) })).reverse(),
  };
}
// Stygian HP = the enemy's base HP grown to its level, times the difficulty. Hard and Menacing are the same for every boss, Fearless and
// Dire are set per boss. Normal and Advancing are not known yet.
export function stygian(t, foe, known = [], baseHp = () => 0) {
  return {
    modes: Object.values(t.level).map((l) => ({
      n: l.difficulty_config.name, lv: shownLevel(l),
      bosses: Object.values(l.level_config).map((b, i) => {
        const [id, fearless, dire, easier] = known[i] ?? [], n = l.difficulty_config.name, lv = shownLevel(l), top = { Fearless: fearless, Dire: dire }[n];
        const hp = fearless ? baseHp(id) * CURVES.HP_2[lv - 1] * ({ Hard: 1.2, Menacing: 4 }[n] ?? top ?? 0) : 0;
        return { ...foe({ ...(id && (top || !easier) ? { id } : {}), name: b.name, icon: b.icon }, lv, hp), d: clean(b.desc), fx: b.monster_buff_name_list.map((n, i) => [n, clean(b.monster_buff_desc_list[i])]), ...(wanted(b.recommend_list).length ? { rec: wanted(b.recommend_list) } : {}) };
      }),
    })).reverse(),
  };
}

// Theater seasons run from the 1st of a month to the next without a gap, so the undated beta ones are the months after the last
// dated season. "" when the last one does not end on a 1st.
export function monthAfter(end, i) {
  const [y, m, d] = (end ?? "").slice(0, 10).split("-").map(Number);
  return d === 1 ? new Date(Date.UTC(y, m - 1 + i, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
}

// ---------- files ----------
// The cache holds one file per version and kind: {index, item: {id: entry}}.
async function fetchAll(cache, { offline, refresh }) {
  const get = async (url) => {
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (r.ok) return await r.json();
        if (r.status === 404) break;
      } catch { /* try again */ }
      await new Promise((ok) => setTimeout(ok, 400 * (i + 1)));
    }
    throw new Error(`could not fetch ${url}`);
  };
  const save = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); return data; };
  const versions = path.join(cache, "versions.json");
  const v = offline ? JSON.parse(fs.readFileSync(versions, "utf8"))
    : await get(`${CDN}/manifest.json`).then(({ gi }) => save(versions, { live: gi.live, beta: gi.latest === gi.live ? null : gi.latest }));
  const load = async (version) => Object.fromEntries(await Promise.all(KINDS.map(async (kind) => {
    const file = path.join(cache, version, `${kind}.json`);
    if (fs.existsSync(file) && !refresh) return [kind, JSON.parse(fs.readFileSync(file, "utf8"))];
    if (offline) throw new Error(`not in the cache: ${version} ${kind}`);
    const index = await get(`${CDN}/gi/${version}/${kind}.json`), ids = Object.keys(index), item = {};
    await Promise.all(Array.from({ length: 6 }, async () => { for (let id; (id = ids.shift()); ) item[id] = await get(`${CDN}/gi/${version}/en/${kind}/${id}.json`); }));
    return [kind, save(file, { index, item })];
  })));
  return { v, live: await load(v.live), beta: v.beta ? await load(v.beta) : null };
}

export function build({ v, live, beta }, art, gear) {
  const files = {}, notes = [], put = (name, data) => { const s = JSON.stringify(data); files[name] = s; return crypto.createHash("sha256").update(s).digest("hex").slice(0, 8); };
  const pic = (icon) => art[icon] ?? "";
  // Live entries first, then what only the beta has.
  const all = (kind) => [...Object.entries(live[kind].index).map(([id, x]) => [id, x, live, false]), ...(beta ? Object.entries(beta[kind].index).filter(([id]) => !live[kind].index[id]).map(([id, x]) => [id, x, beta, true]) : [])];
  const used = new Set(), unique = (dir, s) => { let k = s, i = 2; while (used.has(`${dir}/${k}`)) k = `${s}-${i++}`; used.add(`${dir}/${k}`); return k; };
  // One file per entry, plus the beta version when the beta changes a live entry.
  const pair = (dir, k, kind, id, isBeta, make) => {
    const h = put(`${dir}/${k}.json`, make((isBeta ? beta : live)[kind].item[id]));
    if (isBeta || !beta?.[kind].item[id]) return { h };
    const next = JSON.stringify(make(beta[kind].item[id]));
    return next === files[`${dir}/${k}.json`] ? { h } : { h, b2: put(`${dir}/${k}.beta.json`, JSON.parse(next)) };
  };

  const chars = [], byId = {};
  for (const [id, x, src, isBeta] of all("character")) {
    const item = src.character.item[id], traveler = /^1000000[57]-/.test(id);
    if (/Mannequin/.test(x.icon) || !item.skills.length || id.startsWith("10000005")) continue; // guests, story copies, and the second Traveler
    const name = traveler ? `Traveler (${x.element})` : DISPLAY[x.en] ?? x.en, k = unique("c", slug(name));
    const e = { k, n: name, e: x.element.toLowerCase(), w: WEAPON[x.weapon], r: RARITY[x.rank], t: pic(x.icon), a: pic(x.icon.replace("AvatarIcon_", "Gacha_AvatarImg_")), ...(item.chara_info?.namecard?.icon ? { c: pic(item.chara_info.namecard.icon) } : {}), i: x.icon, f: FACES[x.icon.replace("UI_AvatarIcon_", "")] ?? [0.5, 0.25], d: isBeta ? "" : x.release.slice(0, 10), ...(isBeta ? { b: 1 } : {}) };
    if (!e.w || !e.r) throw new Error(`${name}: weapon ${x.weapon}, rarity ${x.rank}`);
    if (!e.t || !e.a) notes.push(`no picture: ${name}`);
    if (!FACES[x.icon.replace("UI_AvatarIcon_", "")]) notes.push(`no face position in wiki-faces.json: ${name}`);
    Object.assign(e, pair("c", k, "character", id, isBeta, character));
    chars.push(e); byId[id] = byId[id.split("-")[0]] ??= k;
  }
  chars.sort((a, b) => (b.b ?? 0) - (a.b ?? 0) || b.d.localeCompare(a.d) || a.n.localeCompare(b.n));

  const weapons = [];
  for (const [id, x, , isBeta] of all("weapon")) {
    if (x.skin || x.rank < 3 || !WEAPON[x.type]) continue;
    if (!pic(x.icon)) { notes.push(`left out, no picture: weapon ${x.en}`); continue; }
    const unnamed = /^Weapon: /.test(x.en), name = unnamed ? `Unnamed ${x.rank}★ ${x.en.slice(8)}` : x.en, k = unique("w", unnamed ? `beta-${id}` : slug(name));
    const links = pair("w", k, "weapon", id, isBeta, weapon), d = JSON.parse(files[`w/${k}.json`]);
    weapons.push({ k, n: name, w: WEAPON[x.type], r: x.rank, i: pic(x.icon), s: d.sub, ...(isBeta ? { b: 1 } : {}), ...links });
  }
  weapons.sort((a, b) => (b.b ?? 0) - (a.b ?? 0) || b.r - a.r || a.n.localeCompare(b.n));

  const sets = [];
  for (const [id, x, , isBeta] of all("artifact")) {
    const r = Math.max(...x.rank), name = Object.values(x.set)[0].name.en;
    if (r < 4) continue;
    if (!pic(x.icon)) { notes.push(`left out, no picture: set ${name}`); continue; }
    const k = unique("s", slug(name));
    let two; const files = pair("s", k, "artifact", id, isBeta, (a) => { const d = artifact(a, pic); two ??= plainStat(d.fx.find(([n]) => n === 2)?.[1]); return d; });
    sets.push({ k, n: name, r, i: pic(x.icon), ...(two ? { p: two } : {}), ...(isBeta ? { b: 1 } : {}), ...files, id: Number(id) });
  }
  sets.sort((a, b) => (b.b ?? 0) - (a.b ?? 0) || b.r - a.r || b.id - a.id).forEach((s) => delete s.id);

  const enemies = [], foeById = {}, foeByName = {}, foeByIcon = {}, forms = { ...FORMS }; // forms: every monster id -> its own stats
  for (const [id, x, src, isBeta] of all("monster")) {
    if (!CODEX[x.codex]) continue; // wildlife
    const k = unique("e", slug(x.en)), item = src.monster.item[id];
    enemies.push({ k, n: x.en, c: x.codex, i: pic(x.icon), ...(isBeta ? { b: 1 } : {}), data: enemy(item, id) });
    for (const child of [id, ...Object.keys(item.child)]) foeById[child] ??= k;
    Object.assign(forms, item.child);
    foeByName[x.en] ??= k; (foeByIcon[x.icon] ??= new Set()).add(k);
    if (!pic(x.icon)) notes.push(`no picture: enemy ${x.en}`);
  }
  const seen = {}; // enemy -> endgame rooms
  const foe = (where) => (m, lv, hp) => {
    const icon = foeByIcon[m.icon], k = foeById[m.id] ?? foeByName[m.name] ?? foeByName[m.name.split(":")[0]] ?? (icon?.size === 1 ? [...icon][0] : undefined);
    if (k) (seen[k] ??= []).push([...where(), lv, hp ? Math.round(hp) : 0]);
    const base = m.icon.replace(/_[^_]+$/, ""); // some elites have no picture of their own yet: use the enemy they are a recolour of
    return { n: m.name, i: pic(m.icon) || pic(base) || pic(`${base}_01`), ...(k ? { k } : {}), ...(hp ? { hp: Math.round(hp) } : {}), ...(forms[m.id] ? traits(forms[m.id], lv) : {}) };
  };

  const hpAt = (id, lv) => { const f = forms[id], grow = f.prop.find((p) => p.type === "FIGHT_PROP_BASE_HP").grow_curve.replace("GROW_CURVE_", ""); return f.base.hp * CURVES[grow][lv - 1]; };
  const endgame = {};
  const betaName = v.beta ? v.live.replace(/^(\d+)\.(\d+).*$/, (_, a, b) => `${a}.${Number(b) + 1}`) : "";
  for (const [mode, kind, make] of [["abyss", "tower", abyss], ["theater", "rolecombat", (t, foe, who, id) => theater(t, foe, who, THEATER_HP[id], hpAt)], ["stygian", "leyline", (t, foe, who, id) => stygian(t, foe, STYGIAN[id], (x) => forms[x].base.hp)]]) {
    const list = all(kind).map(([id, x, , isBeta]) => ({ id, n: x.en || "", ...(isBeta ? {} : dates(x, beta?.[kind].index[id], (m) => notes.push(m))), ...(isBeta ? { b: 1 } : {}) }));
    if (mode === "stygian") for (const s of list) if (s.start) s.end = stygianEnd(s.start);
    const undated = list.filter((s) => s.b);
    if (mode === "theater") { const last = list.filter((s) => s.end).map((s) => s.end).sort().at(-1); undated.forEach((s, i) => { s.n = monthAfter(last, i); }); }
    undated.forEach((s, i) => { if (!s.n && undated.length > 1) s.n = `${["First", "Second", "Third", "Fourth"][i]} season`; });
    list.sort((a, b) => (a.b ?? 0) - (b.b ?? 0) || (a.start ?? "").localeCompare(b.start ?? "") || a.id - b.id);
    for (const s of list) {
      const spot = () => [mode, s.id];
      const item = (s.b ? beta : live)[kind].item[s.id];
      s.h = put(`g/${mode}-${s.id}.json`, make(item, foe(spot), (id) => byId[id] ?? (notes.push(`${mode} ${s.id}: character ${id} is not in the list`), "?"), s.id));
    }
    endgame[mode] = list;
  }
  for (const e of enemies) {
    const rooms = new Map();
    for (const [mode, id, lv, hp] of seen[e.k] ?? []) { const k = `${mode}|${id}`, r = rooms.get(k) ?? [mode, id, lv, hp]; if (lv > r[2] || (lv === r[2] && hp > r[3])) { r[2] = lv; r[3] = hp; } rooms.set(k, r); }
    e.h = put(`e/${e.k}.json`, { ...e.data, seen: [...rooms.values()].reverse() });
    delete e.data;
  }
  enemies.sort((a, b) => (b.b ?? 0) - (a.b ?? 0) || a.n.localeCompare(b.n));

  const index = { live: v.live, beta: betaName, curves: put("curves.json", CURVES), ...(gear ? { gear: put("gear.json", gear) } : {}), chars, weapons, sets, enemies, endgame };
  files["index.json"] = JSON.stringify(index);
  return { files, index, notes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (k, d) => path.resolve(args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const cache = opt("--cache", path.join(here, "..", "cache", "wiki")), out = opt("--out", path.join(here, "..", "wiki"));
  const t0 = Date.now(), raw = await fetchAll(cache, { offline: args.includes("--offline"), refresh: args.includes("--refresh") });
  const artFile = path.join(cache, "art.json"), art = fs.existsSync(artFile) ? JSON.parse(fs.readFileSync(artFile, "utf8")) : {};
  const gearFile = path.join(cache, "gear.json"), gear = fs.existsSync(gearFile) ? JSON.parse(fs.readFileSync(gearFile, "utf8")) : null;
  const { files, index, notes } = build(raw, art, gear);
  for (const dir of ["c", "w", "s", "e", "g"]) fs.rmSync(path.join(out, dir), { recursive: true, force: true });
  for (const [name, body] of Object.entries(files)) { const f = path.join(out, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); }
  const both = (list) => `${list.length} (${list.filter((x) => x.b).length} beta, ${list.filter((x) => x.b2).length} changed in the beta: ${list.filter((x) => x.b2).map((x) => x.n).join(", ") || "none"})`;
  console.log(`live ${raw.v.live}, beta ${raw.v.beta ?? "none"}; ${Object.keys(files).length} files, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`characters ${both(index.chars)}\nweapons ${both(index.weapons)}\nsets ${both(index.sets)}\nenemies ${index.enemies.length}`);
  for (const [m, l] of Object.entries(index.endgame)) console.log(`${m} ${l.length} seasons, beta: ${l.filter((s) => s.b).map((s) => `${s.id} ${s.n}`).join(", ") || "none"}`);
  for (const n of [...new Set(notes)].slice(0, 30)) console.log(`  ${n}`);
  if (notes.length > 30) console.log(`  … ${notes.length - 30} more`);
}

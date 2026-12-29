// Which page a /wiki/... or /endgame/... address means. Used by the page itself (wiki.js) and by the Worker, which sets the
// status and the head tags with it. index: wiki/index.json.
const SECTIONS = {
  characters: ["Characters", "chars", (n) => `${n} in Genshin Impact: best teams, weapons, artifacts, talents and stats.`],
  weapons: ["Weapons", "weapons", (n) => `${n} in Genshin Impact: stats by level and its effect at every refinement.`],
  artifacts: ["Artifacts", "sets", (n) => `${n} in Genshin Impact: set bonuses and pieces.`],
  enemies: ["Enemies", "enemies", (n) => `${n} in Genshin Impact: HP, stats and resistances.`],
};
const MODES = { abyss: "Spiral Abyss", theater: "Imaginarium Theater", stygian: "Stygian Onslaught" };
export const TABS = ["talents", "stats", "constellations"]; // of a character, next to the overview

/** {found, title, about, path}: path is the address without parts that mean nothing. */
export function readAddress(index, pathname) {
  const [area, a, b, c] = pathname.split("/").filter(Boolean), no = { found: false, title: "Not found", about: "", path: "" };
  if (area === "endgame") {
    if (!a) return { found: true, title: "Endgame", about: "Genshin Impact endgame seasons: Spiral Abyss, Imaginarium Theater and Stygian Onslaught.", path: "/endgame" };
    const name = Object.hasOwn(MODES, a) && MODES[a], season = name && b && index.endgame[a].find((s) => s.id === b);
    if (!name || (b && !season)) return no;
    const title = season?.n ? `${name}: ${season.n}` : name;
    return { found: true, title, about: `${title} in Genshin Impact: enemies, HP, resistances and buffs.`, path: `/endgame/${a}${b ? `/${b}` : ""}` };
  }
  if (!a) return { found: true, title: "Characters", about: "Every Genshin Impact character, with their best teams.", path: "/wiki/characters" };
  if (!Object.hasOwn(SECTIONS, a)) return no;
  const [label, list, about] = SECTIONS[a];
  if (!b) return { found: true, title: label, about: `Every entry under ${label.toLowerCase()} in the Genshin Impact wiki.`, path: `/wiki/${a}` };
  const e = index[list].find((x) => x.k === b);
  return e ? { found: true, title: e.n, about: about(e.n), path: `/wiki/${a}/${b}${a === "characters" && TABS.includes(c) ? `/${c}` : ""}` } : no;
}

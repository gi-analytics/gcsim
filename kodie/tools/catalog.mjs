// Every character, weapon and artifact set gcsim knows: rarity, element, weapon class and icon name, read from
// pkg/catalog, pkg/shortcut and the UI's asset maps. Used by precompute.mjs (catalog.json) and roster.mjs (site/roster.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ELEMENT = { Fire: "pyro", Water: "hydro", Ice: "cryo", Electric: "electro", Wind: "anemo", Rock: "geo", Grass: "dendro" };
const WEAPON = { SWORD_ONE_HAND: "sword", CLAYMORE: "claymore", POLE: "polearm", BOW: "bow", CATALYST: "catalyst" };

function scanDm(file, fields) {
  const out = {};
  let cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, "pkg/catalog", file), "utf8").split(/\r?\n/)) {
    const key = line.match(/^\t\tKey:\s+"(\w+)"/);
    if (key) { cur = out[key[1]] = {}; continue; }
    if (!cur) continue;
    for (const [field, re] of Object.entries(fields)) {
      const m = line.match(re);
      if (m && cur[field] == null) cur[field] = m[1];
    }
  }
  return out;
}
const assets = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "ui/packages/workers/src/assets", f), "utf8"));

// Icon names (game data) for characters and sets newer than the UI asset maps; the asset maps win once they have them.
const EXTRA_ICONS = {
  chars: { valeriy: "UI_AvatarIcon_Valeriy", vesna: "UI_AvatarIcon_Vesna", vodyanitsa: "UI_AvatarIcon_Vodyanitsa" },
  sets: { epochaladvent: "UI_RelicIcon_15049_4" },
};

const data = {
  chars: scanDm("character.dm.go", {
    rarity: /^\t\tRarity:\s+model\.QualityType_QUALITY_(\w+)/,
    element: /^\t\tElement:\s+model\.ElementType_(\w+)/,
    weapon: /^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/,
  }),
  weapons: scanDm("weapon.dm.go", {
    rarity: /^\t\tRarity:\s+(\d)/,
    weapon: /^\t\tWeaponClass:\s+model\.WeaponType_WEAPON_(\w+)/,
  }),
  icons: { chars: assets("character.dm.json"), weapons: assets("weapon.dm.json"), sets: assets("artifact.dm.json") },
};
export const charKeys = () => Object.keys(data.chars);
export const weaponKeys = () => Object.keys(data.weapons);
export const charInfo = (k) => ({
  rarity: data.chars[k]?.rarity === "ORANGE" ? 5 : data.chars[k]?.rarity === "PURPLE" ? 4 : null,
  element: ELEMENT[data.chars[k]?.element] ?? null,
  weapon: WEAPON[data.chars[k]?.weapon] ?? null,
  icon: data.icons.chars[k] ?? EXTRA_ICONS.chars[k] ?? null,
});
export const weaponInfo = (k) => ({
  rarity: data.weapons[k]?.rarity ? Number(data.weapons[k].rarity) : null,
  weapon: WEAPON[data.weapons[k]?.weapon] ?? null,
  icon: data.icons.weapons[k] ?? null,
});
export const setInfo = (k) => ({ icon: data.icons.sets[`${k}_flower`] ?? EXTRA_ICONS.sets[k] ?? null });

// {accepted name: canonical key}. A Go constant's name lowercased is its key (keys.YaeMiko -> yaemiko).
export function shortcuts(file) {
  const out = {};
  for (const m of fs.readFileSync(path.join(ROOT, "pkg/shortcut", file), "utf8").matchAll(/^\t"([^"]+)":\s*keys\.(\w+),/gm)) out[m[1]] = m[2].toLowerCase();
  return out;
}

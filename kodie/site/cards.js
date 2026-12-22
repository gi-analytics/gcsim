// Member cards shared by the leaderboard and Team Calc: portrait, weapon, sets, main stats and substat rolls.
import { iconUrl } from "./config.js";

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const int = (x) => Math.round(x).toLocaleString("en-US");
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const img = (icon, cls, alt) => (iconUrl(icon)
  ? `<img class="${cls}" src="${iconUrl(icon)}" alt="${esc(alt)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} noimg',textContent:'${esc(alt).slice(0, 1)}'}))">`
  : `<span class="${cls} noimg">${esc(alt).slice(0, 1)}</span>`);

// Main stats (sands / goblet / circlet) and substat roll counts, as on the ZZZ cards: only substats above the
// 2-roll baseline every stat gets, in a fixed order so cards compare at a glance.
const STAT = { "hp%": "HP%", "atk%": "ATK%", "def%": "DEF%", em: "EM", er: "ER", cr: "CR", cd: "CD", heal: "Heal",
  hp: "Flat HP", atk: "Flat ATK", def: "Flat DEF", "phys%": "Phys DMG" };
const SUB_ORDER = ["cr", "cd", "atk%", "hp%", "def%", "em", "er", "atk", "hp", "def"];
const statLabel = (k) => STAT[k] ?? (k.endsWith("%") ? `${cap(k.slice(0, -1))} DMG` : k.toUpperCase());
function statBox(m) {
  if (!m.mains && !m.subs) return "";
  const subs = Object.entries(m.subs ?? {}).filter(([, n]) => n > 2)
    .sort(([a], [b]) => (SUB_ORDER.indexOf(a) >>> 0) - (SUB_ORDER.indexOf(b) >>> 0))
    .map(([k, n]) => `${n} ${esc(statLabel(k))}`).join(" / ");
  return `<div class="stats">${m.mains ? `<div><span>Mainstats:</span> ${m.mains.map((k) => esc(statLabel(k))).join(" / ")}</div>` : ""}${
    subs ? `<div><span>Substats:</span> ${subs}</div>` : ""}</div>`;
}

// CAT = {chars, weapons, sets} with rarity, element, weapon class and icon; NAMES = names.json.
export function cardMaker(CAT, NAMES) {
  const name = (kind, key) => NAMES[kind]?.[key] ?? cap(key);
  const charName = (k) => name("character_names", k);

  function member(m) {
    const c = CAT.chars[m.key] ?? {};
    const w = CAT.weapons[m.weapon.key] ?? {};
    const el = c.element ?? m.element;
    const t = m.talents ?? {};
    const sets = Object.entries(m.sets);
    const setText = sets.map(([k, n]) => `${esc(name("artifact_names", k))} (${n})`).join(" / ") || "No set";
    return `<article class="member" data-el="${esc(el)}" style="--el:var(--el-${esc(el)})">
      <div class="mhead">
        <div class="mtext">
          <div class="mname"><span class="cons r${c.rarity ?? 4}">C${m.cons}</span> ${esc(charName(m.key))}</div>
          <div class="msub">${cap(el)} • ${cap(c.weapon ?? "")}${t.attack === 10 && t.skill === 10 && t.burst === 10 ? "" : ` • ${t.attack ?? "–"}/${t.skill ?? "–"}/${t.burst ?? "–"}`}</div>
          <div class="mshare">${pct(m.share)} DMG (${int(m.dps)} DPS)</div>
        </div>
        ${img(c.icon, "portrait", charName(m.key))}
      </div>
      <div class="gear">
        ${img(w.icon, "wicon", name("weapon_names", m.weapon.key))}
        <div class="gtext"><div class="wname" title="${esc(name("weapon_names", m.weapon.key))} R${m.weapon.refine}">${esc(name("weapon_names", m.weapon.key))} R${m.weapon.refine}</div>
          <div class="sets" title="${setText}">${setText}</div></div>
        <div class="seticons">${sets.map(([k]) => img(CAT.sets[k]?.icon, "sicon", name("artifact_names", k))).join("")}</div>
      </div>
      ${statBox(m)}
    </article>`;
  }
  return { charName, member };
}

// A team's config without the comment lines at the top, which are our own bookkeeping.
export const cleanConfig = (text) => `${String(text ?? "").replace(/^#.*(\r?\n|$)/gm, "").trim()}\n`;

// Copies text, or a promise of text (Safari only allows a copy started inside the click itself). The button says how it went.
export async function copy(text, button) {
  const el = button.querySelector(".lbl") ?? button, was = button.dataset.was ??= el.textContent;
  try {
    if (typeof text === "string") await navigator.clipboard.writeText(text);
    else if (globalThis.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
    else await navigator.clipboard.writeText(await text);
    el.textContent = "copied";
  } catch { el.textContent = "copy failed"; }
  setTimeout(() => (el.textContent = was), 1200);
}

// The share card of a character page: a 1200x630 picture with the sections of ZZZ Analytics' agent card, and the dialog around it.
import { esc, int } from "./cards.js";

const W = 1200, H = 630, SCALE = 2, BG = "#0B0F14", TEXT = "#FFFFFF", MUTED = "#8B949E", DOWN = "#F97316";
const SANS = "Inter, system-ui, sans-serif", MONO = '"JetBrains Mono", ui-monospace, monospace';
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// Read as a blob, a picture from the data host doesn't lock the canvas.
const bitmap = async (src) => { try { const r = await fetch(src); return r.ok ? await createImageBitmap(await r.blob()) : null; } catch { return null; } };
const layer = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); return c; };

// d: {name, color, tags: [icon], label, splash, face: [x, y], mark, url, mates, weapons, sets, subs: [[stat, gain per roll]], cons: [[level, dps]], cat, runs, stats}
// rows: {icons, names, gap, worn, note}; cat: [label, value, color]; runs: {faces: [{src, color, cons}], dps, base}
async function paint(d) {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.width = W * SCALE; canvas.height = H * SCALE; g.scale(SCALE, SCALE);
  const want = new Set([d.splash, d.mark, ...d.tags, ...[d.mates, d.weapons, d.sets].flat().flatMap((r) => r.icons), ...d.runs.flatMap((r) => r.faces.map((f) => f.src))].filter(Boolean));
  const [pics] = await Promise.all([Promise.all([...want].map(async (u) => [u, await bitmap(u)])).then(Object.fromEntries),
    ...[`900 40px Inter`, `700 13px Inter`, `600 13px Inter`, `500 12px Inter`, `700 13px "JetBrains Mono"`].map((f) => document.fonts.load(f))]);

  const cut = (s, max) => { if (!max || g.measureText(s).width <= max) return s; while (s && g.measureText(`${s}…`).width > max) s = s.slice(0, -1); return `${s.trimEnd()}…`; };
  const write = (s, x, y, font, color = TEXT, { align = "left", max } = {}) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; const t = cut(s, max); g.fillText(t, x, y); return g.measureText(t).width; };
  const picture = (src, x, y, size, round = 6) => { const p = pics[src]; if (!p) return; g.save(); g.beginPath(); g.roundRect(x, y, size, size, round); g.clip(); const s = Math.min(size / p.width, size / p.height); g.drawImage(p, x + (size - p.width * s) / 2, y + (size - p.height * s) / 2, p.width * s, p.height * s); g.restore(); };

  // background: dark, the element from both sides, its symbol, then the art
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  for (const [from, to] of [[0, W * 0.45], [W, W * 0.55]]) { const l = g.createLinearGradient(from, 0, to, 0); l.addColorStop(0, rgba(d.color, 0.5)); l.addColorStop(1, rgba(d.color, 0)); g.fillStyle = l; g.fillRect(0, 0, W, H); }
  if (pics[d.mark]) g.drawImage(layer(860, 860, (c, w, h) => { c.drawImage(pics[d.mark], 0, 0, w, h); c.globalCompositeOperation = "source-in"; c.fillStyle = rgba(d.color, 0.17); c.fillRect(0, 0, w, h); }), 385, 145, 430, 430);
  if (pics[d.splash]) {
    const h = 640, w = h * (pics[d.splash].width / pics[d.splash].height), top = Math.max(H - h, Math.min(84, 250 - d.face[1] * h));
    g.drawImage(layer(w * SCALE, h * SCALE, (c, cw, ch) => {
      c.drawImage(pics[d.splash], 0, 0, cw, ch);
      const fade = c.createLinearGradient(0, 0, cw, 0); // soft sides: some art runs to the edge of its picture
      for (const [at, a] of [[0, 0], [0.12, 1], [0.88, 1], [1, 0]]) fade.addColorStop(at, `rgba(0, 0, 0, ${a})`);
      c.globalCompositeOperation = "destination-in"; c.fillStyle = fade; c.fillRect(0, 0, cw, ch);
    }), W / 2 - d.face[0] * w, top, w, h);
  }
  const low = g.createLinearGradient(0, H - 190, 0, H); low.addColorStop(0, rgba(BG, 0)); low.addColorStop(0.5, rgba(BG, 0.45)); low.addColorStop(1, rgba(BG, 0.94)); g.fillStyle = low; g.fillRect(0, H - 190, W, 190);

  const high = g.createLinearGradient(0, 0, 0, 150); high.addColorStop(0, rgba(BG, 0.82)); high.addColorStop(0.6, rgba(BG, 0.55)); high.addColorStop(1, rgba(BG, 0)); g.fillStyle = high; g.fillRect(0, 0, W, 150);

  // name
  g.shadowColor = "rgba(0, 0, 0, .75)"; g.shadowBlur = 14;
  let size = 40; do g.font = `900 ${size}px ${SANS}`; while (g.measureText(d.name).width > 455 && (size -= 2) > 20);
  write(d.name, W / 2, 40, `900 ${size}px ${SANS}`, TEXT, { align: "center" });
  g.font = `700 16px ${SANS}`;
  let x = W / 2 - (g.measureText(d.label).width + d.tags.length * 25) / 2;
  for (const t of d.tags) { picture(t, x, 69, 19, 0); x += 25; }
  write(d.label, x, 79, `700 16px ${SANS}`, d.color);
  g.shadowBlur = 0;

  // boxes
  const box = (left, top, h, title, note) => {
    g.beginPath(); g.roundRect(left, top, 340, h, 10); g.fillStyle = "rgba(13, 17, 23, .84)"; g.fill(); g.strokeStyle = rgba(d.color, 0.5); g.lineWidth = 1; g.stroke();
    write(title, left + 15, top + 20, `700 13px ${SANS}`, d.color); if (note) write(note, left + 325, top + 20, `500 12px ${SANS}`, MUTED, { align: "right" });
  };
  const rule = (left, y) => { g.fillStyle = "rgba(255, 255, 255, .09)"; g.fillRect(left + 10, y, 320, 1); };
  const tall = (r) => r.names.length > 1 || Boolean(r.note);
  const row = (left, y, r) => { // one option; a pair of sets or a note takes two lines
    const h = tall(r) ? 38 : 31, mid = y + h / 2; let at = left + 10;
    for (const i of r.icons) { // no picture: two 2-pieces that go by their stats
      if (i) picture(i, at, mid - 11, 22, 5); else { g.beginPath(); g.roundRect(at, mid - 11, 22, 22, 5); g.fillStyle = "rgba(255, 255, 255, .08)"; g.fill(); write("2+2", at + 11, mid + 0.5, `700 9px ${MONO}`, MUTED, { align: "center" }); }
      at += 26;
    }
    at += 3;
    const value = r.gap > -0.0005 && r.gap < 0.0005 ? "0%" : `${r.gap > 0 ? "+" : ""}${(r.gap * 100).toFixed(1)}%`, room = left + 276 - at - (r.worn ? 44 : 0);
    const lines = [...r.names.map((n, i) => (i < r.names.length - 1 ? `${n} +` : n)), ...(r.note ? [r.note] : [])], fits = (px) => { g.font = `600 ${px}px ${SANS}`; return lines.every((l) => g.measureText(l).width <= room); };
    const px = [tall(r) ? 12 : 13, 12, 11.5, 11].find(fits) ?? 11; // long names shrink a little before they are cut
    const widths = lines.map((l, i) => { const small = i === r.names.length; return write(l, at, tall(r) ? mid - 7.5 + i * 15 : mid, small ? `500 11px ${SANS}` : `600 ${px}px ${SANS}`, small ? MUTED : TEXT, { max: room }); });
    if (r.worn) { const tx = at + Math.max(...widths) + 7; g.beginPath(); g.roundRect(tx, mid - 8.5, 36, 17, 5); g.fillStyle = "rgba(255, 255, 255, .06)"; g.fill(); g.strokeStyle = "rgba(255, 255, 255, .2)"; g.stroke(); write("worn", tx + 18, mid + 0.5, `600 10px ${MONO}`, MUTED, { align: "center" }); }
    write(value, left + 330, mid, `700 13px ${MONO}`, value === "0%" ? MUTED : r.gap > 0 ? "#4ADE80" : DOWN, { align: "right" });
    return h;
  };
  const list = (left, top, title, rows, note) => {
    const h = 44 + rows.reduce((n, r) => n + (tall(r) ? 38 : 31), 0);
    box(left, top, h, title, note);
    let y = top + 36;
    rows.forEach((r, i) => { if (i) rule(left, y); y += row(left, y, r); });
    return top + h + 11;
  };
  const donut = (left, top, title, slices) => {
    const shown = slices.slice(0, 7), sum = slices.reduce((n, [, v]) => n + v, 0) || 1, h = 42 + Math.max(118, shown.length * 20.5) + 12, cy = top + 38 + (h - 50) / 2;
    box(left, top, h, title);
    let a = -Math.PI / 2;
    for (const [, v, color] of slices) { const end = a + (v / sum) * Math.PI * 2; g.beginPath(); g.arc(left + 74, cy, 45.5, a, end); g.lineWidth = 25; g.strokeStyle = color; g.stroke(); a = end; }
    if (slices.length > 1) { a = -Math.PI / 2; for (const [, v] of slices) { g.beginPath(); g.moveTo(left + 74 + Math.cos(a) * 32, cy + Math.sin(a) * 32); g.lineTo(left + 74 + Math.cos(a) * 59, cy + Math.sin(a) * 59); g.lineWidth = 1.5; g.strokeStyle = "#0D1117"; g.stroke(); a += (v / sum) * Math.PI * 2; } }
    shown.forEach(([name, v, color], i) => { const y = cy + (i - (shown.length - 1) / 2) * 20.5; g.fillStyle = color; g.beginPath(); g.roundRect(left + 146, y - 5, 9, 9, 2); g.fill(); write(`${name}: ${((v / sum) * 100).toFixed(2)}%`, left + 162, y, `500 12px ${SANS}`, TEXT, { max: 168 }); });
    return top + h + 11;
  };

  // Constellation gain over the lowest level: a line each, or two columns without the DPS where there is less room.
  const consH = (small) => (d.cons.length ? 42 + (small ? Math.ceil(d.cons.length / 2) * 23 : d.cons.length * 25) : 0);
  const gains = (left, top, small) => {
    const half = Math.ceil(d.cons.length / 2), step = small ? 23 : 25; box(left, top, consH(small), "Constellation gain", small ? `vs C${d.cons[0][0]}` : "");
    d.cons.forEach(([c, dps], i) => {
      const x = left + 15 + (small && i >= half ? 162 : 0), at = top + 47 + (small ? i % half : i) * step, v = dps / d.cons[0][1] - 1;
      g.beginPath(); g.roundRect(x, at - 9, 30, 18, 5); g.fillStyle = rgba(d.color, 0.22); g.fill(); write(`C${c}`, x + 15, at + 0.5, `700 11px ${MONO}`, d.color, { align: "center" });
      if (!small) write(`${int(dps)} DPS`, x + 40, at, `600 12.5px ${MONO}`, TEXT);
      write(i ? `${v > -0.0005 ? "+" : ""}${(v * 100).toFixed(1)}%` : "—", small ? x + 148 : left + 325, at, `700 12.5px ${MONO}`, !i ? MUTED : v < -0.0005 ? DOWN : "#4ADE80", { align: "right" });
    });
    return top + consH(small) + 11;
  };

  let y = 18;
  if (d.weapons.length) y = list(18, y, "Top Weapons", d.weapons, "vs run build");
  const bottom = H - 40, lines = Math.ceil(d.subs.length / 2), subsH = lines ? 44 + lines * 20 : 0;
  let sets = d.sets; while (sets.length > 2 && y + 44 + sets.reduce((n, r) => n + (tall(r) ? 38 : 31), 0) + (subsH ? 11 + subsH : 0) > bottom) sets = sets.slice(0, -1); // as many as fit above the substats
  if (sets.length) y = list(18, y, "Top Artifact sets", sets, "vs run build");
  if (subsH && y + subsH <= bottom) {
    box(18, y, subsH, "Substat value", "per roll");
    d.subs.forEach(([k, v], i) => { const left = 33 + (i >= lines ? 162 : 0), at = y + 46 + (i % lines) * 20; write(k, left, at, `500 12px ${SANS}`, TEXT); write(`+${(v * 100).toFixed(2)}%`, left + 148, at, `700 12px ${MONO}`, "#4ADE80", { align: "right" }); });
    y += subsH + 11;
  }
  if (y === 18 && d.mates.length) y = list(18, y, "Best teammates", d.mates, "vs peak");
  if (y === 18) { box(18, y, 44 + d.stats.length * 27, "Base Stats", "Lv. 90"); d.stats.forEach(([k, v], i) => { write(k, 33, 66 + i * 27, `500 13px ${SANS}`, MUTED); write(v, 343, 66 + i * 27, `700 13px ${MONO}`, TEXT, { align: "right" }); }); }
  let consLeft = d.cons.length > 1; if (!consLeft) d.cons = [];
  if (consLeft) { const small = [false, true].find((s) => y + consH(s) <= bottom); if (small === undefined) consLeft = false; else gains(18, y, small); }
  y = 18;
  if (d.cat.length) y = donut(842, y, "Damage Distribution", d.cat);
  // Up to five runs. Constellations below them keep their DPS as long as three teams still fit.
  const fit = (small) => Math.floor((H - 12 - y - 40 - (small === null ? 0 : consH(small) + 11)) / 46);
  const small = consLeft || !d.cons.length ? null : fit(false) < Math.min(3, d.runs.length);
  const runs = d.runs.slice(0, Math.max(1, Math.min(5, fit(small))));
  if (runs.length) {
    box(842, y, 40 + runs.length * 46, "Best runs");
    runs.forEach((r, i) => {
      const top = y + 38 + i * 46, mid = top + 21; if (i) rule(842, top - 1);
      write(String(i + 1), 857, mid, `700 12px ${MONO}`, r.base ? d.color : MUTED);
      r.faces.forEach((f, j) => { const fx = 880 + j * 38; g.beginPath(); g.roundRect(fx, mid - 16, 32, 32, 7); g.fillStyle = rgba(f.color, 0.35); g.fill(); picture(f.src, fx, mid - 16, 32, 7); g.beginPath(); g.roundRect(fx + 17, mid + 6, 18, 12, 3); g.fillStyle = "#0D1117"; g.fill(); write(`C${f.cons}`, fx + 26, mid + 12.5, `700 9px ${MONO}`, TEXT, { align: "center" }); });
      const unit = write("DPS", 1167, mid - (r.base ? 7 : 0), `500 12px ${SANS}`, MUTED, { align: "right" });
      write(int(r.dps), 1163 - unit, mid - (r.base ? 7 : 0), `700 14px ${MONO}`, TEXT, { align: "right" });
      if (r.base) write("Baseline", 1167, mid + 10, `500 11px ${SANS}`, MUTED, { align: "right" });
    });
    y += 40 + runs.length * 46 + 11;
  }
  if (small !== null) gains(842, y, small);

  g.font = `800 12.5px ${SANS}`; const brand = g.measureText("GI ANALYTICS").width; g.font = `500 12.5px ${SANS}`; const from = W / 2 - (brand + 12 + g.measureText(d.url).width) / 2;
  write("GI ANALYTICS", from, H - 22, `800 12.5px ${SANS}`, "#FFB7C5"); write(d.url, from + brand + 12, H - 22, `500 12.5px ${SANS}`, "#C9D1D9");
  return canvas;
}

export function openShare(link, name, data) {
  const dialog = document.createElement("dialog"); dialog.className = "w-share"; dialog.setAttribute("aria-label", "Share");
  dialog.innerHTML = `<div class="w-share-top"><h3>Share summary</h3><button type="button" class="w-x" data-do="close" aria-label="Close">×</button></div><div class="w-share-card"><p>Drawing…</p></div>
    <div class="w-share-foot"><span role="status"></span><button type="button" class="btn" data-do="link">copy link</button><button type="button" class="btn" data-do="image" disabled>copy image</button><button type="button" class="btn" data-do="png" disabled>download png</button></div>`;
  document.body.append(dialog);
  const say = (t) => { dialog.querySelector("[role=status]").textContent = t; };
  const copyLink = () => navigator.clipboard.writeText(link).then(() => say("Link copied"), () => say(link));
  let png;
  dialog.onclick = async (e) => {
    if (e.target === dialog) return dialog.close();
    const what = e.target.closest("[data-do]")?.dataset.do;
    if (what === "close") dialog.close();
    else if (what === "link") copyLink();
    else if (what === "image") { try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); say("Image copied"); } catch { say("This browser can’t copy images; use download."); } }
    else if (what === "png") { const a = document.createElement("a"), url = URL.createObjectURL(await png); a.href = url; a.download = `GI_${name.replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, "")}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); say("Saved"); }
  };
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  copyLink();
  data.then(paint).then((canvas) => {
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `${esc(name)} summary`);
    dialog.querySelector(".w-share-card").replaceChildren(canvas);
    png = new Promise((ok) => canvas.toBlob(ok, "image/png"));
    for (const b of dialog.querySelectorAll("[disabled]")) b.disabled = false;
  }).catch((err) => { console.error(err); dialog.querySelector(".w-share-card").innerHTML = "<p>The picture couldn’t be made. The link works.</p>"; });
}
export const elementColor = (e) => token(`--el-${e}`) || "#8B949E";

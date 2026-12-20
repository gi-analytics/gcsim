// composeFast.mjs: the opt-in "--fast" search of compose.mjs (see the --fast comment there). One team per call; uses compose.mjs's
// own config writer, templates and ER helpers (passed in X), and runs every config through the long-lived runner (batch.mjs)
// with a shared seed, so candidates that play alike draw the same random rolls.
//
// Stages (iterations from X.F):
//   grid    every support order (the first F.orders if set) x driver window x filler x gate at F.screen (seed 1)
//   rounds  up to F.rounds rounds of one-step moves on the top F.beam structures: re-entry mode, each support alt (and its
//           lead-last order), every other support order, filler, gate, window repeat-count variants (windowVariants below) and a
//           minimum loop length from F.lens; stops early when the top F.beam stops changing
//   er      ER coordinate search (every member, its erLevels, X.maxPass passes) on the top F.final structures, at F.screen
//   rerank  the top F.keep structures (each at its best screened ER) at F.rerank (seed 1)
//   final   the top F.final re-ranked rows at X.finalIters (seed 1) with the rotation marks; highest steady DPS wins. When the winner
//           logs insufficient-stamina time (> 0.1 s per run), the best stamina-legal re-ranked row also gets a final run and is
//           reported next to it ("legal"); the winner is not replaced (the old composer does not reject stamina either).
// Opt-in finals options (2026-12-19; without them the stages above are unchanged):
//   --ffam P    window families: the best structure of every window family (a template window and its repeat-count variants; a
//               "(no Q)" or other generated copy is its own family) within P% of the leader also gets the ER search, the re-rank and,
//               if its re-ranked row is within P% of the re-rank leader, a final run. Fixes the selection loss where a 10-iteration
//               screen fills the final with one family and drops the structure that wins at full iterations.
//   --fprev D   the previous winner, parsed from D/<team id>.txt ("# @rotation composer" and "# @er" header lines), is screened,
//               re-ranked and always run in the final (skipped with a log line when a window/filler/alt id no longer exists).
//               Round 5: may be given several times; every D/<team>.txt and D/<team>.legal.txt is screened before the rounds (the
//               first round also moves around the best one), and the top 3 files by "# @steady" are also run verbatim in the final
//               (as written, iterations set to the final count), so a winner can never end below an earlier reproducible result
//   --flegal    stamina rule: a finalist with any insufficient-stamina time (> 0 s) cannot win; the top --ffinal stamina-legal
//               structures also get the ER search, re-rank and final, and more legal re-ranked rows are run until one is legal
//   --fsave     the winner is run once more with full statistics; writes <team>.stats.json and <team>.sample.json (gapdiff input)
//   --fer-walk  ER search keeps stepping 2 rolls past the edge of a member's erLevels while DPS rises (round 3)
//   --fwin      window moves: the rounds also try every other template window on each top structure, and the grid also runs the
//               --fprev winner's support order (see the grid)
//   --fcaps L   wait-cap moves in the rounds: the loop's wait for its gate ends after L frames (default 1800), e.g. "600,900,1200"
//   truth   (F.truth > 0 only, not counted in the timing) every grid candidate at F.truth iterations with another shared seed (7):
//           Spearman rho, DPS lost by the screen's pick, truth top 3 inside the screen's top 10.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as B from "./batch.mjs";

let configured = false;
export const closeFast = () => B.close();

// window repeat-count variants: (a) each numeric threshold (>= 30) in a "while <cond> {" of a window line scaled x0.5/0.75/1.25/1.5;
// (b) each maximal run of a repeated 1-3 action unit (k >= 2 copies) in a "<key> a, b, a, b;" list played k-2..k+2 times (>= 1)
export function windowVariants(w) {
  const out = [];
  const add = (li, nl, tag) => { const id = `${w.id} [${tag}]`; if (!out.some((v) => v.id === id)) out.push({ ...w, id, base: w.id, lines: w.lines.map((x, j) => (j === li ? nl : x)) }); };
  w.lines.forEach((l, li) => {
    for (const m of l.matchAll(/while\s+([^{]+)\{/g)) {
      const cond = m[1], cs = m.index + m[0].indexOf(cond);
      for (const n of cond.matchAll(/([<>]=?)\s*(\d+)/g)) {
        const v = Number(n[2]); if (v < 30) continue;
        const at = cs + n.index + n[0].length - n[2].length;
        for (const s of [0.5, 0.75, 1.25, 1.5]) { const nv = Math.round(v * s); add(li, l.slice(0, at) + nv + l.slice(at + n[2].length), `L${li} ${n[1]} ${v}->${nv}`); }
      }
    }
    for (const m of l.matchAll(/(\b\w+ )([a-z_:[\]=0-9]+(?:, [a-z_:[\]=0-9]+)+);/g)) {
      const toks = m[2].split(", ");
      for (let u = 1; u <= 3; u++) for (let i = 0; i + 2 * u <= toks.length; i++) {
        const unit = toks.slice(i, i + u).join();
        if (i >= u && toks.slice(i - u, i).join() === unit) continue; // not the start of a maximal run
        let k = 1; while (i + (k + 1) * u <= toks.length && toks.slice(i + k * u, i + (k + 1) * u).join() === unit) k++;
        if (k < 2) continue;
        for (const nk of [k - 2, k - 1, k + 1, k + 2]) if (nk >= 1) {
          const nt = [...toks.slice(0, i), ...Array.from({ length: nk }, () => toks.slice(i, i + u)).flat(), ...toks.slice(i + k * u)];
          add(li, l.slice(0, m.index) + m[1] + nt.join(", ") + ";" + l.slice(m.index + m[0].length), `L${li} ${k}x ${toks.slice(i, i + u).join(" ")}->${nk}x`);
        }
      }
    }
  });
  return out;
}

const spearman = (a, b) => { // a, b: arrays of values for the same items
  const rk = (v) => { const ix = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = Array(v.length); ix.forEach(([, i], j) => (r[i] = j)); return r; };
  const ra = rk(a), rb = rk(b), n = a.length;
  return 1 - (6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0)) / (n * (n * n - 1));
};

export async function fastTeam(team, X) {
  const { config, tpl, liquidFor, erLevels, perms, GATES, F, outDir, finalIters, maxPass } = X;
  if (!configured) { B.configure({ workers: F.workers, lowPriority: false, priority: os.constants.priority.PRIORITY_BELOW_NORMAL }); configured = true; }
  const t0 = performance.now();
  const T = tpl(team.driver), S = Object.fromEntries(team.supports.map((k) => [k, tpl(k)]));
  const runs = { grid: 0, rounds: 0, prev: 0, er: 0, rerank: 0, final: 0, save: 0, truth: 0, errors: 0 };
  const LEG = F.legal ? 0 : 0.1; // stamina: largest insufficient-stamina time (s per run) a winner may have
  const sim = async (c, iters, seed, sample) => simT(config(team, sample ? { ...c, marks: true } : c, null, iters), iters, seed, sample);
  const simT = async (text, iters, seed, sample) => {
    const r = await B.run(text, { iterations: iters, seed, sample: !!sample });
    const st = r.statistics;
    const fa = st.failed_actions ?? [];
    const out = { dps: st.dps.mean, sd: st.dps.sd,
      waits: fa.map((f, i) => Object.entries(f).filter(([, v]) => v.mean > 0.1).map(([k, v]) => `m${i} ${k} ${v.mean.toFixed(1)}s`)).flat(),
      bursts: (st.character_actions ?? []).map((x) => +(x.sources?.burst?.mean ?? 0).toFixed(2)),
      stam: +fa.reduce((s, f) => s + (f.insufficient_stamina?.mean ?? 0), 0).toFixed(3) };
    if (sample) {
      const marks = (r.sample_logs ?? []).filter((l) => /^rot /.test(l.msg)).map((l) => l.frame);
      const db = st.damage_buckets, n = Math.min(db.buckets.length, Math.ceil((st.duration.mean * 60) / db.bucket_size));
      const start = marks.length ? Math.ceil(marks[0] / db.bucket_size) : 0;
      const dmg = db.buckets.slice(start, n).reduce((x, y) => x + y.mean, 0);
      out.steady = { dps: dmg / (((n - start) * db.bucket_size) / 60), firstRot: +((marks[0] ?? 0) / 60).toFixed(2), rots: marks.length,
        loop: marks.length > 1 ? +((marks.at(-1) - marks[0]) / (marks.length - 1) / 60).toFixed(2) : null };
    }
    return out;
  };
  const sk = (c) => JSON.stringify([c.order, c.window.id, c.filler.id, c.gate, c.reentry ?? "any", c.alt ?? {}, c.minLen ?? 0, c.maxWait ?? 0]);
  const fk = (c) => sk(c) + JSON.stringify(c.er ?? null);
  const strip = (c) => ({ order: c.order, window: c.window, filler: c.filler, gate: c.gate, reentry: c.reentry, alt: c.alt, minLen: c.minLen, maxWait: c.maxWait, er: c.er });
  const rows = new Map();
  const screen = async (cs, stage) => {
    const todo = [...new Map(cs.filter((c) => !rows.has(fk(c))).map((c) => [fk(c), strip(c)])).values()];
    runs[stage] += todo.length;
    const res = await Promise.all(todo.map(async (c) => {
      try { return { ...c, ...(await sim(c, F.screen, 1)), stage }; } catch (e) { runs.errors++; return { ...c, error: String(e.message).trim().split("\n").pop(), stage }; }
    }));
    for (const r of res) rows.set(fk(r), r);
    return res;
  };
  // best row per structure, structures ranked by it
  const topS = (n, ok = () => true) => { const out = new Map(); for (const r of [...rows.values()].filter((x) => !x.error && ok(x)).sort((a, b) => b.dps - a.dps)) { if (!out.has(sk(r))) out.set(sk(r), r); if (out.size === n) break; } return [...out.values()]; };
  const desc = (c) => `${c.order.join(">")} "${c.window.id}" "${c.filler.id}" ${c.gate} re-entry ${c.reentry === false ? "off" : c.reentry ?? "any"}${Object.entries(c.alt ?? {}).map(([k, i]) => ` ${k} "${S[k].support.alt[i].id}"`).join("")}${c.minLen ? ` min-loop ${c.minLen}f` : ""}${c.maxWait ? ` max-wait ${c.maxWait}f` : ""}`;

  // grid
  const grid = [];
  // --fwin (round 3): the previous winner's support order joins the grid's orders, so every template window (and its generated
  // copies) is screened at least once in that order; with --forders 1 the generated windows were otherwise only seen in the first
  // listed order (Arlecchino's N6 strings, 2026-12-19)
  const gOrders = perms(team.supports).slice(0, F.orders || Infinity);
  // --fprev may be given several times (round 5): every earlier result folder's <team>.txt and <team>.legal.txt
  const prevFiles = (F.prev ?? []).flatMap((d) => [`${team.id}.txt`, `${team.id}.legal.txt`].map((f) => path.join(d, f))).filter((f) => fs.existsSync(f))
    .map((file) => ({ file, dir: path.basename(path.dirname(file)), txt: fs.readFileSync(file, "utf8") }));
  if (F.win) for (const { txt } of prevFiles) { const o = txt.match(/^# @rotation composer: order (.+?) > \w+;/m)?.[1].split(" > ");
    if (o && [...o].sort().join() === [...team.supports].sort().join() && !gOrders.some((x) => x.join() === o.join())) gOrders.push(o); }
  for (const order of gOrders) for (const window of T.driver.window) for (const filler of T.driver.filler) for (const gate of GATES) grid.push({ order, window, filler, gate });
  await screen(grid, "grid");
  const tGrid = performance.now();
  if (!topS(1).length) { const e = [...rows.values()][0]?.error; console.log(`${team.id}: every candidate failed, e.g. ${e}`); return { id: team.id, error: e }; }

  // rounds of one-step moves on the top structures
  const WV = new Map(T.driver.window.map((w) => [w.id, [w, ...windowVariants(w)]]));
  const neighbors = (b) => {
    const nb = [], mk = (o) => ({ ...strip(b), er: undefined, ...o });
    for (const m of [undefined, "main", false]) if ((b.reentry ?? "any") !== (m ?? "any")) nb.push(mk({ reentry: m }));
    for (const order of perms(team.supports)) if (order.join() !== b.order.join()) nb.push(mk({ order }));
    for (const window of WV.get(b.window.base ?? b.window.id)) if (window.id !== b.window.id) nb.push(mk({ window }));
    // --fwin: also every other template window (each family's base) on this structure
    if (F.win) for (const window of T.driver.window) if (window.id !== (b.window.base ?? b.window.id)) nb.push(mk({ window }));
    for (const filler of T.driver.filler) if (filler.id !== b.filler.id) nb.push(mk({ filler }));
    for (const gate of GATES) if (gate !== b.gate) nb.push(mk({ gate }));
    for (const L of F.lens) if ((b.minLen ?? 0) !== L) nb.push(mk({ minLen: L || undefined }));
    for (const W of F.caps ?? []) if ((b.maxWait ?? 0) !== W) nb.push(mk({ maxWait: W || undefined }));
    for (const k of team.supports) (S[k].support.alt ?? []).forEach((a, i) => {
      const alt = { ...(b.alt ?? {}) }; if (alt[k] === i) delete alt[k]; else alt[k] = i;
      const altN = Object.keys(alt).length ? alt : undefined;
      nb.push(mk({ alt: altN }));
      if (a.lead && alt[k] === i && b.order.at(-1) !== k) nb.push(mk({ alt: altN, order: [...b.order.filter((x) => x !== k), k] }));
    });
    return nb;
  };
  // --fprev (round 5: before the rounds, so the first round also explores around the best previous winner): each earlier winner,
  //   parsed from its "# @rotation composer" / "# @er" header (quoted ids are skipped when matching gate / re-entry / loop keywords;
  //   round 4 read the gate from the window id "[gate E ready]" and lost skirk_efm's 129.6k), is screened
  const prevC = [];
  for (const p of prevFiles) {
    const txt = p.txt;
    const h = txt.match(/^# @rotation composer: order (.+?) > (\w+);(.*)$/m), e = txt.match(/^# @er (.+) \(ER liquid rolls\)/m);
    const h3 = h ? h[3].replace(/"[^"]*"/g, '""') : "";
    const q = (k) => h?.[3].match(new RegExp(` ${k} "([^"]*)"`))?.[1];
    const window = h && [...WV.values()].flat().find((w) => w.id === q("window")), filler = h && T.driver.filler.find((x) => x.id === q("filler"));
    const order = h?.[1].split(" > ") ?? [], alt = {}; let bad = !h || !window || !filler || [...order].sort().join() !== [...team.supports].sort().join();
    for (const m of h?.[3].matchAll(/ (\w+) turns "([^"]*)";/g) ?? []) { const i = (S[m[1]]?.support.alt ?? []).findIndex((a) => a.id === m[2]); if (i < 0) bad = true; else alt[m[1]] = i; }
    const re = h3.match(/re-entry (\w+)/)?.[1], ml = h3.match(/min loop (\d+) f/)?.[1], mw = h3.match(/max wait (\d+) f/)?.[1];
    const er = e ? Object.fromEntries(e[1].split(", ").map((x) => x.split(" ")).map(([k, v]) => [k, Number(v)])) : undefined;
    const gate = h3.match(/gate ([\w/]+)/)?.[1];
    const c = { order, window: window ?? { id: q("window") }, filler: filler ?? { id: q("filler") }, gate, reentry: re === "off" ? false : re === "main" ? "main" : undefined,
      alt: !bad && Object.keys(alt).length ? alt : undefined, minLen: ml ? Number(ml) : undefined, maxWait: mw ? Number(mw) : undefined, er };
    p.c = c; p.steady = Number(txt.match(/^# @steady (\d+)/m)?.[1] ?? 0);
    if (bad || !GATES.includes(gate)) { console.log(`${team.id}: previous winner ${p.file} not reproducible (${!h ? "no header" : !window ? `window "${q("window")}" not in templates` : !filler ? `filler "${q("filler")}" not in templates` : !GATES.includes(gate) ? `gate ${gate} not screened` : "order/alt differs"}); verbatim final only`); continue; }
    prevC.push(c); p.ok = true;
  }
  const prevRows = (await screen(prevC, "prev")).filter((x) => !x.error);
  for (const c of prevC) { const r = rows.get(fk(c)); if (r?.error) console.log(`${team.id}: previous winner failed: ${r.error}`); }
  let roundsRun = 0;
  for (let r = 0; r < F.rounds; r++) {
    const before = topS(F.beam).map(sk).join("|");
    const bestPrev = [...prevC.map((c) => rows.get(fk(c))).filter((x) => x && !x.error)].sort((a, b) => b.dps - a.dps)[0];
    await screen([...topS(F.beam), ...(r === 0 && bestPrev ? [bestPrev] : [])].flatMap(neighbors), "rounds"); roundsRun++;
    if (topS(F.beam).map(sk).join("|") === before) break;
  }
  const tRounds = performance.now();

  // window families (--ffam), stamina-legal rows (--flegal), the previous winner (--fprev)
  const famOf = (c) => c.window.base ?? c.window.id;
  const legalOk = (x) => x.stam <= LEG;
  const famTop = (pool, dpsOf) => { // best per family (pool sorted best first), within F.fam % of the pool leader
    if (!F.fam || !pool.length) return [];
    const best = new Map(); for (const x of pool) { const f = famOf(x.c ?? x); if (!best.has(f)) best.set(f, x); }
    return [...best.values()].filter((x) => dpsOf(x) >= dpsOf(pool[0]) * (1 - F.fam / 100));
  };
  const allS = () => topS(Infinity, F.legal ? legalOk : undefined);
  const prevOk = prevC.map((c) => rows.get(fk(c))).filter((x) => x && !x.error);
  const uniqS = (xs) => [...new Map(xs.filter(Boolean).map((x) => [sk(x), x])).values()];

  // ER coordinate search on the top F.final structures (+ family bests, + top legal with --flegal)
  const builds = { [team.driver]: T.build, ...Object.fromEntries(team.supports.map((k) => [k, S[k].build])) };
  for (const base of uniqS([...topS(F.final), ...famTop(allS(), (x) => x.dps), ...(F.legal ? topS(F.final, legalOk) : [])])) {
    let cur = { ...base, er: Object.fromEntries(Object.entries(builds).map(([k, b]) => [k, liquidFor(b).er ?? 0])) };
    for (let pass = 0; pass < maxPass; pass++) {
      let moved = false;
      for (const k of Object.keys(builds)) {
        const rs = (await screen(erLevels(builds[k]).filter((lv) => lv !== cur.er[k]).map((lv) => ({ ...strip(cur), er: { ...cur.er, [k]: lv } })), "er")).filter((x) => !x.error);
        const b = rs.sort((x, y) => y.dps - x.dps)[0];
        if (b && b.dps > cur.dps) { cur = b; moved = true; }
        // --fer-walk (round 3): when the best level is the edge of the screened set, keep stepping 2 rolls that way (clamped to the
        // member cap) while DPS rises, so a Burst that is only funded above base+4 rolls is found in one pass
        for (let d = F.erWalk && b && cur === b ? (cur.er[k] >= Math.max(...erLevels(builds[k])) ? 2 : cur.er[k] <= Math.min(...erLevels(builds[k])) ? -2 : 0) : 0; d;) {
          const lv = erLevels({ ...builds[k], erLevels: [cur.er[k] + d] })[0]; if (lv === cur.er[k]) break;
          const [x] = (await screen([{ ...strip(cur), er: { ...cur.er, [k]: lv } }], "er")).filter((x) => !x.error);
          if (!x || x.dps <= cur.dps) break; cur = x;
        }
      }
      if (!moved) break;
    }
  }
  const tEr = performance.now();

  // re-rank the top F.keep structures (each at its best screened ER) at F.rerank
  const keep = [...new Map([...topS(F.keep), ...famTop(allS(), (x) => x.dps), ...(F.legal ? topS(F.keep, legalOk) : []), ...prevOk].filter(Boolean).map((x) => [fk(x), x])).values()];
  runs.rerank = keep.length;
  const rr = (await Promise.all(keep.map(async (c) => { try { return { c, s: c.dps, ...(await sim(c, F.rerank, 1)) }; } catch (e) { runs.errors++; return null; } }))).filter(Boolean).sort((a, b) => b.dps - a.dps);
  const tRerank = performance.now();

  // finals
  const fin = async (x) => ({ x, r: await sim(x.c, finalIters, 1, true) });
  const prevKs = new Set(prevOk.map(fk));
  const prevX = rr.filter((x) => prevKs.has(fk(x.c)) && (!F.legal || legalOk(x)))[0] ?? rr.find((x) => prevKs.has(fk(x.c)));
  const picks = [...new Set([...rr.slice(0, F.final), ...famTop(F.legal ? rr.filter(legalOk) : rr, (x) => x.dps),
    ...(F.legal ? rr.filter(legalOk).slice(0, F.final) : []), prevX].filter(Boolean))];
  const finalists = await Promise.all(picks.map(fin));
  // verbatim previous winners (round 5): the top 3 earlier files by their "# @steady", run as written (iterations set to the final
  // count) when the config they reproduce to differs from the file (templates changed since, or the header could not be reproduced),
  // so no team ends below its best earlier result; a verbatim winner is written as that text with a new "# @steady" line
  const norm = (s) => s.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n").replace(/iteration=\d+/, "").trim();
  const seenV = new Set();
  for (const p of [...prevFiles].sort((a, b) => b.steady - a.steady)) {
    if (seenV.size >= 3) break;
    const n = norm(p.txt); if (seenV.has(n)) continue; seenV.add(n);
    if (p.ok && norm(config(team, { ...p.c, marks: true }, null, finalIters)) === n) continue;
    const text = p.txt.replace(/iteration=\d+/, `iteration=${finalIters}`);
    try { runs.final++; finalists.push({ x: { c: p.c, text, verbatim: `${p.dir}/${path.basename(p.file)}`, s: NaN, dps: NaN }, r: await simT(text, finalIters, 1, true) }); }
    catch (e) { runs.errors++; console.log(`${team.id}: verbatim ${p.file} failed: ${String(e.message).split("\n").pop()}`); }
  }
  runs.final = finalists.length;
  const okF = () => finalists.filter((f) => !F.legal || f.r.stam <= LEG);
  if (F.legal && !okF().length) for (const x of rr.filter((x) => !picks.includes(x) && legalOk(x) && !x.text)) { runs.final++; const f = await fin(x); finalists.push(f); if (f.r.stam <= LEG) break; }
  const illegal = F.legal && !okF().length;
  let w = (illegal ? finalists : okF()).reduce((a, b) => (b.r.steady.dps > a.r.steady.dps ? b : a));
  let legal = null;
  if (!F.legal && w.r.stam > 0.1) {
    const lx = rr.find((x) => x.stam <= 0.1);
    if (lx) { legal = finalists.find((f) => f.x === lx && f.r.stam <= 0.1) ?? (runs.final++, await fin(lx)); }
  }
  const best = w.x.c;
  const vtext = (x) => (x.text ? x.text.replace(/^# @(steady|verbatim) .*\r?\n/gm, "") : null); // a verbatim finalist's own config
  if (F.save) { // full statistics of the winner for gapdiff
    runs.save++;
    const r = await B.run(vtext(w.x) ?? config(team, { ...best, marks: true }, null, finalIters), { iterations: finalIters, seed: 1, sample: true, full: true });
    fs.writeFileSync(path.join(outDir, `${team.id}.stats.json`), JSON.stringify({ statistics: r.statistics, character_details: [team.driver, ...best.order].map((name) => ({ name })), config_file: "" }));
    fs.writeFileSync(path.join(outDir, `${team.id}.sample.json`), JSON.stringify({ logs: (r.sample_logs ?? []).map((l) => ({ event: "user", ...l })) }));
  }
  const tEnd = performance.now();
  const text = vtext(w.x) ?? config(team, { ...best, marks: true }, null, finalIters);
  const head = text.split(/\r?\n/);
  head.splice(3, 0, `# @steady ${Math.round(w.r.steady.dps)} | first rotation (${w.r.steady.firstRot} s) excluded; whole run ${Math.round(w.r.dps)}`,
    ...(w.x.verbatim ? [`# @verbatim earlier winner ${w.x.verbatim}`] : []));
  fs.writeFileSync(path.join(outDir, `${team.id}.txt`), head.join("\n"));
  if (legal && legal !== w) fs.writeFileSync(path.join(outDir, `${team.id}.legal.txt`), vtext(legal.x) ?? config(team, { ...legal.x.c, marks: true }, null, finalIters));
  const s2 = (a, b) => +((b - a) / 1000).toFixed(1);
  const timing = { mode: "fast", grid: s2(t0, tGrid), rounds: s2(tGrid, tRounds), roundsRun, er: s2(tRounds, tEr), rerank: s2(tEr, tRerank), final: s2(tRerank, tEnd), total: s2(t0, tEnd),
    runs: { ...runs, total: runs.grid + runs.rounds + runs.prev + runs.er + runs.rerank + runs.final + runs.save }, iters: { screen: F.screen, rerank: F.rerank, final: finalIters } };
  const members = [team.driver, ...best.order];
  const er = Object.fromEntries(members.map((k) => [k, liquidFor(builds[k], best.er?.[k]).er ?? 0]));
  const fmtF = ({ x, r }) => ({ fam: famOf(x.c), prev: x === prevX || undefined, verbatim: x.verbatim, best: desc(x.c) + (x.verbatim ? ` [verbatim ${x.verbatim}]` : ""), er: x.c.er, screenDps: Math.round(x.s), rerankDps: Math.round(x.dps), dps: Math.round(r.dps), steady: Math.round(r.steady.dps), loop: r.steady.loop, stam: r.stam, waits: r.waits });
  const res = { id: team.id, dps: Math.round(w.r.dps), steady: Math.round(w.r.steady.dps), firstRot: w.r.steady.firstRot, loop: w.r.steady.loop, er,
    bursts: Object.fromEntries(members.map((k, i) => [k, w.r.bursts[i]])), waits: w.r.waits, stam: w.r.stam, best: desc(best),
    legal: legal && legal !== w ? fmtF(legal) : null, ...(F.legal ? { illegal } : {}), ...(prevX ? { prev: fmtF(finalists.find((f) => f.x === prevX)), wonByPrev: w.x === prevX } : {}), timing };
  const out = { team, timing, final: w.r, result: res, finalists: finalists.map(fmtF), rerank: rr.map((x) => ({ best: desc(x.c), er: x.c.er, screenDps: Math.round(x.s), rerankDps: Math.round(x.dps), stam: x.stam })),
    candidates: [...rows.values()].map((r) => ({ stage: r.stage, order: r.order.join(">"), window: r.window.id, filler: r.filler.id, gate: r.gate, reentry: r.reentry ?? "any", alt: r.alt, minLen: r.minLen, er: r.er, dps: r.dps && Math.round(r.dps), stam: r.stam, bursts: r.bursts, error: r.error })) };
  console.log(`${team.id}: steady ${res.steady} (whole ${res.dps}) | ${res.best} | ER ${JSON.stringify(er)} | Q ${JSON.stringify(res.bursts)} | stamina ${res.stam}s${res.legal ? ` | best stamina-legal steady ${res.legal.steady}` : ""} | waits ${res.waits.join(", ") || "-"} | ${JSON.stringify(timing)}`);

  // truth check of the grid screen
  if (F.truth) {
    const tt = performance.now();
    const g = [...rows.values()].filter((r) => r.stage === "grid" && !r.error);
    runs.truth = g.length;
    const tr = await Promise.all(g.map(async (r) => { try { return (await sim(r, F.truth, 7)).dps; } catch { return null; } }));
    const ok = g.map((r, i) => ({ r, t: tr[i] })).filter((x) => x.t != null);
    const byS = [...ok].sort((a, b) => b.r.dps - a.r.dps), byT = [...ok].sort((a, b) => b.t - a.t);
    const top10 = new Set(byS.slice(0, 10).map((x) => fk(x.r)));
    out.truth = { iters: F.truth, seed: 7, screenIters: F.screen, n: ok.length, seconds: s2(tt, performance.now()),
      rho: +spearman(ok.map((x) => x.r.dps), ok.map((x) => x.t)).toFixed(3),
      truthBest: Math.round(byT[0].t), screenPickTruth: Math.round(byS[0].t), lost: Math.round(byT[0].t - byS[0].t),
      truthTop3InScreenTop10: byT.slice(0, 3).filter((x) => top10.has(fk(x.r))).length,
      truthTop3: byT.slice(0, 3).map((x) => ({ best: desc(x.r), truth: Math.round(x.t), screen: Math.round(x.r.dps), screenRank: byS.indexOf(x) + 1 })),
      screenTop5: byS.slice(0, 5).map((x) => ({ best: desc(x.r), screen: Math.round(x.r.dps), truth: Math.round(x.t), truthRank: byT.indexOf(x) + 1 })) };
    console.log(`${team.id} truth: n ${out.truth.n}, rho ${out.truth.rho}, lost ${out.truth.lost} DPS, truth top3 in screen top10 ${out.truth.truthTop3InScreenTop10}/3, ${out.truth.seconds}s`);
  }
  fs.writeFileSync(path.join(outDir, `${team.id}.screen.json`), JSON.stringify(out, null, 1));
  return res;
}

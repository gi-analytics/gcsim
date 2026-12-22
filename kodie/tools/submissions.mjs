#!/usr/bin/env node
// Reviews submitted configs. Nothing here publishes: accepted configs are ordinary drafts that go through precompute.mjs
// and its publish rule like every other team.
//   REVIEW_TOKEN=... node kodie/tools/submissions.mjs pull DIR        fetch the queue: DIR/<id>.txt + DIR/queue.json
//   node kodie/tools/precompute.mjs --native gcsim --configs DIR --out DIR/results        simulate them ourselves
//   node kodie/tools/submissions.mjs review DIR                       table: our DPS, what they sent, problems in the run
//   REVIEW_TOKEN=... node kodie/tools/submissions.mjs remove DIR ID   delete one from the queue after a decision
// Keep DIR outside the repo: submissions can carry names and notes.
import fs from "node:fs";
import path from "node:path";
import { checkConfig, runErrors, runNotes } from "../site/rules.js";

const [cmd, dir, id] = process.argv.slice(2);
if (!["pull", "review", "remove"].includes(cmd) || !dir || (cmd === "remove" && !id)) { console.error("usage: submissions.mjs pull|review DIR  |  remove DIR ID"); process.exit(2); }
const API = `${process.env.GI_SITE ?? "https://gi.analytics.moe"}/api/submissions`;
const roster = JSON.parse(fs.readFileSync(new URL("../site/roster.json", import.meta.url), "utf8"));
const queueFile = path.join(dir, "queue.json");
const queue = fs.existsSync(queueFile) ? JSON.parse(fs.readFileSync(queueFile, "utf8")) : {};
const fileId = (s) => `sub_${s.at.slice(0, 10)}_${s.hash.slice(0, 10)}`;
const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();
async function call(url, init = {}) {
  if (!process.env.REVIEW_TOKEN) throw new Error("set REVIEW_TOKEN first");
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${process.env.REVIEW_TOKEN}` } });
  if (!r.ok) throw new Error(`${r.status} from the site`);
  return r.json();
}

if (cmd === "pull") {
  fs.mkdirSync(dir, { recursive: true });
  let cursor = null, fresh = 0;
  do {
    const page = await call(cursor ? `${API}?cursor=${encodeURIComponent(cursor)}` : API);
    for (const s of page.items) {
      const key = fileId(s);
      if (queue[key]) continue;
      const again = checkConfig(s.config, roster); // the stored text is never trusted as it is
      if (!again.ok) { console.error(`${key}: skipped, ${again.errors[0]}`); continue; }
      fs.writeFileSync(path.join(dir, `${key}.txt`), [`# ${s.team.map(oneLine).join(" · ")}`, `# @rotation submitted${s.name ? ` by ${oneLine(s.name)}` : ""} ${s.at.slice(0, 10)}`,
        "# @status draft", "# @gate no-calc | submission, not reviewed yet", again.config].join("\n"));
      queue[key] = { id: s.id, name: s.name, note: s.note, dps: s.dps };
      fresh++;
    }
    cursor = page.cursor;
  } while (cursor);
  fs.writeFileSync(queueFile, JSON.stringify(queue, null, 1));
  console.log(`${fresh} new, ${Object.keys(queue).length} in ${dir}`);
} else if (cmd === "review") {
  for (const [key, s] of Object.entries(queue)) {
    const f = path.join(dir, "results", `${key}.json`);
    if (!fs.existsSync(f)) { console.log(`${key}  not simulated yet`); continue; }
    const r = JSON.parse(fs.readFileSync(f, "utf8")), dps = Math.round(r.statistics.dps.mean), bad = runErrors(r);
    if (s.dps && Math.abs(dps / s.dps - 1) > 0.02) bad.push(`they sent ${s.dps} DPS`);
    console.log(`${bad.length ? "PROBLEM" : "ok     "} ${key}  ${dps} DPS  ${r.character_details.map((c) => `${c.name} C${c.cons ?? 0}`).join(", ")}${s.name ? `  by ${s.name}` : ""}${s.note ? `  "${s.note}"` : ""}`);
    const params = [...new Set(r.config_file.split("\n").slice(4).join("\n").match(/\b[a-z_]+\[[^\]]*\]/g) ?? [])];
    if (params.length) console.log(`          action settings to look at: ${params.join(" ")}`);
    for (const n of runNotes(r)) console.log(`          note: ${n}`);
    for (const b of bad) console.log(`          ${b}`);
  }
} else {
  const s = queue[id];
  if (!s) throw new Error(`${id} is not in ${queueFile}`);
  await call(`${API}?id=${encodeURIComponent(s.id)}`, { method: "DELETE" });
  delete queue[id];
  fs.writeFileSync(queueFile, JSON.stringify(queue, null, 1));
  console.log(`${id} removed from the queue`);
}

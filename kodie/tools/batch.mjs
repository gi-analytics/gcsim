// batch.mjs: run gcsim configs in one long-lived kodie-batch process (cmd/kodie-batch) instead of one gcsim.exe per config.
//
// API (everything is async; requests are pipelined to one runner and answered in order):
//   import { run, sim, configure, close } from "./batch.mjs";
//   configure({ exe, workers, memo, lowPriority, priority })   optional, before the first run. exe default kodie/bin/kodie-batch.exe
//                                                    (or env KODIE_BATCH_EXE); workers = default gcsim workers per request
//                                                    (default 2; 0 = the config's own); memo default true; lowPriority default true
//                                                    (Idle); priority = an os.constants.priority value instead (e.g. BELOW_NORMAL).
//   await run(configText, { iterations, workers, seed, seeds, sample, full, timeoutMs })
//        -> { statistics, sample_seed, sample_logs?, ms, cached }   statistics = the `gcsim -out` JSON "statistics" object
//           (compact field set unless full:true). Throws Error(<gcsim's last error line>) with err.gcsim = true when the config
//           fails to parse or run; the runner keeps going. seed: deterministic per-iteration seeds (same numbers for any
//           worker count); seeds: explicit per-iteration seeds (numbers or decimal strings, e.g. a result's
//           min_seed, so 64-bit seeds keep their precision); none = random like gcsim.exe. sample:true adds the debug sample's print() lines as sample_logs.
//   await sim(configText, iterations, sample)  -> { dps, sd, waits, bursts, steady? }: the same object compose.mjs simRun() returns.
//   close()   ends the runner (it is unref'd while idle, so a script can also just exit).
// Memo: identical (config, iterations, seed(s), sample, full) requests return the first result (one per process, LRU 20k).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = { exe: process.env.KODIE_BATCH_EXE ?? path.join(HERE, "../bin/kodie-batch.exe"), workers: 2, memo: true, lowPriority: true };
let child = null, buf = "", nextId = 1, version = null, ready = null, inflight = 0;
const pending = new Map(); // id -> { resolve, reject }
const memo = new Map();
const MEMO_MAX = 20000;

export function configure(o = {}) { Object.assign(cfg, o); }
export function runnerVersion() { return version; }
export const _pid = () => child?.pid; // for RSS measurements

function start() {
  const me = child = spawn(cfg.exe, cfg.workers ? ["-workers", String(cfg.workers)] : [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  if (cfg.priority != null || cfg.lowPriority) try { os.setPriority(child.pid, cfg.priority ?? os.constants.priority.PRIORITY_LOW); } catch {}
  let stderrTail = "";
  child.stderr.on("data", (d) => { stderrTail = (stderrTail + d).slice(-4000); });
  let onReady;
  ready = new Promise((res, rej) => { onReady = { res, rej }; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line);
      if (m.ready) { version = m.version; onReady.res(); continue; }
      const p = pending.get(m.id); if (!p) continue;
      pending.delete(m.id); inflight--;
      if (m.ok) p.resolve(m); else { const e = new Error(m.error); e.gcsim = true; p.reject(e); }
    }
    if (!inflight) idle(true);
  });
  const dead = (why) => {
    const e = new Error(`kodie-batch exited (${why}): ${stderrTail.trim().split("\n").slice(-3).join(" | ")}`);
    if (child !== me) return; // close() already detached it
    inflight -= pending.size;
    for (const p of pending.values()) p.reject(e);
    pending.clear(); onReady.rej(e); child = null; buf = "";
  };
  child.on("exit", (code, sig) => dead(sig ?? code));
  child.on("error", (err) => dead(err.message));
  ready.catch(() => {});
}

// keep node from waiting on an idle runner; hold it while requests are in flight
function idle(on) {
  if (!child) return;
  for (const x of [child, child.stdout, child.stderr, child.stdin]) on ? x.unref?.() : x.ref?.();
}

export function close() { if (child) { const c = child; child = null; for (const p of pending.values()) p.reject(new Error("kodie-batch closed")); inflight -= pending.size; pending.clear(); c.stdin.end(); } }

export async function run(config, o = {}) {
  const req = { config };
  if (o.iterations) req.iterations = o.iterations;
  if (o.workers) req.workers = o.workers;
  if (o.seed != null) req.seed = o.seed;
  if (o.seeds) req.seeds = o.seeds;
  if (o.sample) req.sample = true;
  if (o.full) req.full = true;
  if (o.timeoutMs) req.timeout_ms = o.timeoutMs;
  let key = null;
  if (cfg.memo) {
    key = createHash("sha1").update(JSON.stringify([req.iterations ?? 0, req.seed ?? null, req.seeds ?? null, !!req.sample, !!req.full, config])).digest("hex");
    const hit = memo.get(key);
    if (hit) return { ...(await hit), cached: true };
  }
  const p = send(req);
  if (key) {
    memo.set(key, p); p.catch(() => {}); // errors are memoized too (the same config fails the same way)
    if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value);
  }
  return { ...(await p), cached: false };
}

async function send(req) {
  if (!child) start();
  inflight++; idle(false); // decremented when the answer (or the runner's death) arrives
  try { await ready; } catch (e) { inflight--; throw e; }
  req.id = nextId++;
  const p = new Promise((resolve, reject) => pending.set(req.id, { resolve, reject }));
  child.stdin.write(JSON.stringify(req) + "\n");
  const m = await p;
  return { statistics: m.statistics, sample_seed: m.sample_seed, sample_logs: m.sample_logs, ms: m.ms };
}

// compose.mjs simRun() result shape: { dps, sd, waits, bursts } (+ steady with sample)
export async function sim(text, iters, sample) {
  const r = await run(text, { iterations: iters, sample: !!sample });
  const st = r.statistics;
  const waits = (st.failed_actions ?? []).map((f, i) => Object.entries(f).filter(([, v]) => v.mean > 0.1).map(([k, v]) => `m${i} ${k} ${v.mean.toFixed(1)}s`)).flat();
  const bursts = (st.character_actions ?? []).map((x) => +(x.sources?.burst?.mean ?? 0).toFixed(2));
  const out = { dps: st.dps.mean, sd: st.dps.sd, waits, bursts };
  if (sample) {
    const marks = (r.sample_logs ?? []).filter((l) => /^rot /.test(l.msg)).map((l) => l.frame);
    const db = st.damage_buckets, n = Math.min(db.buckets.length, Math.ceil((st.duration.mean * 60) / db.bucket_size));
    const start = marks.length ? Math.ceil(marks[0] / db.bucket_size) : 0;
    const dmg = db.buckets.slice(start, n).reduce((x, y) => x + y.mean, 0);
    out.steady = { dps: dmg / (((n - start) * db.bucket_size) / 60), firstRot: +((marks[0] ?? 0) / 60).toFixed(2), rots: marks.length };
  }
  return out;
}

#!/usr/bin/env node
// Runs a gcsim config through the wasm build in Node and writes the full result JSON.
// Same call sequence as the web UI: initializeAggregator(cfg) -> (simulate -> aggregate) x N -> flush.
//
// usage: node kodie/tools/sim.mjs --wasm kodie/smoke/main.wasm --config team.txt [--iters N] [--out result.json]
//   --iters defaults to the config's own `options iteration=` value (gcsim's default is 1000).
// The JS glue is taken from <wasm dir>/wasm_exec.js, else $(go env GOROOT)/lib/wasm/wasm_exec.js.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);

function glue(wasm) {
  const local = path.join(path.dirname(wasm), "wasm_exec.js");
  if (fs.existsSync(local)) return local;
  const root = execFileSync("go", ["env", "GOROOT"], { encoding: "utf8" }).trim();
  return path.join(root, "lib", "wasm", "wasm_exec.js");
}

function check(out, step) {
  if (typeof out === "string" && out.startsWith('{"error"')) throw new Error(`${step}: ${JSON.parse(out).error}`);
  return out;
}

export async function loadGcsim(wasm) {
  globalThis.require = createRequire(import.meta.url);
  globalThis.fs ??= fs;
  globalThis.path ??= path;
  // wasm_exec.js is a classic script that defines globalThis.Go.
  new Function(fs.readFileSync(glue(wasm), "utf8"))();
  const go = new globalThis.Go();
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(wasm), go.importObject);
  go.run(instance);
  return {
    run(cfg, iters) {
      const meta = JSON.parse(check(initializeAggregator(cfg), "initializeAggregator"));
      const n = iters ?? meta.simulator_settings?.iterations ?? 1000;
      for (let i = 0; i < n; i++) check(aggregate(check(simulate(), "simulate")), "aggregate");
      const flushed = flush();
      check(typeof flushed === "string" ? flushed : null, "flush");
      return JSON.parse(flushed.result);
    },
    sample(cfg, seed = "0") {
      return JSON.parse(check(globalThis.sample(cfg, String(seed)), "sample"));
    },
  };
}

if (import.meta.main) {
  if (!args.wasm || !args.config) {
    console.error("usage: sim.mjs --wasm F --config F [--iters N] [--out F]");
    process.exit(2);
  }
  const gcsim = await loadGcsim(args.wasm);
  const cfg = fs.readFileSync(args.config, "utf8");
  const t0 = performance.now();
  const result = gcsim.run(cfg, args.iters ? Number(args.iters) : undefined);
  const s = result.statistics;
  console.error(`${s.iterations} iterations in ${Math.round(performance.now() - t0)} ms; team DPS ${Math.round(s.dps.mean)} (sd ${Math.round(s.dps.sd)})`);
  const json = JSON.stringify(result, null, 1);
  if (args.out) fs.writeFileSync(args.out, json);
  else process.stdout.write(json);
  process.exit(0);
}

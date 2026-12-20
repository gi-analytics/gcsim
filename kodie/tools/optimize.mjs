#!/usr/bin/env node
// Fills standard substats into hand-written team files with gcsim's own substat optimizer.
//   kodie/teams/<name>.txt    written by us: characters, weapons, sets, a "#main" main-stat line, rotation
//   kodie/configs/<name>.txt  the same file with an optimized "add stats" substat line after each #main line
// precompute.mjs then runs kodie/configs. A team is re-optimized only when its team file is newer.
//
// usage: node kodie/tools/optimize.mjs [--bin kodie/bin/gcsim.exe] [--teams DIR] [--out DIR] [--force]
// Build the binary first: go build -o kodie/bin/gcsim.exe ./cmd/gcsim
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KODIE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const bin = opt("bin", path.join(KODIE, "bin", process.platform === "win32" ? "gcsim.exe" : "gcsim"));
const teams = opt("teams", path.join(KODIE, "teams"));
const out = opt("out", path.join(KODIE, "configs"));
const force = argv.includes("--force");

if (!fs.existsSync(bin)) {
  console.error(`no gcsim binary at ${bin}; run: go build -o ${path.relative(process.cwd(), bin)} ./cmd/gcsim`);
  process.exit(2);
}
fs.mkdirSync(out, { recursive: true });
let failed = 0;
for (const file of fs.readdirSync(teams).filter((f) => f.endsWith(".txt")).sort()) {
  const src = path.join(teams, file);
  const dst = path.join(out, file);
  if (!force && fs.existsSync(dst) && fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs) {
    console.error(`${file}: up to date`);
    continue;
  }
  const body = fs.readFileSync(src, "utf8");
  if (!/#main\b/.test(body)) {
    console.error(`${file}: FAILED no "#main" main-stat line; the optimizer needs one per character`);
    failed++;
    continue;
  }
  const t0 = Date.now();
  try {
    execFileSync(bin, ["-c", src, "-substatOptim", "-out", dst], { stdio: ["ignore", "ignore", "pipe"] });
    console.error(`${file}: optimized in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.error(`${file}: FAILED ${String(e.stderr ?? e.message).trim().split("\n").slice(-3).join(" | ")}`);
    failed++;
  }
}
process.exitCode = failed ? 1 : 0;

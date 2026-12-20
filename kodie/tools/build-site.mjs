// Builds the deployable static site into kodie/dist: the pages from kodie/site (never results*/, which live on R2)
// plus the wasm built from THIS repo's cmd/wasm, so the deployed simulator matches the public source.
//   node kodie/tools/build-site.mjs              -> kodie/dist (what Cloudflare Workers Builds serves)
//   node kodie/tools/build-site.mjs --wasm-only  -> kodie/site/wasm (for local dev; gitignored)
// Needs Go (version from go.mod) on PATH.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kodie = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.dirname(kodie);
const site = path.join(kodie, "site");
const wasmOnly = process.argv.includes("--wasm-only");
const out = wasmOnly ? path.join(site, "wasm") : path.join(kodie, "dist");

if (!wasmOnly) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(site, out, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(site, src);
      return !/^(results[^/\\]*|wasm|node_modules)([/\\]|$)/.test(rel);
    },
  });
}
const wasmDir = wasmOnly ? out : path.join(out, "wasm");
fs.mkdirSync(wasmDir, { recursive: true });
execFileSync("go", ["build", "-trimpath", "-o", path.join(wasmDir, "main.wasm"), "./cmd/wasm"],
  { cwd: repo, stdio: "inherit", env: { ...process.env, GOOS: "js", GOARCH: "wasm" } });
const goroot = execFileSync("go", ["env", "GOROOT"], { cwd: repo }).toString().trim();
const glue = ["lib/wasm/wasm_exec.js", "misc/wasm/wasm_exec.js"].map((p) => path.join(goroot, p)).find(fs.existsSync);
if (!glue) throw new Error("wasm_exec.js not found under GOROOT");
fs.copyFileSync(glue, path.join(wasmDir, "wasm_exec.js"));
// Workers static assets refuse files over 25 MiB: ship main.wasm as <=20 MiB parts (the workers fetch parts.json,
// then every part, and concatenate) and delete the whole file.
const wasmFile = path.join(wasmDir, "main.wasm");
const whole = fs.readFileSync(wasmFile);
const PART = 20 * 1024 * 1024;
const parts = Math.max(1, Math.ceil(whole.length / PART));
for (let i = 0; i < parts; i++) fs.writeFileSync(`${wasmFile}.part${i}`, whole.subarray(i * PART, (i + 1) * PART));
fs.writeFileSync(path.join(wasmDir, "parts.json"),
  JSON.stringify({ parts, bytes: whole.length, sha256: crypto.createHash("sha256").update(whole).digest("hex") }));
fs.rmSync(wasmFile);
console.log(`built ${out} (main.wasm ${whole.length} bytes in ${parts} parts)`);

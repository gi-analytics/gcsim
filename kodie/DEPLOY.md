# Deploying gi.analytics (site v0)

Nothing here deploys by itself. The public GitHub fork is connected to Cloudflare Workers Builds: PRs get preview
builds, `main` deploys, and `gi.analytics.moe` points at the Worker. Data lives on R2, not in git.

## Pieces

| What | Where | Source |
| --- | --- | --- |
| Pages + wasm simulator | Worker `gi-analytics` (static assets) | built from this repo |
| Per-team JSONs, summary/index/catalog/names, manifest.json | R2 bucket, `https://gi-assets.analytics.moe/` | `kodie/site/results/` via `kodie/tools/upload-r2.mjs` |
| Portraits, weapon and set icons | R2 bucket under `icons/` | `kodie/tools/fetch-icons.mjs` mirrors them from enka.network into `results/icons/` |
| Wiki and endgame data and pictures | R2 bucket under `wiki/`, with its own `manifest.json` | `kodie/wiki/`, built by `kodie/tools/build-wiki.mjs` and `wiki-art.py` |

## Workers Builds settings

- Root directory: `kodie`
- Build command: `node tools/build-site.mjs`
- Deploy command: `npx wrangler deploy` (config: `kodie/wrangler.jsonc`, assets directory `./dist`)
- Build env: `GO_VERSION` must satisfy `go.mod` at the repo root (`go 1.27.0` today); the build compiles the wasm.
- Routes/custom domain are commented in `wrangler.jsonc` for the owner: `gi.analytics.moe` (custom domain).

## The wasm matches the public source

`node kodie/tools/build-site.mjs` runs `GOOS=js GOARCH=wasm go build -trimpath -o dist/wasm/main.wasm ./cmd/wasm` and
copies Go's `wasm_exec.js` next to it. The deployed wasm is therefore always built from the commit that
Workers Builds checked out. Nothing prebuilt is committed (`*.wasm` and `*.wasm.part*` are gitignored). Workers
static assets refuse files over 25 MiB and `main.wasm` is ~45 MB, so the build splits it into
`main.wasm.part0..partN` (20 MiB each), writes `wasm/parts.json` (`{parts, bytes, sha256}`) and deletes the whole file;
`simworker.js` and `aggworker.js` fetch `parts.json`, then all parts in parallel, and concatenate them before instantiating.
For local dev: `node kodie/tools/build-site.mjs --wasm-only` writes `kodie/site/wasm/` (gitignored, same parts).

The wasm is lazy: only `tc.html` (the Loadout Lab) and the submit dialog import `run.js`, which creates the workers (and fetches the wasm) when "Run" is
pressed. Leaderboard, tier list, about and viewing a precomputed team never request it.

## Data base URL

`kodie/site/config.js` exports `DATA_BASE`: `./results/` on localhost/127.0.0.1/file, `https://gi-assets.analytics.moe/`
anywhere else. Override in a browser console with `localStorage.setItem("dataBase", "https://...")` (remove the key to
undo). First paint fetches `manifest.json` (`{version, files:{name: hash}}`, `no-cache`) and appends `?v=<hash>` to
every data URL; with no manifest (local dev) there is no suffix. Every data fetch goes through `dataUrl`/`loadData`.

## Uploading data

```
node kodie/tools/upload-r2.mjs --dry-run     # plan only, no network
R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=... node kodie/tools/upload-r2.mjs
```

Credentials come only from the environment (never commit them). It hashes every file under `kodie/site/results/`,
downloads the remote `manifest.json`, uploads only changed files, then uploads the new manifest last (so visitors
never see a manifest pointing at files that are not there yet). `--force` re-uploads everything. Cache-Control:
`manifest.json` and `summary.json` max-age=60; everything else max-age=31536000 (safe because URLs carry `?v=`).
Bucket CORS must allow GET from `https://gi.analytics.moe` and the `*.workers.dev` preview origins.
The R2 signing code has not been exercised against a live bucket yet; do one small `--dir` test upload first.

## Submitted runs

`worker/index.js` answers `/api/*` only; pages never run code. A submission is checked against `site/rules.js` in the
browser, simulated there, checked again by the Worker and stored in the KV namespace bound as `SUBMISSIONS` (created by the
first deploy; no id in `wrangler.jsonc`). Nothing is published automatically.

- Reading the queue needs the Worker secret `REVIEW_TOKEN` (Settings > Variables and Secrets, type Secret, any long random
  text). Until it is set, visitors can submit but nobody can read the queue.
- Review: `node kodie/tools/submissions.mjs pull DIR`, simulate with `precompute.mjs`, then `submissions.mjs review DIR`.
- `site/roster.json` (characters, weapons, sets, accepted names) comes from `tools/roster.mjs`; re-run it when gcsim gains any.
- Tests: `node --test kodie/tools/submissions.test.mjs`.

## Open decisions for the owner

1. ~~Icons.~~ Done: `node kodie/tools/fetch-icons.mjs [resultsDir]` downloads every catalog icon from
   `https://enka.network/ui/` into `results/icons/` (re-run after the catalog gains a character, weapon or set), the
   uploader publishes them, and `ICON_BASE` is `${DATA_BASE}icons/`.
2. ~~Third-party fonts and Chart.js.~~ Done: Chart.js 4.5.1 (MIT) and Inter / JetBrains Mono (SIL OFL, latin + latin-ext
   woff2) are served from `kodie/site/vendor/` with their licences; the pages make no third-party requests.
3. R2 bucket CORS and the custom domain `gi-assets.analytics.moe`.

## Wiki

`wiki.html` answers every `/wiki/...` and `/endgame/...` address (the Worker sends them there, see `worker/index.js`). Its
data comes from Nanoka. After a game update or a new beta build:

```
node kodie/tools/build-wiki.mjs              # fetches the new data (kodie/cache/wiki), builds kodie/wiki
python kodie/tools/wiki-art.py               # new pictures (needs Pillow)
node kodie/tools/build-wiki.mjs --offline    # again, now with the new pictures
node kodie/tools/upload-r2.mjs --dir kodie/wiki --prefix wiki/ --dry-run
```

Boss HP is the base HP at the boss's level (from the game's enemy table: `tools/wiki-forms.json` holds what Nanoka doesn't list) times a multiplier. The multiplier
is not found in the game's data files yet. It goes in whole tenths, so a published number, also a rounded one, tells which one it is, and a wrong number doesn't fit:
- `tools/wiki-stygian.json`: one line per season, `[monster id, multiplier on Fearless, on Dire]` for each battlefield (HP from stygian.moe).
- `tools/wiki-theater.json`: one line per season, `{act: multiplier}` for the hardest modes (HP from guides, for example by 冻梨游研社 on TapTap).

The build stops on text codes, stats or number formats it does not know. It prints which live entries the beta changes and
what it left out. The same upload without `--dry-run` sends it; the team data and its manifest are not touched.

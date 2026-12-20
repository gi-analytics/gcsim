// One sim worker: its own wasm instance, initializeWorker(cfg), then simulate() per request.
// Results go back as msgpack bytes for the aggregator worker, as in gcsim's web UI.
importScripts("wasm/wasm_exec.js");
const ready = (async () => {
  const go = new Go();
  // main.wasm is shipped as parts (static assets are capped at 25 MiB per file); see kodie/tools/build-site.mjs.
  const meta = await (await fetch("wasm/parts.json")).json();
  const parts = await Promise.all(Array.from({ length: meta.parts }, (_, i) => fetch(`wasm/main.wasm.part${i}`).then((r) => r.arrayBuffer())));
  const bytes = new Uint8Array(meta.bytes);
  let at = 0;
  for (const p of parts) { bytes.set(new Uint8Array(p), at); at += p.byteLength; }
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  go.run(instance);
})();
const isError = (out) => typeof out === "string" && out.startsWith('{"error"');
onmessage = async ({ data }) => {
  await ready;
  if (data.type === "init") {
    const out = initializeWorker(data.cfg);
    postMessage(out == null ? { type: "ready" } : { type: "error", error: JSON.parse(out).error });
  } else if (data.type === "run") {
    const out = simulate();
    if (isError(out)) postMessage({ type: "error", error: JSON.parse(out).error });
    else postMessage({ type: "result", bytes: out }, [out.buffer]);
  }
};

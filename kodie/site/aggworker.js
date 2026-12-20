// The aggregator: initializeAggregator(cfg) -> aggregate(bytes) per iteration -> flush().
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
  let out;
  if (data.type === "init") {
    out = initializeAggregator(data.cfg);
    if (!isError(out)) return postMessage({ type: "ready", meta: JSON.parse(out) });
  } else if (data.type === "add") {
    out = aggregate(data.bytes);
    if (out == null) return;
  } else if (data.type === "flush") {
    out = flush();
    if (!isError(out)) return postMessage({ type: "flushed", result: JSON.parse(out.result) });
  }
  postMessage({ type: "error", error: JSON.parse(out).error });
};

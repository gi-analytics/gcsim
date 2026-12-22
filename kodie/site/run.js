// Runs a config across several sim workers plus one aggregator, like gcsim.app's WasmExecutor
// (simplified: no intermediate flushes). Resolves with the full result JSON.
export function defaultWorkers() {
  const cores = navigator.hardwareConcurrency || 4;
  return Math.min(Math.max(cores - 2, 2), 8);
}

export function runConfig(cfg, { iterations, workers = defaultWorkers(), onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const agg = new Worker("aggworker.js");
    const sims = Array.from({ length: workers }, () => new Worker("simworker.js"));
    const all = [agg, ...sims];
    const done = (fn, v) => { all.forEach((w) => w.terminate()); fn(v); };
    signal?.addEventListener("abort", () => done(reject, new Error("Stopped.")), { once: true });
    let total = 0, requested = 0, completed = 0, waiting = all.length;

    const request = (w) => { if (requested < total) { requested++; w.postMessage({ type: "run" }); } };
    const start = () => sims.forEach((w) => { request(w); request(w); }); // two queued per worker

    agg.onmessage = ({ data }) => {
      if (data.type === "error") return done(reject, new Error(data.error));
      if (data.type === "ready") {
        total = iterations ?? data.meta.simulator_settings?.iterations ?? 1000;
        if (--waiting === 0) start();
      }
      if (data.type === "flushed") done(resolve, data.result);
    };
    for (const w of sims) {
      w.onmessage = ({ data }) => {
        if (data.type === "error") return done(reject, new Error(data.error));
        if (data.type === "ready") { if (--waiting === 0) start(); return; }
        agg.postMessage({ type: "add", bytes: data.bytes }, [data.bytes.buffer]);
        completed++;
        onProgress?.(completed, total);
        if (completed === total) agg.postMessage({ type: "flush" });
        else request(w);
      };
    }
    all.forEach((w) => w.postMessage({ type: "init", cfg }));
  });
}

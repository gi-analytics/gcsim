// Where the data and icons come from. One place to change.
// Local (localhost, 127.0.0.1, file:) reads ./results/ next to the pages. Anywhere else (gi.analytics.moe, PR
// previews on *.workers.dev) reads the R2 bucket. Override for testing: localStorage.setItem("dataBase", "https://...").
const local = ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);
const override = (() => { try { return localStorage.getItem("dataBase"); } catch { return null; } })();
export const DATA_BASE = override || (local ? "./results/" : "https://gi-assets.analytics.moe/");

// Portraits and weapon/set icons, mirrored into results/icons/ by kodie/tools/fetch-icons.mjs and uploaded with the data.
export const ICON_BASE = `${DATA_BASE}icons/`;
export const iconUrl = (icon) => (icon ? `${ICON_BASE}${icon}.png` : null);

// manifest.json = {version, files: {name: content hash}}. Missing (local dev) is fine: no cache busting then.
const manifest = await fetch(DATA_BASE + "manifest.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : null)).catch(() => null);
const hashes = manifest?.files ?? {};

export const dataUrl = (name) => {
  const h = hashes[name];
  return DATA_BASE + name.split("/").map(encodeURIComponent).join("/") + (h ? `?v=${h}` : "");
};
export const fetchData = (name) => fetch(dataUrl(name));
// The team list a page can't do without: a failure is thrown, so it doesn't look like an empty list.
export const loadTeams = () => fetchData("summary.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error(`summary.json: ${r.status}`))));
export const LOAD_FAILED = '<p class="empty muted">The teams didn’t load. <a class="btn" href="">try again</a></p>';
export const loadData = (name, empty) => fetchData(name).then((r) => (r.ok ? r.json() : empty)).catch(() => empty);

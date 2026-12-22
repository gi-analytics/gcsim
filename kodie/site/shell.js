// Left icon rail (desktop) or top bar with a drawer (phones), and the light/dark switch.
// Each page calls shell("<page id>", "<page title>") once, before rendering its own content into <main>.
const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  board: icon('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  tier: icon('<path d="M5 20V10M12 20V4M19 20v-7"/>'),
  calc: icon('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>'),
  run: icon('<path d="M7 4l12 8-12 8z"/>'),
  about: icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  docs: icon('<path d="M12 6c-2.5-1.6-5.5-2-9-2v14c3.5 0 6.5.4 9 2 2.5-1.6 5.5-2 9-2V4c-3.5 0-6.5.4-9 2z"/><path d="M12 6v14"/>'),
  discord: `<svg aria-hidden="true" viewBox="0 0 127.14 96.36" fill="currentColor"><path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/></svg>`,
  theme: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  menu: icon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
};
const NAV = [
  { id: "board", href: "index.html", tip: "Leaderboard" },
  { id: "tier", href: "tierlist.html", tip: "Tier list" },
  { id: "calc", href: "tc.html", tip: "Team calc" },
  { id: "run", href: "tc.html?run", tip: "Run your own config" },
  { id: "docs", href: "standards.html", tip: "Standards" },
  { id: "about", href: "about.html", tip: "About, credits and licence" },
];

function storedTheme() {
  try { return localStorage.getItem("theme"); } catch { return null; }
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch { /* storage blocked: theme just isn't remembered */ }
}
const initial = storedTheme();
if (initial) document.documentElement.dataset.theme = initial;

const withData = (href) => href;

// Same switcher as zzz.analytics.moe and azur.analytics.moe.
const SITES = [
  ["Zenless Zone Zero", "zzz.analytics.moe", "zzz"],
  ["Genshin Impact", "gi.analytics.moe", "gi"],
  ["Azur Promilia", "azur.analytics.moe", "azur"],
];
const SWITCH = `<div class="site-switch">
  <button type="button" class="site-switch-btn" id="site-switch-btn" popovertarget="site-switch-menu" aria-label="Switch site" aria-expanded="false">${SITES.map(([, , c]) => `<span class="site-switch-dot sw-${c}${c === "gi" ? " is-current" : ""}"></span>`).join("")}</button>
  <div class="site-switch-menu" id="site-switch-menu" popover>
    <a class="site-switch-item" href="https://analytics.moe/"><span><strong>Home</strong><small>analytics.moe</small></span></a>
    ${SITES.map(([name, host, c]) => `<a class="site-switch-item${c === "gi" ? " is-current" : ""}" href="${c === "gi" ? "index.html" : `https://${host}/`}"${c === "gi" ? ' aria-current="true"' : ""}><i class="site-switch-dot sw-${c}"></i><span><strong>${name}</strong><small>${host}</small></span></a>`).join("")}
  </div>
</div>`;

// Footer on every page: gcsim credit, AGPL source link, trademark disclaimer, Privacy / Terms.
const FOOTER = `<footer class="sitefoot">
  <p>Simulations by <a href="https://github.com/genshinsim/gcsim">gcsim</a> (AGPLv3), run on a fork.
    Source: <a href="https://github.com/gi-analytics/gcsim">github.com/gi-analytics/gcsim</a>.</p>
  <p>Genshin Impact is a trademark of HoYoverse; this site is not affiliated with or endorsed by HoYoverse.</p>
  <nav aria-label="Legal"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="standards.html">Standards</a><a href="about.html">About</a></nav>
</footer>`;

export function shell(page, title) {
  const links = NAV.map((n) => n.href
    ? `<a href="${withData(n.href)}"data-tip="${n.tip}" aria-label="${n.tip}"${n.id === page ? ' aria-current="page"' : ""}>${ICONS[n.id]}</a>`
    : `<a aria-disabled="true" data-tip="${n.tip}" aria-label="${n.tip}">${ICONS[n.id]}</a>`).join("");
  document.body.insertAdjacentHTML("afterbegin", `
    <nav class="rail" aria-label="Site">
      ${SWITCH}
      <div class="logo" title="gi.analytics"><svg class="bloom" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><g fill="currentColor"><path transform="rotate(0 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(72 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(144 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(216 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(288 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/></g><circle cx="12" cy="12" r="1.6" fill="var(--bg-nav)"/></svg></div>${links}<div class="spacer"></div>
      <button id="theme" data-tip="Light / dark" aria-label="Switch light or dark theme">${ICONS.theme}</button>
      <a href="https://discord.gg/Tsx2CYGzna" target="_blank" rel="noopener noreferrer" data-tip="Discord" aria-label="Discord">${ICONS.discord}</a>
    </nav>
    <div class="topbar"><button id="menu" aria-label="Menu">${ICONS.menu}</button>
      <span class="logo">gi.a</span><span class="page">${title}</span></div>`);
  document.querySelector(".shell-main")?.insertAdjacentHTML("beforeend", FOOTER);
  document.getElementById("theme").onclick = () => {
    const dark = (document.documentElement.dataset.theme ?? "dark") === "dark";
    setTheme(dark ? "light" : "dark");
  };
  const sw = document.getElementById("site-switch-btn"), swMenu = document.getElementById("site-switch-menu");
  swMenu.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const r = sw.getBoundingClientRect();
    swMenu.style.top = `${Math.round(r.bottom + 6)}px`;
    swMenu.style.left = `${Math.round(Math.max(8, r.left))}px`;
  });
  swMenu.addEventListener("toggle", (e) => sw.setAttribute("aria-expanded", String(e.newState === "open")));
  document.getElementById("menu").onclick = (e) => { e.stopPropagation(); document.body.classList.toggle("nav-open"); };
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".rail")) document.body.classList.remove("nav-open");
  });
}

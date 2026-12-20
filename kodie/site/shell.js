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
  theme: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  menu: icon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
};
const NAV = [
  { id: "board", href: "index.html", tip: "Leaderboard" },
  { id: "tier", href: "tierlist.html", tip: "Tier list" },
  { id: "calc", href: "tc.html", tip: "Team calc" },
  { id: "run", href: "tc.html?run", tip: "Run your own config" },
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

// Footer on every page: gcsim credit, AGPL source link, trademark disclaimer, Privacy / Terms.
// TODO: replace the source link once the fork is published (placeholder: https://github.com/KodieCalcs/gcsim).
const FOOTER = `<footer class="sitefoot">
  <p>Simulations by <a href="https://github.com/genshinsim/gcsim">gcsim</a> (AGPLv3), run on a fork.
    Source: <a href="https://github.com/KodieCalcs/gcsim">github.com/KodieCalcs/gcsim</a>.</p>
  <p>Genshin Impact is a trademark of HoYoverse; this site is not affiliated with or endorsed by HoYoverse.</p>
  <nav aria-label="Legal"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="about.html">About</a></nav>
</footer>`;

export function shell(page, title) {
  const links = NAV.map((n) => n.href
    ? `<a href="${withData(n.href)}"data-tip="${n.tip}" aria-label="${n.tip}"${n.id === page ? ' aria-current="page"' : ""}>${ICONS[n.id]}</a>`
    : `<a aria-disabled="true" data-tip="${n.tip}" aria-label="${n.tip}">${ICONS[n.id]}</a>`).join("");
  document.body.insertAdjacentHTML("afterbegin", `
    <nav class="rail" aria-label="Site">
      <div class="logo" title="gi.analytics"><svg class="bloom" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><g fill="currentColor"><path transform="rotate(0 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(72 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(144 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(216 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(288 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/></g><circle cx="12" cy="12" r="1.6" fill="var(--bg-nav)"/></svg></div>${links}<div class="spacer"></div>
      <button id="theme" data-tip="Light / dark" aria-label="Switch light or dark theme">${ICONS.theme}</button>
    </nav>
    <div class="topbar"><button id="menu" aria-label="Menu">${ICONS.menu}</button>
      <span class="logo">gi.a</span><span class="page">${title}</span></div>`);
  document.querySelector(".shell-main")?.insertAdjacentHTML("beforeend", FOOTER);
  document.getElementById("theme").onclick = () => {
    const dark = (document.documentElement.dataset.theme ?? "dark") === "dark";
    setTheme(dark ? "light" : "dark");
  };
  document.getElementById("menu").onclick = (e) => { e.stopPropagation(); document.body.classList.toggle("nav-open"); };
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".rail")) document.body.classList.remove("nav-open");
  });
}

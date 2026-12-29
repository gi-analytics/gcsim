// Grey shapes in the place of what is still loading, drawn with the menu before the first paint. They fade in after a
// moment (site.css), so a fast load doesn't flash them.
const line = (w, h = 10) => `<i style="width:${w}%;height:${h}px"></i>`;
const member = `<div class="member"><div class="mhead"><div class="sk-lines">${line(50, 14)}${line(62)}${line(40)}</div><i class="portrait"></i></div>
  <div class="gear"><i class="wicon"></i><div class="sk-lines">${line(62)}${line(40)}</div></div><div class="stats"><div class="sk-lines">${line(70)}${line(55)}</div></div></div>`;
const wrap = (html, cls = "") => `<div class="sk ${cls}" aria-hidden="true">${html}</div>`;
export const teamCards = (n) => wrap(`<section class="team"><div class="members">${member.repeat(4)}</div><div class="tfoot"><i style="width:150px;height:22px"></i><span></span><i style="width:130px;height:20px"></i></div></section>`.repeat(n));
export const filterBar = wrap('<div class="frow2"><i></i></div><div class="frow2"><i></i></div>', "sk-filters");
export const charts = (n) => wrap(`<section class="panel intro"><div class="sk-lines">${line(14, 22)}${line(48)}</div></section><section class="panel chartcard"><i style="height:560px"></i></section>`.repeat(n), "sk-charts");
export const wikiPage = (pathname) => {
  const [area, , entry] = pathname.split("/").filter(Boolean), tabs = '<i class="sk-tabs"></i>';
  if (area === "endgame") return wrap(`${tabs}<i style="height:72px"></i>${tabs}<i style="height:420px"></i>`, "sk-wiki");
  return wrap(entry ? `${tabs}<i class="sk-hero"></i>${tabs}<i style="height:240px"></i>` : `${tabs}<div class="w-grid">${'<div class="w-card"><i class="w-tile"></i><i style="width:60%;height:12px"></i></div>'.repeat(24)}</div>`, "sk-wiki");
};

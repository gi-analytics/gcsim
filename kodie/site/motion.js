// Movement shared by every page, with the timings of ZZZ Analytics. Hover, press, dialog and page transitions are in site.css.
const EASE = "cubic-bezier(.23, 1, .32, 1)";
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Opens el from no height. */
export function unfold(el) {
  if (still()) return;
  el.style.overflow = "hidden";
  const done = () => { el.style.overflow = ""; };
  el.animate([{ height: "0px", opacity: 0 }, { height: `${el.offsetHeight}px`, opacity: 1 }], { duration: 320, easing: EASE }).finished.then(done, done);
}
/** Closes el to no height, then removes it. Resolves when it is gone. */
export async function foldAway(el) {
  if (!still()) {
    el.style.overflow = "hidden";
    await el.animate([{ height: `${el.offsetHeight}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 220, easing: EASE }).finished.catch(() => {});
  }
  el.remove();
}
/** New cards rise in one after the other. */
export function rise(cards) {
  if (still()) return;
  cards.forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
    { duration: 220, easing: EASE, delay: i < 10 ? i * 25 : 0, fill: "backwards" }));
}
/** A short fade on something whose content changed. */
export function refresh(el, from = 0.35) {
  if (!still()) el.animate([{ opacity: from }, { opacity: 1 }], { duration: 180, easing: EASE });
}

// Segmented buttons and switches are often redrawn by their own click, so a CSS transition has nothing to start from.
// The old place is read before the click and the new one slides from there.
const SLIDES = ".seg, .seg2, .w-subs";
const nameOf = (group) => group.getAttribute("aria-label");
const pressed = (group) => group?.querySelector('button[aria-pressed="true"]');
export function installMotion() {
  document.addEventListener("click", (e) => {
    if (still()) return;
    const group = e.target.closest?.(SLIDES), flip = e.target.closest?.(".pill[data-r5]");
    if (flip) {
      const was = flip.getAttribute("aria-pressed");
      requestAnimationFrame(() => {
        const sw = document.querySelector(".pill[data-r5]");
        if (!sw || sw.getAttribute("aria-pressed") === was) return;
        const x = (on) => ({ transform: `translateX(${on ? 14 : 0}px)` });
        sw.querySelector(".sw").animate([x(was === "true"), x(was !== "true")], { duration: 150, easing: EASE, pseudoElement: "::after" });
      });
      return;
    }
    const from = pressed(group);
    if (!from || !e.target.closest("button") || from.contains(e.target)) return;
    const label = nameOf(group), text = from.textContent, a = { x: from.offsetLeft, y: from.offsetTop, w: from.offsetWidth };
    let tries = 20; // some pages redraw a few frames later
    const look = () => {
      const to = pressed([...document.querySelectorAll(SLIDES)].find((g) => nameOf(g) === label));
      if (!to || to.textContent === text) { if (tries--) requestAnimationFrame(look); return; }
      if (to.offsetTop !== a.y) return; // wrapped onto another line
      to.animate([{ transform: `translateX(${a.x - to.offsetLeft}px) scaleX(${a.w / to.offsetWidth})` }, { transform: "none" }],
        { duration: 260, easing: EASE, pseudoElement: "::before" });
    };
    requestAnimationFrame(look);
  }, true);
}

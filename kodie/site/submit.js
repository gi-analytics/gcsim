// "Submit Sim" dialog, opened from the site menu and from the Loadout Lab. The config is checked against the rules (rules.js),
// then simulated in this browser; only a run that passes both can be sent. The Worker repeats the rule check, and nothing
// is published without a review.
import { loadData } from "./config.js";
import { checkConfig, runErrors, runNotes } from "./rules.js";
import { runConfig } from "./run.js";
import { esc, int } from "./cards.js";

let box = null, checked = null, job = null;
const $ = (s) => box.querySelector(s);

function build() {
  document.body.insertAdjacentHTML("beforeend", `<dialog class="submit" id="submit" aria-labelledby="submit-title">
    <div class="top"><h2 id="submit-title">Submit Sim</h2><button type="button" class="x" aria-label="Close">✕</button></div>
    <p>Paste a gcsim config that follows our <a href="standards.html#submit">standards</a>. We review every sim before it goes on the site.</p>
    <form>
      <textarea name="config" spellcheck="false" placeholder="Paste a gcsim config" aria-label="gcsim config" required></textarea>
      <div class="two">
        <label>Your name (optional)<input name="name" maxlength="60" autocomplete="off"></label>
        <label>Notes (optional)<input name="note" maxlength="500" autocomplete="off" placeholder="Where the rotation comes from, anything we should know"></label>
      </div>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="out" role="status"></div>
      <div class="go"><button type="submit">check sim</button><span class="state"></span></div>
    </form>
  </dialog>`);
  box = document.getElementById("submit");
  $(".x").onclick = () => box.close();
  box.addEventListener("close", () => { job?.abort(); job = null; });
  box.addEventListener("click", (e) => { if (e.target === box) box.close(); });
  $("textarea").oninput = reset;
  $("form").onsubmit = (e) => { e.preventDefault(); (checked ? send : check)(); };
}
function say(kind, html) { const o = $(".out"); o.className = `out ${kind}`; o.innerHTML = html; }
function reset() {
  job?.abort(); job = null; checked = null;
  say("", ""); $(".state").textContent = "";
  $(".go button").textContent = "check sim"; $(".go button").disabled = false;
}
const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;

async function check() {
  const button = $(".go button"), state = $(".state");
  const mine = job = new AbortController();
  button.disabled = true;
  say("", ""); state.textContent = "Checking…";
  try {
    const [roster, names] = await Promise.all([fetch("roster.json").then((r) => r.json()), loadData("names.json", {})]);
    const charName = (k) => names.character_names?.[k] ?? k;
    const r = checkConfig($("textarea").value, roster, names);
    if (mine.signal.aborted) return;
    if (!r.ok) { say("bad", `<b>This config doesn’t follow the standards yet:</b>${list(r.errors)}`); state.textContent = ""; return; }
    const result = await runConfig(r.config, { signal: mine.signal, onProgress: (n, total) => { if (job === mine) state.textContent = `Simulating ${n} / ${total}`; } });
    if (mine.signal.aborted) return;
    state.textContent = "";
    const bad = runErrors(result, charName);
    if (bad.length) { say("bad", `<b>The rules are fine, but the rotation doesn’t work out:</b>${list(bad)}`); return; }
    checked = { dps: Math.round(result.statistics.dps.mean) };
    const notes = [...runNotes(result, charName), ...r.notes];
    say("good", `<b>Passed: ${int(checked.dps)} DPS</b> over the whole fight.${notes.length ? `<div class="notes">${list(notes)}</div>` : ""}`);
    button.textContent = "submit";
  } catch (e) {
    if (!mine.signal.aborted) { say("bad", `Couldn’t simulate this config: ${esc(e.message)}`); state.textContent = ""; }
  } finally {
    if (job === mine || job === null) button.disabled = false;
  }
}

async function send() {
  const button = $(".go button"), f = $("form").elements;
  button.disabled = true; $(".state").textContent = "Sending…";
  let answer;
  try {
    const res = await fetch("/api/submit", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: f.config.value, name: f.name.value, note: f.note.value, website: f.website.value, dps: checked.dps }) });
    answer = await res.json();
    if (!res.ok) answer.error ??= "Something went wrong.";
  } catch { answer = { error: "Couldn’t send it. Please try again in a bit." }; }
  $(".state").textContent = "";
  if (answer.error) { say("bad", `${esc(answer.error)}${answer.errors ? list(answer.errors) : ""}`); button.disabled = false; return; }
  f.config.value = ""; f.note.value = ""; reset();
  say("good", "<b>Sent, thank you!</b> We’ll run it ourselves and review it before it goes on the site.");
}

export function openSubmit(config = "") {
  if (!box) build();
  if (config && config !== $("textarea").value) { $("textarea").value = config; reset(); }
  if (!box.open) box.showModal();
  if (config) $(".go button").focus(); else $("textarea").focus();
}

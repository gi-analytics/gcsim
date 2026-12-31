// Why a team is not published yet (an empty list = publishable). Used by precompute.mjs.
//   engine teams ("# @engine"): |gcsim / engine - 1| <= 0.5%, or an "@explained" line;
//   composed teams: every member's kit has passed the source audit at the constellation it plays, and the rotation was compared with
//   community calcs: "@gate pass", "@gate fail" with an "@explained" line, or "@gate no-calc" when the search found none.
// audit = { kits: [key], open: [{ who, part, from, why }] }: open = questions the audit has not settled, from = the constellation they start at.
// The audit goes by the kit's short name, results by the full one.
const SHORT = { kaedeharakazuha: "kazuha", raidenshogun: "raiden", kamisatoayaka: "ayaka", kamisatoayato: "ayato", kukishinobu: "kuki", sangonomiyakokomi: "kokomi", kujousara: "sara", shikanoinheizou: "heizou", aratakiitto: "itto", yumemizukimizuki: "mizuki" };
export function holds(team, audit) {
  const held = [];
  if (team.engineCheck?.dps) {
    const gap = (team.steady?.dps ?? team.dps.mean) / team.engineCheck.dps - 1; // both without the first rotation
    if (Math.abs(gap) > 0.005 && !team.explained.length) held.push(`gcsim vs KodieCalcs engine ${(gap * 100).toFixed(1)}% not explained yet`);
  }
  if (team.engineCheck) return held;
  for (const m of team.members) {
    const kit = SHORT[m.key] ?? m.key;
    if (!audit?.kits.includes(kit)) { held.push(`${m.key}: kit not audited yet`); continue; }
    for (const q of audit.open) if (q.who === kit && q.from <= m.cons) held.push(`${m.key} ${q.part}: ${q.why}`);
  }
  if (!team.gate) held.push("rotation not compared with community calcs yet");
  else if (team.gate.verdict === "fail" && !team.explained.length) held.push("rotation differs from community calcs, not explained yet");
  else if (!["pass", "fail", "no-calc"].includes(team.gate.verdict)) held.push(`unknown gate verdict ${team.gate.verdict}`);
  return held;
}
